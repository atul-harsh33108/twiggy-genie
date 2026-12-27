import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { callRpc } from './db';
import { getCityDefaults } from './geo';
import { normalizeAllergens, normalizeDiet } from './guardrails';
import type { Diet, UserProfile } from './types';

export const SESSION_COOKIE_NAME = 'twiggy_token';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function generateBearerToken(): string {
  return `tg_${crypto.randomBytes(32).toString('hex')}`;
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export async function issueTokenForUser(userId: string, label = 'session', ttlDays = 30): Promise<string> {
  const rawToken = generateBearerToken();
  await callRpc('tg_create_token', {
    p_token_hash: sha256Hex(rawToken),
    p_user_id: userId,
    p_label: label,
    p_ttl_days: ttlDays,
  });
  return rawToken;
}

export async function revokeToken(rawToken: string): Promise<void> {
  await callRpc('tg_delete_token', {
    p_token_hash: sha256Hex(rawToken),
  });
}

export function extractBearerToken(request: Request): string | null {
  const auth = request.headers.get('authorization') ?? request.headers.get('Authorization');
  if (auth && /^bearer\s+/i.test(auth)) {
    const token = auth.replace(/^bearer\s+/i, '').trim();
    if (token.length > 0) return token;
  }
  return null;
}

export async function getUserByToken(rawToken: string): Promise<UserProfile | null> {
  const user = await callRpc<UserProfile | null>('tg_get_user_by_token_hash', {
    p_token_hash: sha256Hex(rawToken),
  });
  return user ?? null;
}

export async function authenticateRequest(request: Request): Promise<{ user: UserProfile; token: string } | null> {
  const bearer = extractBearerToken(request);
  if (bearer) {
    const user = await getUserByToken(bearer);
    if (user) return { user, token: bearer };
    return null;
  }

  try {
    const cookieStore = await cookies();
    const cookieToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (cookieToken) {
      const user = await getUserByToken(cookieToken);
      if (user) return { user, token: cookieToken };
    }
  } catch {
    // Non-Next request context fallback
  }

  return null;
}

export async function createUserAccount(input: {
  email: string;
  password: string;
  name: string;
  city?: string;
  address?: string;
  diet?: string;
  allergens?: string[];
  budget?: number;
  isEval?: boolean;
}): Promise<UserProfile> {
  const cityInfo = getCityDefaults(input.city ?? 'Bengaluru');
  const diet: Diet = normalizeDiet(input.diet);
  const allergens = normalizeAllergens(input.allergens);
  const budget = typeof input.budget === 'number' && Number.isFinite(input.budget) && input.budget > 0
    ? Math.round(input.budget)
    : 500;

  return callRpc<UserProfile>('tg_create_user', {
    p_email: input.email.trim().toLowerCase(),
    p_password_hash: hashPassword(input.password),
    p_name: input.name.trim() || 'Twiggy User',
    p_city: cityInfo.city,
    p_address: input.address?.trim() || cityInfo.defaultAddress,
    p_lat: cityInfo.lat,
    p_lng: cityInfo.lng,
    p_diet: diet,
    p_allergens: allergens,
    p_budget: budget,
    p_is_eval: Boolean(input.isEval),
  });
}

export function buildSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 30, // 30 days
  };
}
