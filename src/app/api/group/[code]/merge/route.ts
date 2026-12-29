import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { mergeGroupOrderToHostCart } from '@/lib/groups';
import { CommerceError } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, context: { params: Promise<{ code: string }> }) {
  const auth = await authenticateRequest(request);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { code } = await context.params;
  try {
    const cart = await mergeGroupOrderToHostCart(auth.user, code);
    return NextResponse.json({ cart });
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to import group order to cart' }, { status: 500 });
  }
}
