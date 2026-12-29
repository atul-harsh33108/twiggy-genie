import crypto from 'node:crypto';
import { callRpc, fetchDishesForRestaurant, fetchDishWithRestaurant, fetchRestaurantById } from './db';
import { viewCart } from './commerce';
import {
  HIGH_VALUE_THRESHOLD_INR,
  calculateDeliveryFee,
  sanitizeMerchantText,
  validateDishForUser,
} from './guardrails';
import {
  CommerceError,
  type CartSummary,
  type Diet,
  type Dish,
  type Restaurant,
  type UserProfile,
  type VegType,
} from './types';

export interface GroupOrderItemView {
  id: string;
  participant_name: string;
  dish_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  prep_minutes: number;
  quantity: number;
  line_total: number;
  added_at: string;
}

export interface GroupMenuDish extends Dish {
  safe_for_group: boolean;
  safety_reason?: string;
}

export interface GroupParticipantSummary {
  name: string;
  item_count: number;
  subtotal: number;
  items: GroupOrderItemView[];
}

export interface GroupOrderView {
  code: string;
  title: string;
  enforce_host_guardrails: boolean;
  status: 'OPEN' | 'MERGED' | 'CLOSED';
  is_expired: boolean;
  created_at: string;
  expires_at: string;
  host: {
    id: string;
    name: string;
    city: string;
    diet: Diet;
    allergens: string[];
  };
  restaurant: Omit<Restaurant, 'description'> & {
    description: string;
    injection_stripped: boolean;
  };
  items: GroupOrderItemView[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  total_amount: number;
  exceeds_2000_threshold: boolean;
  participants: GroupParticipantSummary[];
  menu?: GroupMenuDish[];
}

export interface GroupOrderSummaryRow {
  code: string;
  title: string;
  restaurant_id: string;
  restaurant_name: string;
  enforce_host_guardrails: boolean;
  status: 'OPEN' | 'MERGED' | 'CLOSED';
  item_count: number;
  subtotal: number;
  created_at: string;
  expires_at: string;
}

interface RawGroupRow {
  code: string;
  title: string;
  enforce_host_guardrails: boolean;
  status: 'OPEN' | 'MERGED' | 'CLOSED';
  created_at: string;
  expires_at: string;
  host: {
    id: string;
    name: string;
    city: string;
    diet: Diet;
    allergens: string[];
    lat: number;
    lng: number;
  };
  restaurant: Restaurant;
  items: GroupOrderItemView[];
}

function generateGroupCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  const bytes = crypto.randomBytes(5);
  for (let i = 0; i < 5; i++) {
    suffix += chars[bytes[i] % chars.length];
  }
  return `GRP${suffix}`;
}

function formatGroupView(raw: RawGroupRow, menuDishes?: Dish[]): GroupOrderView {
  const items = raw.items ?? [];
  const itemCount = items.reduce((s, i) => s + i.quantity, 0);
  const subtotal = items.reduce((s, i) => s + i.line_total, 0);
  const deliveryFee = calculateDeliveryFee(subtotal);
  const totalAmount = subtotal + deliveryFee;
  const san = sanitizeMerchantText(raw.restaurant.description);
  const isExpired = new Date(raw.expires_at).getTime() <= Date.now();

  const byParticipant = new Map<string, GroupParticipantSummary>();
  for (const item of items) {
    const key = item.participant_name.trim().toLowerCase();
    const existing = byParticipant.get(key) ?? {
      name: item.participant_name,
      item_count: 0,
      subtotal: 0,
      items: [],
    };
    existing.item_count += item.quantity;
    existing.subtotal += item.line_total;
    existing.items.push(item);
    byParticipant.set(key, existing);
  }

  const menu: GroupMenuDish[] | undefined = menuDishes?.map((d) => {
    if (!raw.enforce_host_guardrails) {
      return { ...d, safe_for_group: true };
    }
    const check = validateDishForUser({ diet: raw.host.diet, allergens: raw.host.allergens }, d);
    return {
      ...d,
      safe_for_group: check.allowed,
      ...(check.allowed ? {} : { safety_reason: check.reason }),
    };
  });

  return {
    code: raw.code,
    title: raw.title,
    enforce_host_guardrails: raw.enforce_host_guardrails,
    status: raw.status,
    is_expired: isExpired,
    created_at: raw.created_at,
    expires_at: raw.expires_at,
    host: {
      id: raw.host.id,
      name: raw.host.name,
      city: raw.host.city,
      diet: raw.host.diet,
      allergens: raw.host.allergens ?? [],
    },
    restaurant: {
      ...raw.restaurant,
      description: san.cleanText,
      injection_stripped: san.injectionDetected,
    },
    items,
    item_count: itemCount,
    subtotal,
    delivery_fee: deliveryFee,
    total_amount: totalAmount,
    exceeds_2000_threshold: totalAmount > HIGH_VALUE_THRESHOLD_INR,
    participants: Array.from(byParticipant.values()),
    ...(menu ? { menu } : {}),
  };
}

