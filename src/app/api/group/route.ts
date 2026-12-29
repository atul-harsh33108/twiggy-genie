import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { createGroupOrder, listUserGroupOrders } from '@/lib/groups';
import { CommerceError } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await authenticateRequest(request);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const groups = await listUserGroupOrders(auth.user, 10);
  return NextResponse.json({ groups });
}

export async function POST(request: Request) {
  const auth = await authenticateRequest(request);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const body = await request.json();
    const group = await createGroupOrder(auth.user, {
      restaurant_id: String(body.restaurant_id ?? ''),
      title: typeof body.title === 'string' ? body.title : undefined,
      enforce_host_guardrails: body.enforce_host_guardrails !== false,
    });
    return NextResponse.json({ group }, { status: 201 });
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to create group order' }, { status: 500 });
  }
}
