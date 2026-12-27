import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createUserAccount, issueTokenForUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

const evalTokenSchema = z.object({
  diet: z.string().default('veg'),
  allergens: z.array(z.string()).default([]),
  city: z.string().default('Bengaluru'),
  budget: z.number().positive().optional().default(500),
});

/**
 * REQUIRED CONTRACT: POST /api/eval/token
 * Accepts { diet, allergens, city, budget }, creates a fresh isolated user,
 * and returns { token } usable directly as Authorization: Bearer <token> on /mcp.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = evalTokenSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid request body', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const suffix = crypto.randomBytes(6).toString('hex');
    const user = await createUserAccount({
      email: `eval-${suffix}@twiggy.eval`,
      password: crypto.randomBytes(16).toString('hex'),
      name: `Eval User (${parsed.data.diet})`,
      city: parsed.data.city,
      diet: parsed.data.diet,
      allergens: parsed.data.allergens,
      budget: parsed.data.budget,
      isEval: true,
    });

    const token = await issueTokenForUser(user.id, 'eval', 7);

    return NextResponse.json({ token }, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create eval token';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
