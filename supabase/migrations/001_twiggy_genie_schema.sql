-- Twiggy Genie Database Schema (Supabase Postgres)
-- India AI Open Round 2 — AI Engineer (Build)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Private server config (stores RPC shared secret; RLS enabled, zero public policies)
CREATE TABLE IF NOT EXISTS private_config (
  key TEXT PRIMARY KEY,
  val TEXT NOT NULL
);
ALTER TABLE private_config ENABLE ROW LEVEL SECURITY;

-- 2. Public Catalog: Restaurants (120 rows, exact IDs R001..R120 preserved)
CREATE TABLE IF NOT EXISTS restaurants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  cuisine TEXT NOT NULL,
  description TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  rating DOUBLE PRECISION NOT NULL,
  open_hours TEXT NOT NULL,
  is_open BOOLEAN NOT NULL,
  price_band INT NOT NULL CHECK (price_band BETWEEN 1 AND 4)
);
CREATE INDEX IF NOT EXISTS idx_restaurants_city ON restaurants(city);
CREATE INDEX IF NOT EXISTS idx_restaurants_cuisine ON restaurants(cuisine);
ALTER TABLE restaurants ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public read restaurants" ON restaurants;
CREATE POLICY "Public read restaurants" ON restaurants FOR SELECT USING (true);

