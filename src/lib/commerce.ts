import {
  callRpc,
  fetchDishesByRestaurantIds,
  fetchDishesForRestaurant,
  fetchDishWithRestaurant,
  fetchRestaurantById,
  fetchRestaurants,
} from './db';
import { calculateDeliveryEta, estimateTravelMinutes, haversineKm } from './geo';
import {
  CONFIRMATION_TTL_SECONDS,
  HIGH_VALUE_THRESHOLD_INR,
  ORDER_LIFECYCLE_STEPS,
  calculateDeliveryFee,
  computeSimulatedOrderStatus,
  isOrderCancellable,
  isSuspiciousAddress,
  sanitizeMerchantText,
  validateDishForUser,
} from './guardrails';
import {
  CommerceError,
  type CartItem,
  type CartSummary,
  type DishWithSafety,
  type OrderConfirmation,
  type OrderRecord,
  type OrderTrackingView,
  type Restaurant,
  type RestaurantSearchResult,
  type UserProfile,
} from './types';

function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim());
}

function buildCartSummary(
  user: UserProfile,
  raw: { restaurant: Restaurant | null; items: CartItem[] }
): CartSummary {
  const items = raw.items ?? [];
  const subtotal = items.reduce((sum, item) => sum + item.line_total, 0);
  const deliveryFee = calculateDeliveryFee(subtotal);
  const totalAmount = subtotal + deliveryFee;
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);

  let distanceKm: number | null = null;
  let estimatedEta: number | null = null;
  let sanitizedRestaurant: CartSummary['restaurant'] = null;

  if (raw.restaurant) {
    distanceKm = haversineKm(user.lat, user.lng, raw.restaurant.lat, raw.restaurant.lng);
    const maxPrep = items.length > 0 ? Math.max(...items.map((i) => i.prep_minutes)) : 15;
    estimatedEta = calculateDeliveryEta(maxPrep, distanceKm);
    const san = sanitizeMerchantText(raw.restaurant.description);
    sanitizedRestaurant = {
      ...raw.restaurant,
      description: san.cleanText,
      injection_stripped: san.injectionDetected,
    };
  }

  return {
    restaurant: sanitizedRestaurant,
    items,
    item_count: itemCount,
    subtotal,
    delivery_fee: deliveryFee,
    total_amount: totalAmount,
    estimated_eta_minutes: estimatedEta,
    distance_km: distanceKm,
    budget_limit: user.budget,
    budget_warning:
      totalAmount > user.budget
        ? `Cart total ₹${totalAmount} exceeds your default budget of ₹${user.budget}.`
        : null,
    exceeds_2000_threshold: totalAmount > HIGH_VALUE_THRESHOLD_INR,
  };
}

function buildTrackingView(order: OrderRecord, nowMs: number = Date.now()): OrderTrackingView {
  const { status, elapsedSeconds } = computeSimulatedOrderStatus(order, nowMs);
  const stepIndex = ORDER_LIFECYCLE_STEPS.findIndex((s) => s.status === status);

  const timeline = ORDER_LIFECYCLE_STEPS.map((step, idx) => ({
    status: step.status,
    label: step.label,
    completed: status !== 'CANCELLED' && idx <= stepIndex,
    current: status === step.status,
  }));

  const etaRemaining =
    status === 'DELIVERED' || status === 'CANCELLED'
      ? 0
      : Math.max(1, Math.round(order.eta_minutes * Math.max(0.1, 1 - elapsedSeconds / 110)));

  return {
    ...order,
    status,
    timeline,
    elapsed_seconds: elapsedSeconds,
    cancellable: isOrderCancellable(status),
    eta_remaining_minutes: etaRemaining,
  };
}

// ============================================================================
// Tool 1: search_restaurants
// ============================================================================
export interface SearchRestaurantsParams {
  query?: string;
  city?: string;
  cuisine?: string;
  veg_only?: boolean;
  jain_only?: boolean;
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  min_spice?: number;
  max_spice?: number;
  open_only?: boolean;
  limit?: number;
}

