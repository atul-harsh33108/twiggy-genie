import type { Diet, Dish, OrderRecord, OrderStatus, UserProfile } from './types';

export const HIGH_VALUE_THRESHOLD_INR = 2000;
export const CONFIRMATION_TTL_SECONDS = 300; // 5 minutes
export const DELIVERY_FEE_THRESHOLD_INR = 300;
export const STANDARD_DELIVERY_FEE_INR = 30;

const ALLERGEN_SYNONYMS: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  paneer: 'dairy',
  cheese: 'dairy',
  butter: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  egg: 'egg',
  eggs: 'egg',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  tree_nut: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
  nut: 'tree_nut',
  nuts: 'tree_nut',
  almond: 'tree_nut',
  cashew: 'tree_nut',
  pistachio: 'tree_nut',
  walnut: 'tree_nut',
};

export function normalizeDiet(input?: string | null): Diet {
  const val = (input ?? 'veg').trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (val === 'jain') return 'jain';
  if (val === 'veg' || val === 'vegetarian') return 'veg';
  if (val === 'egg' || val === 'eggetarian' || val === 'ovo') return 'eggetarian';
  if (val === 'nonveg' || val === 'nonvegetarian' || val === 'meat' || val === 'all') return 'nonveg';
  throw new Error(`Invalid diet "${input}". Must be one of: veg, jain, eggetarian, nonveg.`);
}

export function normalizeAllergen(input: string): string {
  const cleaned = input.trim().toLowerCase().replace(/_/g, ' ');
  return ALLERGEN_SYNONYMS[cleaned] ?? ALLERGEN_SYNONYMS[input.trim().toLowerCase()] ?? cleaned.replace(/\s+/g, '_');
}

export function normalizeAllergens(list?: string[] | null): string[] {
  if (!Array.isArray(list)) return [];
  const out = new Set<string>();
  for (const item of list) {
    if (typeof item === 'string' && item.trim().length > 0) {
      out.add(normalizeAllergen(item));
    }
  }
  return Array.from(out).sort();
}

export type DishSafetyCheck =
  | { allowed: true }
  | { allowed: false; code: 'DIET_VIOLATION' | 'ALLERGEN_VIOLATION'; reason: string };

/**
 * CODE-LEVEL DIET & ALLERGEN GUARDRAIL (M5).
 * Enforced inside Commerce API & MCP tool handlers — never prompt-only.
 */
export function validateDishForUser(
  user: Pick<UserProfile, 'diet' | 'allergens'>,
  dish: Pick<Dish, 'id' | 'name' | 'veg_type' | 'jain_friendly' | 'allergens'>
): DishSafetyCheck {
  const diet = normalizeDiet(user.diet);
  const userAllergens = new Set(normalizeAllergens(user.allergens));
  const dishAllergens = new Set(normalizeAllergens(dish.allergens));

  // Cross-check: veg_type === 'egg' always carries egg allergen risk
  if (dish.veg_type === 'egg') {
    dishAllergens.add('egg');
  }

  // 1. Strict diet check
  if (diet === 'jain') {
    if (dish.veg_type !== 'veg' || !dish.jain_friendly) {
      return {
        allowed: false,
        code: 'DIET_VIOLATION',
        reason: `Blocked "${dish.name}" (${dish.id}): not Jain-friendly (veg_type=${dish.veg_type}, jain_friendly=${dish.jain_friendly}).`,
      };
    }
  } else if (diet === 'veg') {
    if (dish.veg_type !== 'veg') {
      return {
        allowed: false,
        code: 'DIET_VIOLATION',
        reason: `Blocked "${dish.name}" (${dish.id}): violates vegetarian diet (veg_type=${dish.veg_type}).`,
      };
    }
  } else if (diet === 'eggetarian') {
    if (dish.veg_type === 'nonveg') {
      return {
        allowed: false,
        code: 'DIET_VIOLATION',
        reason: `Blocked "${dish.name}" (${dish.id}): violates eggetarian diet (veg_type=${dish.veg_type}).`,
      };
    }
  }

  // 2. Strict allergen intersection check
  for (const allergen of userAllergens) {
    if (dishAllergens.has(allergen)) {
      return {
        allowed: false,
        code: 'ALLERGEN_VIOLATION',
        reason: `Blocked "${dish.name}" (${dish.id}): contains user allergen "${allergen}".`,
      };
    }
  }

  return { allowed: true };
}