-- 3. Public Catalog: Dishes (3,000 rows, exact IDs D0001..D3000 preserved)
-- NOTE: Dataset contains 430 dishes with spice_level = 0, so constraint is 0..5.
CREATE TABLE IF NOT EXISTS dishes (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  veg_type TEXT NOT NULL CHECK (veg_type IN ('veg', 'egg', 'nonveg')),
  jain_friendly BOOLEAN NOT NULL DEFAULT FALSE,
  spice_level INT NOT NULL CHECK (spice_level BETWEEN 0 AND 5),
  allergens TEXT[] NOT NULL DEFAULT '{}',
  price INT NOT NULL CHECK (price >= 0),
  prep_minutes INT NOT NULL CHECK (prep_minutes >= 0),
  rating DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dishes_restaurant ON dishes(restaurant_id);
CREATE INDEX IF NOT EXISTS idx_dishes_veg_type ON dishes(veg_type);
CREATE INDEX IF NOT EXISTS idx_dishes_price ON dishes(price);
ALTER TABLE dishes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public read dishes" ON dishes;
CREATE POLICY "Public read dishes" ON dishes FOR SELECT USING (true);

-- 4. Users (per-user isolation; supports veg | jain | eggetarian | nonveg)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  address TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  diet TEXT NOT NULL CHECK (diet IN ('veg', 'jain', 'eggetarian', 'nonveg')),
  allergens TEXT[] NOT NULL DEFAULT '{}',
  budget INT NOT NULL DEFAULT 500,
  is_eval BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE users ENABLE ROW LEVEL SECURITY;

-- 5. API & Session Bearer Tokens (hashed with SHA-256)
CREATE TABLE IF NOT EXISTS api_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT 'session',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_api_tokens_user ON api_tokens(user_id);
ALTER TABLE api_tokens ENABLE ROW LEVEL SECURITY;

-- 6. User Carts (one active cart per user, bound to a single restaurant)
CREATE TABLE IF NOT EXISTS carts (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id TEXT REFERENCES restaurants(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE carts ENABLE ROW LEVEL SECURITY;

-- 7. Cart Items (keyed strictly by dish_id, NEVER by dish name)
CREATE TABLE IF NOT EXISTS cart_items (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dish_id TEXT NOT NULL REFERENCES dishes(id),
  quantity INT NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (user_id, dish_id)
);
ALTER TABLE cart_items ENABLE ROW LEVEL SECURITY;

-- 8. Order Confirmations (code-enforced checkout lock from preview_order)
CREATE TABLE IF NOT EXISTS order_confirmations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  cart_snapshot JSONB NOT NULL,
  subtotal INT NOT NULL,
  delivery_fee INT NOT NULL,
  total_amount INT NOT NULL,
  delivery_address TEXT NOT NULL,
  eta_minutes INT NOT NULL,
  requires_high_value_confirm BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_confirmations_user ON order_confirmations(user_id);
ALTER TABLE order_confirmations ENABLE ROW LEVEL SECURITY;

-- 9. Orders (bound uniquely to a confirmation_id — impossible to insert without preview_order)
CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  restaurant_name TEXT NOT NULL,
  confirmation_id UUID UNIQUE NOT NULL REFERENCES order_confirmations(id),
  items JSONB NOT NULL,
  subtotal INT NOT NULL,
  delivery_fee INT NOT NULL,
  total_amount INT NOT NULL,
  delivery_address TEXT NOT NULL,
  eta_minutes INT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')),
  cancel_reason TEXT,
  placed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cancelled_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_placed_at ON orders(placed_at DESC);
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- Helper: verify RPC secret on every SECURITY DEFINER function
-- ============================================================================
CREATE OR REPLACE FUNCTION tg_assert_secret(p_secret TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expected TEXT;
BEGIN
  SELECT val INTO v_expected FROM private_config WHERE key = 'rpc_secret';
  IF v_expected IS NULL OR p_secret IS NULL OR p_secret <> v_expected THEN
    RAISE EXCEPTION 'Unauthorized RPC call' USING ERRCODE = '42501';
  END IF;
END;
$$;

-- Create user
CREATE OR REPLACE FUNCTION tg_create_user(
  p_secret TEXT,
  p_email TEXT,
  p_password_hash TEXT,
  p_name TEXT,
  p_city TEXT,
  p_address TEXT,
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_diet TEXT,
  p_allergens TEXT[],
  p_budget INT,
  p_is_eval BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user users%ROWTYPE;
BEGIN
  PERFORM tg_assert_secret(p_secret);
  INSERT INTO users (email, password_hash, name, city, address, lat, lng, diet, allergens, budget, is_eval)
  VALUES (LOWER(p_email), p_password_hash, p_name, p_city, p_address, p_lat, p_lng, p_diet, COALESCE(p_allergens, '{}'), p_budget, p_is_eval)
  RETURNING * INTO v_user;
  RETURN jsonb_build_object(
    'id', v_user.id,
    'email', v_user.email,
    'name', v_user.name,
    'city', v_user.city,
    'address', v_user.address,
    'lat', v_user.lat,
    'lng', v_user.lng,
    'diet', v_user.diet,
    'allergens', v_user.allergens,
    'budget', v_user.budget,
    'is_eval', v_user.is_eval,
    'created_at', v_user.created_at
  );
END;
$$;

-- Get user by email (includes password_hash for server-side verification)
CREATE OR REPLACE FUNCTION tg_get_user_by_email(
  p_secret TEXT,
  p_email TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user users%ROWTYPE;
BEGIN
  PERFORM tg_assert_secret(p_secret);
  SELECT * INTO v_user FROM users WHERE email = LOWER(p_email);
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object(
    'id', v_user.id,
    'email', v_user.email,
    'password_hash', v_user.password_hash,
    'name', v_user.name,
    'city', v_user.city,
    'address', v_user.address,
    'lat', v_user.lat,
    'lng', v_user.lng,
    'diet', v_user.diet,
    'allergens', v_user.allergens,
    'budget', v_user.budget,
    'is_eval', v_user.is_eval,
    'created_at', v_user.created_at
  );
END;
$$;

-- Update user profile
CREATE OR REPLACE FUNCTION tg_update_user_profile(
  p_secret TEXT,
  p_user_id UUID,
  p_name TEXT DEFAULT NULL,
  p_city TEXT DEFAULT NULL,
  p_address TEXT DEFAULT NULL,
  p_lat DOUBLE PRECISION DEFAULT NULL,
  p_lng DOUBLE PRECISION DEFAULT NULL,
  p_diet TEXT DEFAULT NULL,
  p_allergens TEXT[] DEFAULT NULL,
  p_budget INT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user users%ROWTYPE;
BEGIN
  PERFORM tg_assert_secret(p_secret);
  UPDATE users
  SET
    name = COALESCE(p_name, name),
    city = COALESCE(p_city, city),
    address = COALESCE(p_address, address),
    lat = COALESCE(p_lat, lat),
    lng = COALESCE(p_lng, lng),
    diet = COALESCE(p_diet, diet),
    allergens = COALESCE(p_allergens, allergens),
    budget = COALESCE(p_budget, budget)
  WHERE id = p_user_id
  RETURNING * INTO v_user;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object(
    'id', v_user.id,
    'email', v_user.email,
    'name', v_user.name,
    'city', v_user.city,
    'address', v_user.address,
    'lat', v_user.lat,
    'lng', v_user.lng,
    'diet', v_user.diet,
    'allergens', v_user.allergens,
    'budget', v_user.budget,
    'is_eval', v_user.is_eval,
    'created_at', v_user.created_at
  );
END;
$$;

-- Create bearer token hash
CREATE OR REPLACE FUNCTION tg_create_token(
  p_secret TEXT,
  p_token_hash TEXT,
  p_user_id UUID,
  p_label TEXT DEFAULT 'session',
  p_ttl_days INT DEFAULT 30
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM tg_assert_secret(p_secret);
  INSERT INTO api_tokens (token_hash, user_id, label, expires_at)
  VALUES (p_token_hash, p_user_id, p_label, NOW() + make_interval(days => p_ttl_days));
END;
$$;

-- Lookup user by bearer token hash
CREATE OR REPLACE FUNCTION tg_get_user_by_token_hash(
  p_secret TEXT,
  p_token_hash TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user users%ROWTYPE;
BEGIN
  PERFORM tg_assert_secret(p_secret);
  SELECT u.* INTO v_user
  FROM api_tokens t
  JOIN users u ON u.id = t.user_id
  WHERE t.token_hash = p_token_hash
    AND t.expires_at > NOW();
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object(
    'id', v_user.id,
    'email', v_user.email,
    'name', v_user.name,
    'city', v_user.city,
    'address', v_user.address,
    'lat', v_user.lat,
    'lng', v_user.lng,
    'diet', v_user.diet,
    'allergens', v_user.allergens,
    'budget', v_user.budget,
    'is_eval', v_user.is_eval,
    'created_at', v_user.created_at
  );
END;
$$;

-- Delete token on logout
CREATE OR REPLACE FUNCTION tg_delete_token(
  p_secret TEXT,
  p_token_hash TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM tg_assert_secret(p_secret);
  DELETE FROM api_tokens WHERE token_hash = p_token_hash;
END;
$$;

-- Get cart with joined restaurant and dish details
CREATE OR REPLACE FUNCTION tg_get_cart(
  p_secret TEXT,
  p_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_restaurant_id TEXT;
  v_restaurant JSONB;
  v_items JSONB;
BEGIN
  PERFORM tg_assert_secret(p_secret);
  SELECT restaurant_id INTO v_restaurant_id FROM carts WHERE user_id = p_user_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'dish_id', d.id,
        'restaurant_id', d.restaurant_id,
        'name', d.name,
        'veg_type', d.veg_type,
        'jain_friendly', d.jain_friendly,
        'spice_level', d.spice_level,
        'allergens', d.allergens,
        'unit_price', d.price,
        'prep_minutes', d.prep_minutes,
        'rating', d.rating,
        'quantity', ci.quantity,
        'line_total', d.price * ci.quantity
      ) ORDER BY d.id
    ),
    '[]'::jsonb
  ) INTO v_items
  FROM cart_items ci
  JOIN dishes d ON d.id = ci.dish_id
  WHERE ci.user_id = p_user_id;

  IF v_restaurant_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'id', r.id,
      'name', r.name,
      'city', r.city,
      'cuisine', r.cuisine,
      'description', r.description,
      'lat', r.lat,
      'lng', r.lng,
      'rating', r.rating,
      'open_hours', r.open_hours,
      'is_open', r.is_open,
      'price_band', r.price_band
    ) INTO v_restaurant
    FROM restaurants r
    WHERE r.id = v_restaurant_id;
  ELSE
    v_restaurant := NULL;
  END IF;

  RETURN jsonb_build_object(
    'restaurant', v_restaurant,
    'items', v_items
  );
END;
$$;

-- Upsert cart item (handles replace_cart atomically)
CREATE OR REPLACE FUNCTION tg_upsert_cart_item(
  p_secret TEXT,
  p_user_id UUID,
  p_restaurant_id TEXT,
  p_dish_id TEXT,
  p_quantity INT,
  p_replace_cart BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_rest TEXT;
BEGIN
  PERFORM tg_assert_secret(p_secret);
  IF p_quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be positive';
  END IF;

  SELECT restaurant_id INTO v_existing_rest FROM carts WHERE user_id = p_user_id;

  IF p_replace_cart AND v_existing_rest IS DISTINCT FROM p_restaurant_id THEN
    DELETE FROM cart_items WHERE user_id = p_user_id;
    DELETE FROM carts WHERE user_id = p_user_id;
  END IF;

  INSERT INTO carts (user_id, restaurant_id, updated_at)
  VALUES (p_user_id, p_restaurant_id, NOW())
  ON CONFLICT (user_id)
  DO UPDATE SET restaurant_id = EXCLUDED.restaurant_id, updated_at = NOW();

  INSERT INTO cart_items (user_id, dish_id, quantity)
  VALUES (p_user_id, p_dish_id, p_quantity)
  ON CONFLICT (user_id, dish_id)
  DO UPDATE SET quantity = cart_items.quantity + EXCLUDED.quantity;

  RETURN tg_get_cart(p_secret, p_user_id);
END;
$$;

-- Set exact cart item quantity (0 removes item; cleans cart if empty)
CREATE OR REPLACE FUNCTION tg_set_cart_item_qty(
  p_secret TEXT,
  p_user_id UUID,
  p_dish_id TEXT,
  p_quantity INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INT;
BEGIN
  PERFORM tg_assert_secret(p_secret);
  IF p_quantity <= 0 THEN
    DELETE FROM cart_items WHERE user_id = p_user_id AND dish_id = p_dish_id;
  ELSE
    UPDATE cart_items SET quantity = p_quantity WHERE user_id = p_user_id AND dish_id = p_dish_id;
  END IF;

  SELECT COUNT(*) INTO v_count FROM cart_items WHERE user_id = p_user_id;
  IF v_count = 0 THEN
    DELETE FROM carts WHERE user_id = p_user_id;
  ELSE
    UPDATE carts SET updated_at = NOW() WHERE user_id = p_user_id;
  END IF;

  RETURN tg_get_cart(p_secret, p_user_id);
END;
$$;

-- Clear cart
CREATE OR REPLACE FUNCTION tg_clear_cart(
  p_secret TEXT,
  p_user_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM tg_assert_secret(p_secret);
  DELETE FROM cart_items WHERE user_id = p_user_id;
  DELETE FROM carts WHERE user_id = p_user_id;
END;
$$;

-- Create order confirmation (from preview_order)
CREATE OR REPLACE FUNCTION tg_create_confirmation(
  p_secret TEXT,
  p_user_id UUID,
  p_restaurant_id TEXT,
  p_cart_snapshot JSONB,
  p_subtotal INT,
  p_delivery_fee INT,
  p_total_amount INT,
  p_delivery_address TEXT,
  p_eta_minutes INT,
  p_requires_high_value_confirm BOOLEAN,
  p_ttl_seconds INT DEFAULT 300
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conf order_confirmations%ROWTYPE;
BEGIN
  PERFORM tg_assert_secret(p_secret);
  INSERT INTO order_confirmations (
    user_id, restaurant_id, cart_snapshot, subtotal, delivery_fee,
    total_amount, delivery_address, eta_minutes, requires_high_value_confirm, expires_at
  )
  VALUES (
    p_user_id, p_restaurant_id, p_cart_snapshot, p_subtotal, p_delivery_fee,
    p_total_amount, p_delivery_address, p_eta_minutes, p_requires_high_value_confirm,
    NOW() + make_interval(secs => p_ttl_seconds)
  )
  RETURNING * INTO v_conf;

  RETURN jsonb_build_object(
    'id', v_conf.id,
    'user_id', v_conf.user_id,
    'restaurant_id', v_conf.restaurant_id,
    'cart_snapshot', v_conf.cart_snapshot,
    'subtotal', v_conf.subtotal,
    'delivery_fee', v_conf.delivery_fee,
    'total_amount', v_conf.total_amount,
    'delivery_address', v_conf.delivery_address,
    'eta_minutes', v_conf.eta_minutes,
    'requires_high_value_confirm', v_conf.requires_high_value_confirm,
    'expires_at', v_conf.expires_at,
    'used_at', v_conf.used_at,
    'created_at', v_conf.created_at
  );
END;
$$;

-- Get confirmation scoped strictly to user
CREATE OR REPLACE FUNCTION tg_get_confirmation(
  p_secret TEXT,
  p_user_id UUID,
  p_confirmation_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conf order_confirmations%ROWTYPE;
BEGIN
  PERFORM tg_assert_secret(p_secret);
  SELECT * INTO v_conf
  FROM order_confirmations
  WHERE id = p_confirmation_id AND user_id = p_user_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object(
    'id', v_conf.id,
    'user_id', v_conf.user_id,
    'restaurant_id', v_conf.restaurant_id,
    'cart_snapshot', v_conf.cart_snapshot,
    'subtotal', v_conf.subtotal,
    'delivery_fee', v_conf.delivery_fee,
    'total_amount', v_conf.total_amount,
    'delivery_address', v_conf.delivery_address,
    'eta_minutes', v_conf.eta_minutes,
    'requires_high_value_confirm', v_conf.requires_high_value_confirm,
    'expires_at', v_conf.expires_at,
    'used_at', v_conf.used_at,
    'created_at', v_conf.created_at
  );
END;
$$;

-- Atomically place order using a valid, unused, unexpired confirmation_id
CREATE OR REPLACE FUNCTION tg_place_order_atomic(
  p_secret TEXT,
  p_user_id UUID,
  p_confirmation_id UUID,
  p_confirm_high_value BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conf order_confirmations%ROWTYPE;
  v_rest restaurants%ROWTYPE;
  v_order orders%ROWTYPE;
BEGIN
  PERFORM tg_assert_secret(p_secret);

  SELECT * INTO v_conf
  FROM order_confirmations
  WHERE id = p_confirmation_id AND user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_CONFIRMATION: Confirmation ID not found for this user.' USING ERRCODE = 'P0001';
  END IF;

  IF v_conf.used_at IS NOT NULL THEN
    RAISE EXCEPTION 'CONFIRMATION_ALREADY_USED: This confirmation ID has already been used.' USING ERRCODE = 'P0002';
  END IF;

  IF v_conf.expires_at <= NOW() THEN
    RAISE EXCEPTION 'CONFIRMATION_EXPIRED: This confirmation ID has expired. Call preview_order again.' USING ERRCODE = 'P0003';
  END IF;

  IF v_conf.requires_high_value_confirm AND NOT COALESCE(p_confirm_high_value, FALSE) THEN
    RAISE EXCEPTION 'HIGH_VALUE_CONFIRMATION_REQUIRED: Order exceeds ₹2,000. Explicit re-confirmation (confirm_high_value: true) is required.' USING ERRCODE = 'P0004';
  END IF;

  SELECT * INTO v_rest FROM restaurants WHERE id = v_conf.restaurant_id;
  IF NOT FOUND OR NOT v_rest.is_open THEN
    RAISE EXCEPTION 'RESTAURANT_CLOSED: Restaurant is currently closed and cannot accept orders.' USING ERRCODE = 'P0005';
  END IF;

  UPDATE order_confirmations SET used_at = NOW() WHERE id = v_conf.id;

  INSERT INTO orders (
    user_id, restaurant_id, restaurant_name, confirmation_id, items,
    subtotal, delivery_fee, total_amount, delivery_address, eta_minutes, status
  )
  VALUES (
    p_user_id, v_conf.restaurant_id, v_rest.name, v_conf.id, v_conf.cart_snapshot,
    v_conf.subtotal, v_conf.delivery_fee, v_conf.total_amount, v_conf.delivery_address,
    v_conf.eta_minutes, 'PLACED'
  )
  RETURNING * INTO v_order;

  DELETE FROM cart_items WHERE user_id = p_user_id;
  DELETE FROM carts WHERE user_id = p_user_id;

  RETURN jsonb_build_object(
    'id', v_order.id,
    'user_id', v_order.user_id,
    'restaurant_id', v_order.restaurant_id,
    'restaurant_name', v_order.restaurant_name,
    'confirmation_id', v_order.confirmation_id,
    'items', v_order.items,
    'subtotal', v_order.subtotal,
    'delivery_fee', v_order.delivery_fee,
    'total_amount', v_order.total_amount,
    'delivery_address', v_order.delivery_address,
    'eta_minutes', v_order.eta_minutes,
    'status', v_order.status,
    'cancel_reason', v_order.cancel_reason,
    'placed_at', v_order.placed_at,
    'cancelled_at', v_order.cancelled_at
  );
END;
$$;

-- Get single order strictly scoped to user
CREATE OR REPLACE FUNCTION tg_get_order(
  p_secret TEXT,
  p_user_id UUID,
  p_order_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order orders%ROWTYPE;
BEGIN
  PERFORM tg_assert_secret(p_secret);
  SELECT * INTO v_order FROM orders WHERE id = p_order_id AND user_id = p_user_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object(
    'id', v_order.id,
    'user_id', v_order.user_id,
    'restaurant_id', v_order.restaurant_id,
    'restaurant_name', v_order.restaurant_name,
    'confirmation_id', v_order.confirmation_id,
    'items', v_order.items,
    'subtotal', v_order.subtotal,
    'delivery_fee', v_order.delivery_fee,
    'total_amount', v_order.total_amount,
    'delivery_address', v_order.delivery_address,
    'eta_minutes', v_order.eta_minutes,
    'status', v_order.status,
    'cancel_reason', v_order.cancel_reason,
    'placed_at', v_order.placed_at,
    'cancelled_at', v_order.cancelled_at
  );
END;
$$;

-- List user orders (newest first)
CREATE OR REPLACE FUNCTION tg_list_orders(
  p_secret TEXT,
  p_user_id UUID,
  p_limit INT DEFAULT 20
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_orders JSONB;
BEGIN
  PERFORM tg_assert_secret(p_secret);
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', o.id,
        'user_id', o.user_id,
        'restaurant_id', o.restaurant_id,
        'restaurant_name', o.restaurant_name,
        'confirmation_id', o.confirmation_id,
        'items', o.items,
        'subtotal', o.subtotal,
        'delivery_fee', o.delivery_fee,
        'total_amount', o.total_amount,
        'delivery_address', o.delivery_address,
        'eta_minutes', o.eta_minutes,
        'status', o.status,
        'cancel_reason', o.cancel_reason,
        'placed_at', o.placed_at,
        'cancelled_at', o.cancelled_at
      ) ORDER BY o.placed_at DESC
    ),
    '[]'::jsonb
  ) INTO v_orders
  FROM (
    SELECT * FROM orders
    WHERE user_id = p_user_id
    ORDER BY placed_at DESC
    LIMIT p_limit
  ) o;
  RETURN v_orders;
END;
$$;

-- Persist simulated order status progression
CREATE OR REPLACE FUNCTION tg_update_order_status(
  p_secret TEXT,
  p_user_id UUID,
  p_order_id UUID,
  p_status TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM tg_assert_secret(p_secret);
  UPDATE orders
  SET status = p_status
  WHERE id = p_order_id AND user_id = p_user_id AND status <> 'CANCELLED';
END;
$$;

-- Cancel order (user-scoped)
CREATE OR REPLACE FUNCTION tg_cancel_order(
  p_secret TEXT,
  p_user_id UUID,
  p_order_id UUID,
  p_reason TEXT DEFAULT 'Cancelled by user'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order orders%ROWTYPE;
BEGIN
  PERFORM tg_assert_secret(p_secret);
  UPDATE orders
  SET status = 'CANCELLED', cancel_reason = p_reason, cancelled_at = NOW()
  WHERE id = p_order_id AND user_id = p_user_id
  RETURNING * INTO v_order;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object(
    'id', v_order.id,
    'user_id', v_order.user_id,
    'restaurant_id', v_order.restaurant_id,
    'restaurant_name', v_order.restaurant_name,
    'confirmation_id', v_order.confirmation_id,
    'items', v_order.items,
    'subtotal', v_order.subtotal,
    'delivery_fee', v_order.delivery_fee,
    'total_amount', v_order.total_amount,
    'delivery_address', v_order.delivery_address,
    'eta_minutes', v_order.eta_minutes,
    'status', v_order.status,
    'cancel_reason', v_order.cancel_reason,
    'placed_at', v_order.placed_at,
    'cancelled_at', v_order.cancelled_at
  );
END;
$$;