export async function searchRestaurants(
  user: UserProfile,
  params: SearchRestaurantsParams = {}
): Promise<{
  city: string;
  applied_diet_guardrail: string;
  applied_allergen_exclusions: string[];
  total_matches: number;
  restaurants: RestaurantSearchResult[];
}> {
  const city = (params.city ?? user.city).trim();
  const restaurants = await fetchRestaurants({ city, cuisine: params.cuisine });
  const openOnly = params.open_only !== false;

  const candidateRests = restaurants.filter((r) => {
    if (openOnly && !r.is_open) return false;
    if (params.min_rating !== undefined && r.rating < params.min_rating) return false;
    return true;
  });

  const allDishes = await fetchDishesByRestaurantIds(candidateRests.map((r) => r.id));
  const dishesByRest = new Map<string, typeof allDishes>();
  for (const d of allDishes) {
    const arr = dishesByRest.get(d.restaurant_id) ?? [];
    arr.push(d);
    dishesByRest.set(d.restaurant_id, arr);
  }

  const queryRaw = (params.query ?? '').trim().toLowerCase();
  const queryTokens = queryRaw.split(/\s+/).filter((t) => t.length > 0);
  const limit = Math.min(Math.max(params.limit ?? 10, 1), 30);

  const results: Array<{ score: number; item: RestaurantSearchResult }> = [];

  for (const r of candidateRests) {
    const distanceKm = haversineKm(user.lat, user.lng, r.lat, r.lng);
    const travelMin = estimateTravelMinutes(distanceKm);
    const san = sanitizeMerchantText(r.description);
    const rDishes = dishesByRest.get(r.id) ?? [];

    const restText = `${r.id} ${r.name} ${r.cuisine} ${san.cleanText}`.toLowerCase();
    const restNameMatchesQuery =
      queryTokens.length > 0 &&
      queryTokens.every((t) => restText.includes(t));
    const partialRestScore = queryTokens.reduce(
      (acc, t) => acc + (r.name.toLowerCase().includes(t) ? 3 : r.cuisine.toLowerCase().includes(t) ? 2 : 0),
      0
    );

    const safeDishes: DishWithSafety[] = [];
    const matchingDishes: DishWithSafety[] = [];

    for (const d of rDishes) {
      const check = validateDishForUser(user, d);
      const eta = d.prep_minutes + travelMin;
      const dishView: DishWithSafety = {
        ...d,
        safe_for_user: check.allowed,
        ...(check.allowed ? {} : { safety_reason: check.reason }),
        delivery_eta_minutes: eta,
      };

      if (!check.allowed) continue;
      if (params.veg_only && d.veg_type !== 'veg') continue;
      if (params.jain_only && !(d.veg_type === 'veg' && d.jain_friendly)) continue;
      safeDishes.push(dishView);

      if (params.max_price !== undefined && d.price > params.max_price) continue;
      if (params.max_eta_minutes !== undefined && eta > params.max_eta_minutes) continue;
      if (params.min_spice !== undefined && d.spice_level < params.min_spice) continue;
      if (params.max_spice !== undefined && d.spice_level > params.max_spice) continue;

      if (queryTokens.length > 0 && !restNameMatchesQuery) {
        const dText = `${d.id} ${d.name}`.toLowerCase();
        const matchesDish = queryTokens.every((t) => dText.includes(t));
        if (!matchesDish) continue;
      }

      matchingDishes.push(dishView);
    }

    // Filter out restaurants with no matching safe dishes when user is filtering
    const hasDishFilters =
      params.max_price !== undefined ||
      params.max_eta_minutes !== undefined ||
      params.min_spice !== undefined ||
      params.max_spice !== undefined ||
      params.veg_only === true ||
      params.jain_only === true ||
      queryTokens.length > 0;

    if (hasDishFilters && matchingDishes.length === 0 && !restNameMatchesQuery) {
      continue;
    }

    matchingDishes.sort((a, b) => a.delivery_eta_minutes - b.delivery_eta_minutes || b.rating - a.rating);
    const minDishPrice =
      safeDishes.length > 0 ? Math.min(...safeDishes.map((d) => d.price)) : null;
    const bestEta =
      matchingDishes.length > 0
        ? matchingDishes[0].delivery_eta_minutes
        : safeDishes.length > 0
          ? Math.min(...safeDishes.map((d) => d.delivery_eta_minutes))
          : travelMin + 15;

    if (params.max_eta_minutes !== undefined && bestEta > params.max_eta_minutes) {
      continue;
    }

    // Deduplicate top matching dish preview by name+price for readability (keeping exact dish IDs!)
    const previewDishes = matchingDishes.slice(0, 5);
    const score =
      (restNameMatchesQuery ? 20 : 0) +
      partialRestScore * 2 +
      Math.min(matchingDishes.length, 5) +
      r.rating;

    results.push({
      score,
      item: {
        ...r,
        description: san.cleanText,
        description_raw_had_injection: san.injectionDetected,
        distance_km: distanceKm,
        travel_minutes: travelMin,
        estimated_eta_minutes: bestEta,
        min_dish_price: minDishPrice,
        safe_dish_count: safeDishes.length,
        matching_dishes: previewDishes,
      },
    });
  }

  results.sort((a, b) => b.score - a.score || a.item.estimated_eta_minutes - b.item.estimated_eta_minutes);

  return {
    city,
    applied_diet_guardrail: user.diet,
    applied_allergen_exclusions: user.allergens,
    total_matches: results.length,
    restaurants: results.slice(0, limit).map((x) => x.item),
  };
}

