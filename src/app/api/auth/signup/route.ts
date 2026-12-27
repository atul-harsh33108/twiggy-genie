import { NextResponse } from 'next/server';
import { z } from 'zod';
import { buildSessionCookieOptions, createUserAccount, issueTokenForUser, SESSION_COOKIE_NAME } from '@/lib/auth';

export const dynamic = 'force-dynamic';

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1).max(80),
  city: z.string().default('Bengaluru'),
  address: z.string().optional(),
  diet: z.string().default('veg'),
  allergens: z.array(z.string()).default([]),
  budget: z.number().positive().default(500),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = signupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid signup fields', details: parsed.error.flatten() }, { status: 400 });
    }

    const user = await createUserAccount(parsed.data);
    const token = await issueTokenForUser(user.id, 'web');

    const res = NextResponse.json({ user, token }, { status: 201 });
    res.cookies.set(SESSION_COOKIE_NAME, token, buildSessionCookieOptions());
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Signup failed';
    const status = msg.toLowerCase().includes('duplicate') || msg.toLowerCase().includes('unique') ? 409 : 400;
    return NextResponse.json({ error: status === 409 ? 'An account with this email already exists.' : msg }, { status });
  }
}
