import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticateRequest } from '@/lib/auth';
import { callRpc } from '@/lib/db';
import { getCityDefaults } from '@/lib/geo';
import { normalizeAllergens, normalizeDiet } from '@/lib/guardrails';
import type { UserProfile } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await authenticateRequest(request);
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return NextResponse.json({ user: auth.user, token: auth.token });
}

const patchProfileSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  city: z.string().optional(),
  address: z.string().min(4).max(200).optional(),
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().positive().max(50000).optional(),
});

export async function PATCH(request: Request) {
  const auth = await authenticateRequest(request);
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const parsed = patchProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid profile update', details: parsed.error.flatten() }, { status: 400 });
    }

    const cityInfo = parsed.data.city ? getCityDefaults(parsed.data.city) : null;
    const updated = await callRpc<UserProfile>('tg_update_user_profile', {
      p_user_id: auth.user.id,
      p_name: parsed.data.name ?? null,
      p_city: cityInfo ? cityInfo.city : null,
      p_address: parsed.data.address ?? (cityInfo && cityInfo.city !== auth.user.city ? cityInfo.defaultAddress : null),
      p_lat: cityInfo ? cityInfo.lat : null,
      p_lng: cityInfo ? cityInfo.lng : null,
      p_diet: parsed.data.diet ? normalizeDiet(parsed.data.diet) : null,
      p_allergens: parsed.data.allergens ? normalizeAllergens(parsed.data.allergens) : null,
      p_budget: parsed.data.budget ? Math.round(parsed.data.budget) : null,
    });

    return NextResponse.json({ user: updated, token: auth.token });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Update failed' }, { status: 400 });
  }
}
