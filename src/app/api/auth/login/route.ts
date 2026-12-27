import { NextResponse } from 'next/server';
import { z } from 'zod';
import { buildSessionCookieOptions, issueTokenForUser, SESSION_COOKIE_NAME, verifyPassword } from '@/lib/auth';
import { callRpc } from '@/lib/db';
import type { UserProfile } from '@/lib/types';

export const dynamic = 'force-dynamic';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 });
    }

    const row = await callRpc<(UserProfile & { password_hash: string }) | null>('tg_get_user_by_email', {
      p_email: parsed.data.email.trim().toLowerCase(),
    });

    if (!row || !verifyPassword(parsed.data.password, row.password_hash)) {
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
    }

    const { password_hash: _ignored, ...user } = row;
    const token = await issueTokenForUser(user.id, 'web');

    const res = NextResponse.json({ user, token });
    res.cookies.set(SESSION_COOKIE_NAME, token, buildSessionCookieOptions());
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Login failed';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
