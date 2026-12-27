import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { searchRestaurants } from '@/lib/commerce';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await authenticateRequest(request);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const url = new URL(request.url);
  const num = (k: string) => {
    const v = url.searchParams.get(k);
    if (v === null || v === '') return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };

  try {
    const data = await searchRestaurants(auth.user, {
      query: url.searchParams.get('query') ?? undefined,
      city: url.searchParams.get('city') ?? undefined,
      cuisine: url.searchParams.get('cuisine') ?? undefined,
      veg_only: url.searchParams.get('veg_only') === 'true',
      jain_only: url.searchParams.get('jain_only') === 'true',
      max_price: num('max_price'),
      min_rating: num('min_rating'),
      max_eta_minutes: num('max_eta_minutes'),
      min_spice: num('min_spice'),
      max_spice: num('max_spice'),
      open_only: url.searchParams.get('open_only') !== 'false',
      limit: num('limit') ?? 15,
    });
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Search failed' }, { status: 400 });
  }
}
