# Twiggy Genie — Order Food from Any AI Assistant, Over MCP

> **India AI Open — Round 2 (AI Engineer · Build)**
> Remote Streamable HTTP MCP Server · Twiggy Commerce API · Genie AI Ordering Agent

**Twiggy Genie** exposes a full food-delivery commerce backend (120 restaurants, 3,000 dishes across 6 Indian cities) as a **stateless, per-user authenticated remote MCP server** at `/mcp`, paired with **Genie** — a streaming web agent that uses the exact same MCP tools with strict **code-level safety guardrails**.

---

## Features & Status

| Requirement | Status | Details |
| :--- | :---: | :--- |
| **M1 — Auth & Profile** | ✅ Done | Signup, login, logout, 1-click demo logins, city/address, diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, budget, strict per-user isolation |
| **M2 — Commerce API** | ✅ Done | Filters (city, cuisine, veg/Jain, price, rating, spice, ETA = `prep_minutes` + Haversine travel), closed-restaurant blocking, lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) |
| **M3 — Remote MCP Server (`/mcp`)** | ✅ Done | Stateless Streamable HTTP, Bearer auth, exact 8 tools, expiring single-use `confirmation_id` lock, tested via `@modelcontextprotocol/sdk` client |
| **M4 — Genie Agent** | ✅ Done | Uses exact MCP server via `InMemoryTransport`, multi-turn edits, clarifying question when ambiguous, mandatory cart preview & confirmation |
| **M5 — Code-Level Guardrails** | ✅ Done | Hard backend blocks for allergens, diet, closed restaurants, `> ₹2,000` double confirmation, suspicious address overrides, and prompt-injection sanitization |
| **M6 — Evals (25+ intents)** | ⏳ Script Ready | Reproducible harness at `scripts/eval.ts` — awaiting LLM API key injection to publish live benchmark numbers |
| **G1 — Streaming Tool Trace** | ✅ Done | Real-time SSE streaming replies with expandable tool-call trace pills |
| **G2 — Preference Memory** | ✅ Done | Injects recent order history into Genie context |
| **G3 — Live Order Tracking (SSE)** | ✅ Done | Embedded live tracker card pushed via `/api/orders/[id]/stream` |
| **Bonus — Hinglish & Voice Input** | ✅ Done | Natural Hinglish prompts + Web Speech API voice input in Genie composer + IST meal-time context |

---

## Automated Evaluation Contract (Exact Paths & Names)

### 1. Get a Fresh Test Token (`POST /api/eval/token`)

```bash
curl -X POST https://<YOUR-LIVE-APP>.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

Response:
```json
{
  "token": "tg_..."
}
```

Use the returned token as `Authorization: Bearer <token>` on `/mcp`.

### 2. Connect Any MCP Client (`/mcp`)

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://<YOUR-LIVE-APP>.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer <TOKEN>"
      }
    }
  }
}
```

Exact 8 exposed tools:
1. `search_restaurants`
2. `get_menu`
3. `add_to_cart`
4. `view_cart`
5. `preview_order`
6. `place_order` (requires valid, unexpired, unused `confirmation_id` from `preview_order`)
7. `track_order`
8. `cancel_order`

---

## Test Logins (Incognito Ready)

| Profile | Email | Password |
| :--- | :--- | :--- |
| Vegetarian (Bengaluru, no peanut) | `demo.veg@twiggy.app` | `TwiggyDemo123!` |
| Jain (Mumbai, no gluten) | `demo.jain@twiggy.app` | `TwiggyDemo123!` |

*(One-click demo buttons are also available on the login screen.)*

---

## Local Setup

1. Clone and install:
   ```bash
   git clone https://github.com/atul-harsh33108/twiggy-genie.git
   cd twiggy-genie
   npm install
   ```
2. Copy `.env.example` to `.env.local` and fill in Supabase + LLM credentials:
   ```bash
   cp .env.example .env.local
   ```
3. Apply `supabase/migrations/001_twiggy_genie_schema.sql` to your Supabase Postgres database and seed from `twiggy_genie_v1/`.
4. Run locally:
   ```bash
   npm run dev
   ```
5. Verify the remote MCP contract & all guardrail traps:
   ```bash
   npm run test:mcp -- http://localhost:3000
   ```
6. Run the M6 end-to-end eval suite (requires `GEMINI_API_KEY`, `GROQ_API_KEY`, or `OPENROUTER_API_KEY`):
   ```bash
   npm run eval
   ```

---

## M6 Eval Results

*Run `npm run eval` (25 intents) or `npm run eval -- --all` (40 intents) after setting an LLM API key. Results are written to `eval-results.json` and will be recorded here once executed.*

---

## Documentation Index

- [ARCHITECTURE.md](./ARCHITECTURE.md) — System diagram, data model, guardrails, trade-offs, and AI walkthrough guide
- [AGENTS.md](./AGENTS.md) — Non-negotiable contract rules and repo conventions
- [docs/dev/DEV_GUIDE.md](./docs/dev/DEV_GUIDE.md) — Development workflow & MCP testing guide
- [docs/planning/IMPLEMENTATION_PLAN.md](./docs/planning/IMPLEMENTATION_PLAN.md) — Phased implementation roadmap
- [docs/delivery/DELIVERY_TRACKER.md](./docs/delivery/DELIVERY_TRACKER.md) — Rubric & submission checklist

---

## AI Usage Log

Built solo for India AI Open Round 2 using AI coding assistance (**Antigravity / Gemini**) to accelerate boilerplate scaffolding, SQL migration drafting, and MCP contract verification scripts. All architecture decisions, code-level guardrail boundaries, dataset edge-case fixes (`spice_level: 0`, duplicate dish names keyed by `dish_id`, prompt-injection sanitization), and deployment configuration were reviewed and verified end-to-end.
