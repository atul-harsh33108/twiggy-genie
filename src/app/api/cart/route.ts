import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { addToCart, clearCart, updateCartItemQuantity, viewCart } from '@/lib/commerce';
import { CommerceError } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await authenticateRequest(request);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json(await viewCart(auth.user));
}

export async function POST(request: Request) {
  const auth = await authenticateRequest(request);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const body = await request.json();
    const cart = await addToCart(auth.user, {
      dish_id: String(body.dish_id ?? ''),
      quantity: Number(body.quantity ?? 1),
      replace_cart: Boolean(body.replace_cart),
    });
    return NextResponse.json(cart);
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to add to cart' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const auth = await authenticateRequest(request);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const body = await request.json();
    const cart = await updateCartItemQuantity(auth.user, String(body.dish_id ?? ''), Number(body.quantity ?? 0));
    return NextResponse.json(cart);
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to update cart' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const auth = await authenticateRequest(request);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json(await clearCart(auth.user));
}
