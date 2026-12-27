import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { getMenu } from '@/lib/commerce';
import { CommerceError } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await authenticateRequest(request);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const url = new URL(request.url);

  try {
    const data = await getMenu(auth.user, {
      restaurant_id: id,
      safe_only: url.searchParams.get('safe_only') === 'true',
      query: url.searchParams.get('query') ?? undefined,
    });
    return NextResponse.json(data);
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: 'Menu fetch failed' }, { status: 500 });
  }
}
