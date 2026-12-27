# AGENTS.md — Twiggy Genie Engineering Contract

Always preserve these non-negotiable invariants when modifying this repository:

## 1. Exact Required Contracts (DO NOT rename or alter paths)
- `POST /api/eval/token` accepts `{ diet, allergens, city, budget }` and returns `{ token }`.
- `/mcp` serves remote **Streamable HTTP** MCP with `Authorization: Bearer <token>` auth.
- Exact 8 MCP tool names:
  `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
- Never call `await request.json()` before `WebStandardStreamableHTTPServerTransport.handleRequest(request)` inside `src/app/mcp/route.ts`.

## 2. Security & Guardrail Invariants
- Every diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergen, closed-restaurant (`is_open`), `> ₹2,000` confirmation, and `confirmation_id` check MUST remain enforced in **code + Postgres**, never prompt-only.
- Always key cart items by `dish_id` (restaurants contain duplicate dish names).
- Keep `dishes.spice_level` CHECK constraint as `0..5` (dataset contains 430 rows with `spice_level = 0`).
- Never commit `.env*`, API keys, or private portal capture files.

## 3. Verification Commands
- Typecheck: `npm run typecheck`
- Build: `npm run build`
- MCP Contract Suite: `npm run test:mcp -- <base-url>`
- M6 Eval Suite (25 intents): `npm run eval`
