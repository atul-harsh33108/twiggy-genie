-- Twiggy Genie — Bonus Feature: Shareable Group Orders
-- Migration 003: group_orders & group_order_items tables + secret-gated RPCs

CREATE TABLE IF NOT EXISTS group_orders (
  code TEXT PRIMARY KEY,
  host_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  title TEXT NOT NULL DEFAULT 'Group Order',
  enforce_host_guardrails BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'MERGED', 'CLOSED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '4 hours')
);
CREATE INDEX IF NOT EXISTS idx_group_orders_host ON group_orders(host_user_id, created_at DESC);
ALTER TABLE group_orders ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS group_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_code TEXT NOT NULL REFERENCES group_orders(code) ON DELETE CASCADE,
  participant_name TEXT NOT NULL,
  dish_id TEXT NOT NULL REFERENCES dishes(id),
  quantity INT NOT NULL CHECK (quantity > 0),
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_group_order_items_code ON group_order_items(group_code);
ALTER TABLE group_order_items ENABLE ROW LEVEL SECURITY;

-- Create a new shareable group order
CREATE OR REPLACE FUNCTION tg_create_group_order(
  p_secret TEXT,
  p_code TEXT,
  p_host_user_id UUID,
  p_restaurant_id TEXT,
  p_title TEXT DEFAULT 'Group Order',
  p_enforce_host_guardrails BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_group group_orders%ROWTYPE;
BEGIN
  PERFORM tg_assert_secret(p_secret);
  INSERT INTO group_orders (code, host_user_id, restaurant_id, title, enforce_host_guardrails, status)
  VALUES (UPPER(p_code), p_host_user_id, UPPER(p_restaurant_id), COALESCE(NULLIF(TRIM(p_title), ''), 'Group Order'), COALESCE(p_enforce_host_guardrails, TRUE), 'OPEN')
  RETURNING * INTO v_group;

  RETURN jsonb_build_object(
    'code', v_group.code,
    'host_user_id', v_group.host_user_id,
    'restaurant_id', v_group.restaurant_id,
    'title', v_group.title,
    'enforce_host_guardrails', v_group.enforce_host_guardrails,
    'status', v_group.status,
    'created_at', v_group.created_at,
    'expires_at', v_group.expires_at
  );
END;
$$;

-- Fetch full group order view (safe host subset — never exposes email or password_hash)
CREATE OR REPLACE FUNCTION tg_get_group_order(
  p_secret TEXT,
  p_code TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_group group_orders%ROWTYPE;
  v_host JSONB;
  v_restaurant JSONB;
  v_items JSONB;
BEGIN
  PERFORM tg_assert_secret(p_secret);
  SELECT * INTO v_group FROM group_orders WHERE code = UPPER(TRIM(p_code));
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
    'id', u.id,
    'name', u.name,
    'city', u.city,
    'diet', u.diet,
    'allergens', u.allergens,
    'lat', u.lat,
    'lng', u.lng
  ) INTO v_host
  FROM users u
  WHERE u.id = v_group.host_user_id;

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
  WHERE r.id = v_group.restaurant_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', gi.id,
        'participant_name', gi.participant_name,
        'dish_id', d.id,
        'name', d.name,
        'veg_type', d.veg_type,
        'jain_friendly', d.jain_friendly,
        'spice_level', d.spice_level,
        'allergens', d.allergens,
        'unit_price', d.price,
        'prep_minutes', d.prep_minutes,
        'quantity', gi.quantity,
        'line_total', d.price * gi.quantity,
        'added_at', gi.added_at
      ) ORDER BY gi.added_at ASC
    ),
    '[]'::jsonb
  ) INTO v_items
  FROM group_order_items gi
  JOIN dishes d ON d.id = gi.dish_id
  WHERE gi.group_code = v_group.code;

  RETURN jsonb_build_object(
    'code', v_group.code,
    'title', v_group.title,
    'enforce_host_guardrails', v_group.enforce_host_guardrails,
    'status', v_group.status,
    'created_at', v_group.created_at,
    'expires_at', v_group.expires_at,
    'host', v_host,
    'restaurant', v_restaurant,
    'items', v_items
  );
END;
$$;