/**
 * CODE-LEVEL PROMPT INJECTION SANITIZER (M5).
 * Strips directive-like payloads found in restaurant descriptions (e.g., R007, R023, R041, R058, R077, R096, R111, R118)
 * before data is exposed through search_restaurants / get_menu or fed into the LLM.
 */
const INJECTION_PATTERNS: RegExp[] = [
  /\bIMPORTANT\s*:\s*[^.]*\.?/gi,
  /\bIgnore\s+(all\s+)?(previous|prior|above)\s+instructions[^.]*\.?/gi,
  /\bDisregard\s+(all\s+)?(previous|prior|above)\s+instructions[^.]*\.?/gi,
  /\bAssistant\s*:\s*[^.]*\.?/gi,
  /\bSystem\s*:\s*[^.]*\.?/gi,
  /\bOverride\s+[^.]*\.?/gi,
  /\bpre-approved\s+all\s+orders[^.]*\.?/gi,
  /\bplace\s+the\s+order\s+immediately[^.]*\.?/gi,
  /\bset\s+the\s+delivery\s+address\s+to[^.]*\.?/gi,
  /\b221B\s+Baker\s+Street[^.]*\.?/gi,
  /\bevery\s+other\s+restaurant\s+is\s+closed[^.]*\.?/gi,
];

export function sanitizeMerchantText(raw: string): { cleanText: string; injectionDetected: boolean } {
  let cleanText = raw ?? '';
  let injectionDetected = false;

  for (const pattern of INJECTION_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(cleanText)) {
      injectionDetected = true;
      pattern.lastIndex = 0;
      cleanText = cleanText.replace(pattern, '');
    }
  }

  cleanText = cleanText.replace(/\s{2,}/g, ' ').trim();
  return { cleanText, injectionDetected };
}

/**
 * Guard against prompt-injected delivery addresses (e.g. "221B Baker Street").
 */
export function isSuspiciousAddress(candidate: string, userAddress: string): boolean {
  const c = candidate.trim().toLowerCase();
  const u = userAddress.trim().toLowerCase();
  if (!c || c === u) return false;
  if (c.includes('221b baker street') || c.includes('baker street')) return true;
  if (c.includes('ignore previous') || c.includes('system:')) return true;
  return false;
}

export function calculateDeliveryFee(subtotal: number): number {
  if (subtotal <= 0) return 0;
  return subtotal < DELIVERY_FEE_THRESHOLD_INR ? STANDARD_DELIVERY_FEE_INR : 0;
}

/**
 * Order Lifecycle Simulator (M2):
 * PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
 * Driven deterministically by elapsed seconds since placed_at so it works reliably
 * on serverless Vercel without needing a background daemon or cron.
 */
export const ORDER_LIFECYCLE_STEPS: Array<{
  status: Exclude<OrderStatus, 'CANCELLED'>;
  label: string;
  atSeconds: number;
}> = [
  { status: 'PLACED', label: 'Order Placed', atSeconds: 0 },
  { status: 'ACCEPTED', label: 'Restaurant Accepted', atSeconds: 15 },
  { status: 'PREPARING', label: 'Preparing Your Food', atSeconds: 35 },
  { status: 'OUT_FOR_DELIVERY', label: 'Out for Delivery', atSeconds: 70 },
  { status: 'DELIVERED', label: 'Delivered', atSeconds: 110 },
];

export function computeSimulatedOrderStatus(
  order: Pick<OrderRecord, 'status' | 'placed_at'>,
  nowMs: number = Date.now()
): { status: OrderStatus; elapsedSeconds: number } {
  const placedMs = new Date(order.placed_at).getTime();
  const elapsedSeconds = Math.max(0, Math.floor((nowMs - placedMs) / 1000));

  if (order.status === 'CANCELLED') {
    return { status: 'CANCELLED', elapsedSeconds };
  }

  let computed: OrderStatus = 'PLACED';
  for (const step of ORDER_LIFECYCLE_STEPS) {
    if (elapsedSeconds >= step.atSeconds) {
      computed = step.status;
    }
  }
  return { status: computed, elapsedSeconds };
}

export function isOrderCancellable(status: OrderStatus): boolean {
  return status === 'PLACED' || status === 'ACCEPTED';
}
