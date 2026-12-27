import { NextResponse } from 'next/server';
import { buildSessionCookieOptions, issueTokenForUser, SESSION_COOKIE_NAME } from '@/lib/auth';
import { callRpc } from '@/lib/db';
import type { UserProfile } from '@/lib/types';

export const dynamic = 'force-dynamic';

const DEMO_EMAILS: Record<string, string> = {
  veg: 'demo.veg@twiggy.app',
  jain: 'demo.jain@twiggy.app',
};

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const variant = body?.variant === 'jain' ? 'jain' : 'veg';
    const email = DEMO_EMAILS[variant];

    const row = await callRpc<(UserProfile & { password_hash?: string }) | null>('tg_get_user_by_email', {
      p_email: email,
    });
    if (!row) {
      return NextResponse.json({ error: 'Demo user is not seeded.' }, { status: 404 });
    }

    const { password_hash: _ignored, ...user } = row;
    const token = await issueTokenForUser(user.id, `demo-${variant}`);

    const res = NextResponse.json({ user, token });
    res.cookies.set(SESSION_COOKIE_NAME, token, buildSessionCookieOptions());
    return res;
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Demo login failed' }, { status: 500 });
  }
}
