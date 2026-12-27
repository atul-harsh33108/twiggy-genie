import { NextResponse } from 'next/server';
import { authenticateRequest, revokeToken, SESSION_COOKIE_NAME } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const auth = await authenticateRequest(request);
    if (auth) {
      await revokeToken(auth.token).catch(() => {});
    }
    const res = NextResponse.json({ ok: true });
    res.cookies.set(SESSION_COOKIE_NAME, '', { path: '/', maxAge: 0 });
    return res;
  } catch {
    return NextResponse.json({ ok: true });
  }
}