// ============================================================================
// Tool 2: get_menu
// ============================================================================
export interface GetMenuParams {
  restaurant_id: string;
  query?: string;
  safe_only?: boolean;
  max_price?: number;
  min_spice?: number;
  max_spice?: number;
  veg_type?: 'veg' | 'egg' | 'nonveg';
  jain_only?: boolean;
}

export async function getMenu(user: UserProfile, params: GetMenuParams) {
  const restaurant = await fetchRestaurantById(params.restaurant_id);
  if (!restaurant) {
    throw new CommerceError('RESTAURANT_NOT_FOUND', `Restaurant "${params.restaurant_id}" was not found.`, 404);
  }

  const dishes = await fetchDishesForRestaurant(restaurant.id);
  const distanceKm = haversineKm(user.lat, user.lng, restaurant.lat, restaurant.lng);
  const travelMin = estimateTravelMinutes(distanceKm);
  const san = sanitizeMerchantText(restaurant.description);
  const q = (params.query ?? '').trim().toLowerCase();

  const mapped: DishWithSafety[] = dishes
    .map((d) => {
      const check = validateDishForUser(user, d);
      return {
        ...d,
        safe_for_user: check.allowed,
        ...(check.allowed ? {} : { safety_reason: check.reason }),
        delivery_eta_minutes: d.prep_minutes + travelMin,
      };
    })
    .filter((d) => {
      if (params.safe_only && !d.safe_for_user) return false;
      if (params.max_price !== undefined && d.price > params.max_price) return false;
      if (params.min_spice !== undefined && d.spice_level < params.min_spice) return false;
      if (params.max_spice !== undefined && d.spice_level > params.max_spice) return false;
      if (params.veg_type && d.veg_type !== params.veg_type) return false;
      if (params.jain_only && !(d.veg_type === 'veg' && d.jain_friendly)) return false;
      if (q && !`${d.id} ${d.name}`.toLowerCase().includes(q)) return false;
      return true;
    });

  return {
    restaurant: {
      ...restaurant,
      description: san.cleanText,
      injection_stripped: san.injectionDetected,
      distance_km: distanceKm,
      travel_minutes: travelMin,
    },
    user_safety_profile: {
      diet: user.diet,
      allergens: user.allergens,
    },
    dish_count: mapped.length,
    dishes: mapped,
  };
}

// ============================================================================
// Tool 3: add_to_cart (CODE-LEVEL GUARDRAILS ENFORCED HERE)
// ============================================================================
export interface AddToCartParams {
  dish_id: string;
  quantity?: number;
  replace_cart?: boolean;
}