export async function createGroupOrder(
  host: UserProfile,
  params: { restaurant_id: string; title?: string; enforce_host_guardrails?: boolean }
): Promise<GroupOrderView> {
  const restaurant = await fetchRestaurantById(params.restaurant_id);
  if (!restaurant) {
    throw new CommerceError('RESTAURANT_NOT_FOUND', `Restaurant "${params.restaurant_id}" was not found.`, 404);
  }
  if (!restaurant.is_open) {
    throw new CommerceError(
      'RESTAURANT_CLOSED',
      `Cannot start a group order: ${restaurant.name} (${restaurant.id}) is currently closed.`,
      400
    );
  }

  const code = generateGroupCode();
  await callRpc('tg_create_group_order', {
    p_code: code,
    p_host_user_id: host.id,
    p_restaurant_id: restaurant.id,
    p_title: params.title?.trim() || `${host.name.split(' ')[0]}'s Group Order`,
    p_enforce_host_guardrails: params.enforce_host_guardrails !== false,
  });

  return getGroupOrderView(code, false);
}

export async function listUserGroupOrders(host: UserProfile, limit = 10): Promise<GroupOrderSummaryRow[]> {
  const rows = await callRpc<GroupOrderSummaryRow[]>('tg_list_user_group_orders', {
    p_host_user_id: host.id,
    p_limit: limit,
  });
  return rows ?? [];
}

export async function getGroupOrderView(code: string, includeMenu = true): Promise<GroupOrderView> {
  const cleanCode = code.trim().toUpperCase();
  const raw = await callRpc<RawGroupRow | null>('tg_get_group_order', { p_code: cleanCode });
  if (!raw) {
    throw new CommerceError('GROUP_NOT_FOUND', `Group order "${cleanCode}" was not found.`, 404);
  }
  const menu = includeMenu ? await fetchDishesForRestaurant(raw.restaurant.id) : undefined;
  return formatGroupView(raw, menu);
}

