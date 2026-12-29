import { NextResponse } from 'next/server';
import { getGroupOrderView } from '@/lib/groups';
import { CommerceError } from '@/lib/types';

export const dynamic = 'force-dynamic';

/**
 * Public read by share code so friends can open /group/[code] without an account.
 * Never exposes host email or password hash.
 */
export async function GET(_request: Request, context: { params: Promise<{ code: string }> }) {
  const { code } = await context.params;
  try {
    const group = await getGroupOrderView(code, true);
    return NextResponse.json({ group });
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to load group order' }, { status: 500 });
  }
}