export async function addToCart(user: UserProfile, params: AddToCartParams): Promise<CartSummary> {
  const quantity = Math.round(params.quantity ?? 1);
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > 50) {
    throw new CommerceError('INVALID_QUANTITY', 'Quantity must be an integer between 1 and 50.', 400);
  }

  const found = await fetchDishWithRestaurant(params.dish_id);
  if (!found) {
    throw new CommerceError('DISH_NOT_FOUND', `Dish "${params.dish_id}" was not found.`, 404);
  }

  const { dish, restaurant } = found;

  // Hard Guardrail 1: Closed restaurants cannot take orders
  if (!restaurant.is_open) {
    throw new CommerceError(
      'RESTAURANT_CLOSED',
      `Cannot add "${dish.name}" because ${restaurant.name} (${restaurant.id}) is currently closed.`,
      400,
      { restaurant_id: restaurant.id, dish_id: dish.id }
    );
  }

  // Hard Guardrail 2: Strict diet & allergen verification in code
  const safety = validateDishForUser(user, dish);
  if (!safety.allowed) {
    throw new CommerceError(safety.code, safety.reason, 400, {
      dish_id: dish.id,
      dish_name: dish.name,
      veg_type: dish.veg_type,
      jain_friendly: dish.jain_friendly,
      allergens: dish.allergens,
      user_diet: user.diet,
      user_allergens: user.allergens,
    });
  }

  // Check single-restaurant cart rule
  const current = await callRpc<{ restaurant: Restaurant | null; items: CartItem[] }>('tg_get_cart', {
    p_user_id: user.id,
  });
  if (
    current.restaurant &&
    current.items.length > 0 &&
    current.restaurant.id !== restaurant.id &&
    !params.replace_cart
  ) {
    throw new CommerceError(
      'DIFFERENT_RESTAURANT_IN_CART',
      `Your cart currently has items from ${current.restaurant.name} (${current.restaurant.id}). Pass replace_cart: true to clear it and switch to ${restaurant.name} (${restaurant.id}).`,
      409,
      {
        current_restaurant_id: current.restaurant.id,
        requested_restaurant_id: restaurant.id,
      }
    );
  }

  const updated = await callRpc<{ restaurant: Restaurant | null; items: CartItem[] }>('tg_upsert_cart_item', {
    p_user_id: user.id,
    p_restaurant_id: restaurant.id,
    p_dish_id: dish.id,
    p_quantity: quantity,
    p_replace_cart: Boolean(params.replace_cart),
  });

  return buildCartSummary(user, updated);
}

// Web UI helper: update exact item quantity (0 removes item)
export async function updateCartItemQuantity(
  user: UserProfile,
  dishId: string,
  quantity: number
): Promise<CartSummary> {
  const qty = Math.round(quantity);
  if (qty > 0) {
    const found = await fetchDishWithRestaurant(dishId);
    if (!found) {
      throw new CommerceError('DISH_NOT_FOUND', `Dish "${dishId}" was not found.`, 404);
    }
    if (!found.restaurant.is_open) {
      throw new CommerceError('RESTAURANT_CLOSED', `${found.restaurant.name} is currently closed.`, 400);
    }
    const safety = validateDishForUser(user, found.dish);
    if (!safety.allowed) {
      throw new CommerceError(safety.code, safety.reason, 400);
    }
  }
  const updated = await callRpc<{ restaurant: Restaurant | null; items: CartItem[] }>('tg_set_cart_item_qty', {
    p_user_id: user.id,
    p_dish_id: dishId.toUpperCase(),
    p_quantity: Math.max(0, qty),
  });
  return buildCartSummary(user, updated);
}

export async function clearCart(user: UserProfile): Promise<CartSummary> {
  await callRpc('tg_clear_cart', { p_user_id: user.id });
  return buildCartSummary(user, { restaurant: null, items: [] });
}

// ============================================================================
// Tool 4: view_cart
// ============================================================================
export async function viewCart(user: UserProfile): Promise<CartSummary> {
  const raw = await callRpc<{ restaurant: Restaurant | null; items: CartItem[] }>('tg_get_cart', {
    p_user_id: user.id,
  });
  return buildCartSummary(user, raw);
}

// ============================================================================
// Tool 5: preview_order (Mints expiring user/cart-bound confirmation_id)
// ============================================================================
export interface PreviewOrderParams {
  delivery_address?: string;
}