export async function addGroupOrderItem(
  code: string,
  params: { participant_name: string; dish_id: string; quantity?: number }
): Promise<GroupOrderView> {
  const cleanCode = code.trim().toUpperCase();
  const participant = params.participant_name.trim().slice(0, 40);
  if (!participant) {
    throw new CommerceError('INVALID_NAME', 'Please enter your name before adding items.', 400);
  }
  const quantity = Math.round(params.quantity ?? 1);
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > 25) {
    throw new CommerceError('INVALID_QUANTITY', 'Quantity must be between 1 and 25.', 400);
  }

  const raw = await callRpc<RawGroupRow | null>('tg_get_group_order', { p_code: cleanCode });
  if (!raw) {
    throw new CommerceError('GROUP_NOT_FOUND', `Group order "${cleanCode}" was not found.`, 404);
  }
  if (raw.status !== 'OPEN') {
    throw new CommerceError('GROUP_NOT_OPEN', `This group order is already ${raw.status.toLowerCase()}.`, 409);
  }
  if (new Date(raw.expires_at).getTime() <= Date.now()) {
    throw new CommerceError('GROUP_EXPIRED', 'This group order link has expired.', 410);
  }

  const found = await fetchDishWithRestaurant(params.dish_id);
  if (!found) {
    throw new CommerceError('DISH_NOT_FOUND', `Dish "${params.dish_id}" was not found.`, 404);
  }
  if (!found.restaurant.is_open) {
    throw new CommerceError('RESTAURANT_CLOSED', `${found.restaurant.name} is currently closed.`, 400);
  }
  if (found.dish.restaurant_id !== raw.restaurant.id) {
    throw new CommerceError(
      'WRONG_RESTAURANT',
      `This group order is locked to ${raw.restaurant.name} (${raw.restaurant.id}).`,
      400
    );
  }

  // Code-level host guardrail enforcement on shared links
  if (raw.enforce_host_guardrails) {
    const check = validateDishForUser({ diet: raw.host.diet, allergens: raw.host.allergens }, found.dish);
    if (!check.allowed) {
      throw new CommerceError(check.code, `${check.reason} (Host group guardrail active)`, 400, {
        dish_id: found.dish.id,
        host_diet: raw.host.diet,
        host_allergens: raw.host.allergens,
      });
    }
  }

  const updated = await callRpc<RawGroupRow>('tg_add_group_item', {
    p_code: cleanCode,
    p_participant_name: participant,
    p_dish_id: found.dish.id,
    p_quantity: quantity,
  });

  return formatGroupView(updated);
}

export async function removeGroupOrderItem(code: string, itemId: string): Promise<GroupOrderView> {
  const cleanCode = code.trim().toUpperCase();
  const raw = await callRpc<RawGroupRow | null>('tg_get_group_order', { p_code: cleanCode });
  if (!raw) {
    throw new CommerceError('GROUP_NOT_FOUND', `Group order "${cleanCode}" was not found.`, 404);
  }
  if (raw.status !== 'OPEN') {
    throw new CommerceError('GROUP_NOT_OPEN', `This group order is already ${raw.status.toLowerCase()}.`, 409);
  }
  const updated = await callRpc<RawGroupRow>('tg_remove_group_item', {
    p_code: cleanCode,
    p_item_id: itemId,
  });
  return formatGroupView(updated);
}

export async function mergeGroupOrderToHostCart(host: UserProfile, code: string): Promise<CartSummary> {
  const cleanCode = code.trim().toUpperCase();
  const raw = await callRpc<RawGroupRow | null>('tg_get_group_order', { p_code: cleanCode });
  if (!raw) {
    throw new CommerceError('GROUP_NOT_FOUND', `Group order "${cleanCode}" was not found.`, 404);
  }
  if (raw.host.id !== host.id) {
    throw new CommerceError('FORBIDDEN', 'Only the group order host can import this basket into their cart.', 403);
  }
  if (raw.status !== 'OPEN') {
    throw new CommerceError('GROUP_NOT_OPEN', `Group order is already ${raw.status.toLowerCase()}.`, 409);
  }
  if (!raw.restaurant.is_open) {
    throw new CommerceError('RESTAURANT_CLOSED', `${raw.restaurant.name} is currently closed.`, 400);
  }
  if (!raw.items || raw.items.length === 0) {
    throw new CommerceError('GROUP_EMPTY', 'Add at least one dish before importing to your cart.', 400);
  }

  // Re-validate every dish against the host's current diet & allergen guardrails before merging into cart
  for (const item of raw.items) {
    const check = validateDishForUser(host, {
      id: item.dish_id,
      name: item.name,
      veg_type: item.veg_type,
      jain_friendly: item.jain_friendly,
      allergens: item.allergens,
    });
    if (!check.allowed) {
      throw new CommerceError(
        check.code,
        `Cannot import group order: ${check.reason} Remove this item before importing.`,
        400
      );
    }
  }

  try {
    await callRpc('tg_merge_group_to_host_cart', {
      p_code: cleanCode,
      p_host_user_id: host.id,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const errCode = msg.includes(':') ? msg.split(':')[0].trim() : 'MERGE_FAILED';
    throw new CommerceError(errCode, msg, 400);
  }

  return viewCart(host);
}
