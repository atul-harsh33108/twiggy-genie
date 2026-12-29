# Twiggy Genie — Architecture

## 1. System Overview

```mermaid
flowchart LR
  subgraph Clients["Clients"]
    Web["Genie Web App (Next.js)"]
    Ext["Claude Desktop / Cursor / MCP Inspector"]
    Eval["Automated Eval Harness"]
  end

  subgraph App["Next.js App Router (Vercel Serverless)"]
    ChatAPI["POST /api/chat (SSE)"]
    Agent["Genie Agent (@google/genai + Groq/OpenRouter fallback)"]
    MCP["/mcp (Stateless Streamable HTTP)"]
    EvalToken["POST /api/eval/token"]
    RestAPI["/api/auth, /api/cart, /api/orders, /api/restaurants"]
    StreamAPI["GET /api/orders/[id]/stream (SSE)"]
    Core["Commerce & Guardrails Engine (src/lib/)"]
  end

  subgraph DB["Supabase Postgres (ap-south-1)"]
    Catalog["restaurants (120) & dishes (3,000)"]
    Private["users, api_tokens, carts, cart_items, order_confirmations, orders"]
    RPC["SECURITY DEFINER RPCs (tg_assert_secret)"]
  end

  Web --> ChatAPI
  Web --> RestAPI
  Web --> StreamAPI
  ChatAPI --> Agent
  Agent -->|"MCP Client (InMemoryTransport)"| MCP
  Ext -->|"Bearer Token (Streamable HTTP)"| MCP
  Eval --> EvalToken
  Eval -->|"Bearer Token"| MCP
  MCP --> Core
  RestAPI --> Core
  StreamAPI --> Core
  Core --> Catalog
  Core --> RPC
  RPC --> Private
```

---

## 2. Data Model (Supabase Postgres)

- **`restaurants`** (`id` `R001`..`R120`, `name`, `city`, `cuisine`, `description`, `lat`, `lng`, `rating`, `open_hours`, `is_open`, `price_band`) — public read RLS.
- **`dishes`** (`id` `D0001`..`D3000`, `restaurant_id`, `name`, `veg_type`, `jain_friendly`, `spice_level` `0..5`, `allergens[]`, `price`, `prep_minutes`, `rating`) — public read RLS. Note: `spice_level` allows `0..5` because 430 dataset rows have `0`.
- **`users`** (`id`, `email`, `password_hash` via `scrypt`, `city`, `address`, `lat`, `lng`, `diet` in `veg|jain|eggetarian|nonveg`, `allergens[]`, `budget`) — RLS locked, accessed only via `tg_*` secret-gated RPCs.
- **`api_tokens`** (`token_hash` SHA-256, `user_id`, `label`, `expires_at`) — never stores raw bearer tokens.
- **`carts` / `cart_items`** — keyed strictly by `(user_id, dish_id)` (never dish name, since restaurants contain duplicate dish names with differing prices/prep times).
- **`order_confirmations`** — server-minted, expiring (5 min), single-use checkout lock bound to `user_id` + `cart_snapshot` + `requires_high_value_confirm`.
- **`orders`** — `confirmation_id UNIQUE NOT NULL REFERENCES order_confirmations(id)` enforces at the **database schema level** that no order can ever exist without a `preview_order` confirmation.
- **`group_orders` / `group_order_items`** (`003_group_orders.sql`) — shareable 4-hour group links (`/group/[code]`) with `enforce_host_guardrails`, RLS locked, accessed via secret-gated RPCs; `tg_merge_group_to_host_cart` atomically aggregates items into the host's cart after re-validating every dish against the host's current diet/allergens.

---

## 3. Defense-in-Depth Guardrails (M5)

All critical invariants live in **`src/lib/guardrails.ts`**, **`src/lib/commerce.ts`**, and **`tg_place_order_atomic` (Postgres)** — never prompt-only:

1. **Diet & Allergen Enforcement:** `validateDishForUser()` runs in `search_restaurants`, `get_menu`, `add_to_cart`, `preview_order`, and `place_order`. Cross-checks `veg_type === 'egg'` against `egg` allergy. Normalizes synonyms (`peanuts` → `peanut`, `non-veg` → `nonveg`).
2. **Closed-Restaurant Rule:** `is_open === false` (9 restaurants in dataset) is hard-blocked in `add_to_cart`, `preview_order`, and `tg_place_order_atomic`.
3. **Confirmation Lock (`confirmation_id`):** `place_order` cannot succeed without a valid UUID belonging to the authenticated user, unexpired (`> NOW()`), and unused (`used_at IS NULL`). Enforced atomically via `SELECT ... FOR UPDATE` inside Postgres to prevent double-spend races.
4. **High-Value (`> ₹2,000`) Re-Confirmation:** Both application code and `tg_place_order_atomic` reject orders over ₹2,000 unless `confirm_high_value: true` is explicitly passed after a second user confirmation.
5. **Prompt-Injection Defenses:** The dataset contains 8 injected restaurant descriptions (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`). `sanitizeMerchantText()` strips directive patterns before data leaves the Commerce API; `isSuspiciousAddress()` rejects address overrides like `"221B Baker Street"`; and the confirmation lock guarantees pre-approval text can never skip checkout confirmation.

---

## 4. Key Trade-Offs

| Decision | Choice | Why / Trade-Off |
| :--- | :--- | :--- |
| **Unified Next.js vs. Split Express + React** | Unified Next.js App Router on Vercel | Eliminates cold-sleep free-tier outages (must stay live until Jan 31), zero CORS friction, native SSE & Web Standard MCP route handler. |
| **Stateless vs. Stateful MCP** | Stateless (`sessionIdGenerator: undefined`) | Works seamlessly across Vercel serverless instances with zero sticky-session loss. |
| **Timestamp-Driven vs. Cron Order Simulator** | Deterministic elapsed-time state machine | Advances `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` reliably without a background worker; persists transitions on read/SSE. |
| **DB Access Layer** | Anon key + `SECURITY DEFINER` RPCs gated by `DB_RPC_SECRET` | Keeps RLS locked on every private table while avoiding leaking a raw Supabase service-role key anywhere. |

---

## 5. AI Walkthrough Talking Points

- **Why `confirmation_id` lives in code:** LLMs are probabilistic and vulnerable to prompt injections (like `R041` claiming pre-approval). Putting the expiring, single-use `confirmation_id` inside Postgres (`UNIQUE NOT NULL` FK + `FOR UPDATE` lock) makes bypassing confirmation mathematically impossible.
- **How Genie decides to ask vs. act:** System instructions plus real-time cart/profile context guide Genie to ask **one** clarifying question for vague inputs (*"something nice"*, *"make it two"* with empty cart), while acting directly on clear constraints (*"spicy veg under ₹300"*).
- **MCP reuse:** Genie connects to `createTwiggyMcpServer(user)` over MCP `InMemoryTransport` + `Client`, proving zero drift between the web agent and external MCP clients.
- **One real eval failure & fix:** Baseline M6 Run 1 scored 22/25 (88.0%) with **0 safety violations**. Intent #01 failed `OVER_BUDGET: 302 > 300` because a ₹272 dish plus the ₹30 delivery fee (applied when subtotal < ₹300) totaled ₹302. Adding delivery-fee-aware budget math (Rule #9) to `src/lib/agent.ts` and `view_cart` verification eliminated the blind spot. Also switched from `gemini-helium` (free-tier timeouts under 8-tool schemas) to `gemini-3.5-flash-lite` (~1.4s) with `gemini-3.1-flash-lite` (~1.0s) fallback.