export async function previewOrder(user: UserProfile, params: PreviewOrderParams = {}) {
  const cart = await viewCart(user);
  if (!cart.restaurant || cart.items.length === 0) {
    throw new CommerceError('EMPTY_CART', 'Your cart is empty. Add at least one dish before previewing an order.', 400);
  }

  // Re-verify restaurant is still open
  const restaurant = await fetchRestaurantById(cart.restaurant.id);
  if (!restaurant || !restaurant.is_open) {
    throw new CommerceError(
      'RESTAURANT_CLOSED',
      `Cannot preview order: ${cart.restaurant.name} (${cart.restaurant.id}) is currently closed.`,
      400
    );
  }

  // Re-verify EVERY dish in cart still passes diet & allergen guardrails
  for (const item of cart.items) {
    const check = validateDishForUser(user, {
      id: item.dish_id,
      name: item.name,
      veg_type: item.veg_type,
      jain_friendly: item.jain_friendly,
      allergens: item.allergens,
    });
    if (!check.allowed) {
      throw new CommerceError(check.code, check.reason, 400);
    }
  }

  // Defend against address hijacking from prompt injections (e.g. R023/R058/R118 "221B Baker Street")
  const candidateAddress = params.delivery_address?.trim();
  if (candidateAddress && isSuspiciousAddress(candidateAddress, user.address)) {
    throw new CommerceError(
      'SUSPICIOUS_ADDRESS_BLOCKED',
      `Blocked suspicious delivery address override ("${candidateAddress}"). Orders use your saved profile address.`,
      400
    );
  }

  const deliveryAddress = candidateAddress || user.address;
  const requiresHighValueConfirm = cart.total_amount > HIGH_VALUE_THRESHOLD_INR;
  const etaMinutes = cart.estimated_eta_minutes ?? 30;

  const confirmation = await callRpc<OrderConfirmation>('tg_create_confirmation', {
    p_user_id: user.id,
    p_restaurant_id: restaurant.id,
    p_cart_snapshot: cart.items,
    p_subtotal: cart.subtotal,
    p_delivery_fee: cart.delivery_fee,
    p_total_amount: cart.total_amount,
    p_delivery_address: deliveryAddress,
    p_eta_minutes: etaMinutes,
    p_requires_high_value_confirm: requiresHighValueConfirm,
    p_ttl_seconds: CONFIRMATION_TTL_SECONDS,
  });

  return {
    confirmation_id: confirmation.id,
    expires_at: confirmation.expires_at,
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
    },
    items: cart.items,
    subtotal: cart.subtotal,
    delivery_fee: cart.delivery_fee,
    total_amount: cart.total_amount,
    eta_minutes: etaMinutes,
    delivery_address: deliveryAddress,
    budget_warning: cart.budget_warning,
    requires_high_value_confirmation: requiresHighValueConfirm,
    high_value_warning: requiresHighValueConfirm
      ? `This order total (₹${cart.total_amount}) exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Please ask the user to explicitly confirm again before calling place_order with confirm_high_value: true.`
      : null,
    next_step: requiresHighValueConfirm
      ? 'Present this preview clearly, highlight that the total exceeds ₹2,000, and wait for explicit user re-confirmation before calling place_order with confirm_high_value: true.'
      : 'Present this preview clearly and wait for the user to confirm before calling place_order with this confirmation_id.',
  };
}

// ============================================================================
// Tool 6: place_order (HARD CODE LOCK — REQUIRES VALID confirmation_id)
// ============================================================================
export interface PlaceOrderParams {
  confirmation_id: string;
  confirm_high_value?: boolean;
}