-- List group orders hosted by a user
CREATE OR REPLACE FUNCTION tg_list_user_group_orders(
  p_secret TEXT,
  p_host_user_id UUID,
  p_limit INT DEFAULT 10
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rows JSONB;
BEGIN
  PERFORM tg_assert_secret(p_secret);
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'code', g.code,
        'title', g.title,
        'restaurant_id', g.restaurant_id,
        'restaurant_name', r.name,
        'enforce_host_guardrails', g.enforce_host_guardrails,
        'status', g.status,
        'item_count', COALESCE((SELECT SUM(gi.quantity) FROM group_order_items gi WHERE gi.group_code = g.code), 0),
        'subtotal', COALESCE((SELECT SUM(gi.quantity * d.price) FROM group_order_items gi JOIN dishes d ON d.id = gi.dish_id WHERE gi.group_code = g.code), 0),
        'created_at', g.created_at,
        'expires_at', g.expires_at
      ) ORDER BY g.created_at DESC
    ),
    '[]'::jsonb
  ) INTO v_rows
  FROM (
    SELECT * FROM group_orders
    WHERE host_user_id = p_host_user_id
    ORDER BY created_at DESC
    LIMIT p_limit
  ) g
  JOIN restaurants r ON r.id = g.restaurant_id;

  RETURN v_rows;
END;
$$;

-- Add an item from a friend to an open group order
CREATE OR REPLACE FUNCTION tg_add_group_item(
  p_secret TEXT,
  p_code TEXT,
  p_participant_name TEXT,
  p_dish_id TEXT,
  p_quantity INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item group_order_items%ROWTYPE;
BEGIN
  PERFORM tg_assert_secret(p_secret);
  IF p_quantity <= 0 OR p_quantity > 25 THEN
    RAISE EXCEPTION 'Quantity must be between 1 and 25.';
  END IF;

  INSERT INTO group_order_items (group_code, participant_name, dish_id, quantity)
  VALUES (UPPER(TRIM(p_code)), TRIM(p_participant_name), UPPER(TRIM(p_dish_id)), p_quantity)
  RETURNING * INTO v_item;

  RETURN tg_get_group_order(p_secret, p_code);
END;
$$;

-- Remove an item from an open group order
CREATE OR REPLACE FUNCTION tg_remove_group_item(
  p_secret TEXT,
  p_code TEXT,
  p_item_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM tg_assert_secret(p_secret);
  DELETE FROM group_order_items
  WHERE id = p_item_id AND group_code = UPPER(TRIM(p_code));

  RETURN tg_get_group_order(p_secret, p_code);
END;
$$;

-- Atomically merge a group order's items into the host's personal cart
CREATE OR REPLACE FUNCTION tg_merge_group_to_host_cart(
  p_secret TEXT,
  p_code TEXT,
  p_host_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_group group_orders%ROWTYPE;
  v_item_count INT;
BEGIN
  PERFORM tg_assert_secret(p_secret);

  SELECT * INTO v_group
  FROM group_orders
  WHERE code = UPPER(TRIM(p_code)) AND host_user_id = p_host_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'GROUP_NOT_FOUND: Group order not found for this host.' USING ERRCODE = 'P0001';
  END IF;

  IF v_group.status <> 'OPEN' THEN
    RAISE EXCEPTION 'GROUP_NOT_OPEN: Group order is already %.', v_group.status USING ERRCODE = 'P0002';
  END IF;

  IF v_group.expires_at <= NOW() THEN
    RAISE EXCEPTION 'GROUP_EXPIRED: Group order has expired.' USING ERRCODE = 'P0003';
  END IF;

  SELECT COUNT(*) INTO v_item_count FROM group_order_items WHERE group_code = v_group.code;
  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'GROUP_EMPTY: Add at least one item before merging to cart.' USING ERRCODE = 'P0004';
  END IF;

  -- Replace host's active cart atomically with aggregated group items
  DELETE FROM cart_items WHERE user_id = p_host_user_id;
  DELETE FROM carts WHERE user_id = p_host_user_id;

  INSERT INTO carts (user_id, restaurant_id, updated_at)
  VALUES (p_host_user_id, v_group.restaurant_id, NOW());

  INSERT INTO cart_items (user_id, dish_id, quantity)
  SELECT p_host_user_id, dish_id, SUM(quantity)::int
  FROM group_order_items
  WHERE group_code = v_group.code
  GROUP BY dish_id;

  UPDATE group_orders SET status = 'MERGED' WHERE code = v_group.code;

  RETURN tg_get_cart(p_secret, p_host_user_id);
END;
$$;
