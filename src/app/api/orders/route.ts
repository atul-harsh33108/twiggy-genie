import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { listOrders } from '@/lib/commerce';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await authenticateRequest(request);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json({ orders: await listOrders(auth.user, 20) });
}
