import { NextResponse } from 'next/server';
import { addGroupOrderItem, removeGroupOrderItem } from '@/lib/groups';
import { CommerceError } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, context: { params: Promise<{ code: string }> }) {
  const { code } = await context.params;
  try {
    const body = await request.json();
    const group = await addGroupOrderItem(code, {
      participant_name: String(body.participant_name ?? ''),
      dish_id: String(body.dish_id ?? ''),
      quantity: Number(body.quantity ?? 1),
    });
    return NextResponse.json({ group });
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json(
        { error: err.message, code: err.code, ...(err.details ? { details: err.details } : {}) },
        { status: err.status }
      );
    }
    return NextResponse.json({ error: 'Failed to add item to group order' }, { status: 500 });
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ code: string }> }) {
  const { code } = await context.params;
  try {
    const body = await request.json();
    const group = await removeGroupOrderItem(code, String(body.item_id ?? ''));
    return NextResponse.json({ group });
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to remove item from group order' }, { status: 500 });
  }
}