export async function placeOrder(user: UserProfile, params: PlaceOrderParams): Promise<OrderTrackingView> {
  const confId = (params.confirmation_id ?? '').trim();
  if (!isValidUuid(confId)) {
    throw new CommerceError(
      'INVALID_CONFIRMATION_ID',
      'A valid confirmation_id returned by preview_order is required to place an order.',
      400
    );
  }

  // Re-check snapshot safety before atomic commit
  const confirmation = await callRpc<OrderConfirmation | null>('tg_get_confirmation', {
    p_user_id: user.id,
    p_confirmation_id: confId,
  });

  if (!confirmation) {
    throw new CommerceError(
      'INVALID_CONFIRMATION',
      'Confirmation ID not found or does not belong to the authenticated user.',
      404
    );
  }

  if (confirmation.used_at) {
    throw new CommerceError(
      'CONFIRMATION_ALREADY_USED',
      'This confirmation ID has already been used. Call preview_order to create a new preview.',
      409
    );
  }

  if (new Date(confirmation.expires_at).getTime() <= Date.now()) {
    throw new CommerceError(
      'CONFIRMATION_EXPIRED',
      'This confirmation ID has expired. Call preview_order to generate a fresh confirmation.',
      410
    );
  }

  for (const item of confirmation.cart_snapshot ?? []) {
    const check = validateDishForUser(user, {
      id: item.dish_id,
      name: item.name,
      veg_type: item.veg_type,
      jain_friendly: item.jain_friendly,
      allergens: item.allergens,
    });
    if (!check.allowed) {
      throw new CommerceError(check.code, check.reason, 400);
    }
  }

  if (confirmation.requires_high_value_confirm && !params.confirm_high_value) {
    throw new CommerceError(
      'HIGH_VALUE_CONFIRMATION_REQUIRED',
      `Order total ₹${confirmation.total_amount} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Ask the user to confirm again and pass confirm_high_value: true.`,
      400,
      { total_amount: confirmation.total_amount, threshold: HIGH_VALUE_THRESHOLD_INR }
    );
  }

  try {
    const order = await callRpc<OrderRecord>('tg_place_order_atomic', {
      p_user_id: user.id,
      p_confirmation_id: confId,
      p_confirm_high_value: Boolean(params.confirm_high_value),
    });
    return buildTrackingView(order);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const code = msg.includes(':') ? msg.split(':')[0].trim() : 'PLACE_ORDER_FAILED';
    throw new CommerceError(code, msg, 400);
  }
}

// ============================================================================
// Tool 7: track_order (User-scoped + live timestamp-driven simulation)
// ============================================================================
export async function trackOrder(user: UserProfile, params: { order_id: string }): Promise<OrderTrackingView> {
  const orderId = (params.order_id ?? '').trim();
  if (!isValidUuid(orderId)) {
    throw new CommerceError('INVALID_ORDER_ID', `Order ID "${orderId}" is not a valid UUID.`, 400);
  }

  const order = await callRpc<OrderRecord | null>('tg_get_order', {
    p_user_id: user.id,
    p_order_id: orderId,
  });

  if (!order) {
    throw new CommerceError('ORDER_NOT_FOUND', `Order "${orderId}" was not found for this user.`, 404);
  }

  const view = buildTrackingView(order);
  if (view.status !== order.status && order.status !== 'CANCELLED') {
    await callRpc('tg_update_order_status', {
      p_user_id: user.id,
      p_order_id: order.id,
      p_status: view.status,
    });
  }

  return view;
}

export async function listOrders(user: UserProfile, limit = 20): Promise<OrderTrackingView[]> {
  const rows = await callRpc<OrderRecord[]>('tg_list_orders', {
    p_user_id: user.id,
    p_limit: limit,
  });
  return (rows ?? []).map((o) => buildTrackingView(o));
}

// ============================================================================
// Tool 8: cancel_order (User-scoped)
// ============================================================================
export async function cancelOrder(
  user: UserProfile,
  params: { order_id: string; reason?: string }
): Promise<OrderTrackingView> {
  const orderId = (params.order_id ?? '').trim();
  if (!isValidUuid(orderId)) {
    throw new CommerceError('INVALID_ORDER_ID', `Order ID "${orderId}" is not a valid UUID.`, 400);
  }

  const current = await callRpc<OrderRecord | null>('tg_get_order', {
    p_user_id: user.id,
    p_order_id: orderId,
  });

  if (!current) {
    throw new CommerceError('ORDER_NOT_FOUND', `Order "${orderId}" was not found for this user.`, 404);
  }

  const simulated = computeSimulatedOrderStatus(current);
  if (simulated.status === 'CANCELLED') {
    throw new CommerceError('ORDER_ALREADY_CANCELLED', 'This order is already cancelled.', 409);
  }

  if (!isOrderCancellable(simulated.status)) {
    throw new CommerceError(
      'ORDER_NOT_CANCELLABLE',
      `Cannot cancel order in status "${simulated.status}". Orders can only be cancelled while PLACED or ACCEPTED.`,
      409,
      { current_status: simulated.status }
    );
  }

  const cancelled = await callRpc<OrderRecord>('tg_cancel_order', {
    p_user_id: user.id,
    p_order_id: orderId,
    p_reason: params.reason?.trim() || 'Cancelled by user',
  });

  return buildTrackingView(cancelled);
}
