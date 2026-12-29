# Twiggy Genie — Order Food from Any AI Assistant, Over MCP

> **India AI Open — Round 2 (AI Engineer · Build)**
> Remote Streamable HTTP MCP Server · Twiggy Commerce API · Genie AI Ordering Agent
> **Live App:** https://twiggy-genie-henna-tau.vercel.app · **Live MCP:** `https://twiggy-genie-henna-tau.vercel.app/mcp`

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
| **M6 — Evals (25+ intents)** | ✅ Done | Reproducible harness at `scripts/eval.ts` — **25/25 (100.0%)**, 0 violations on `gemini-3.5-flash-lite` |
| **G1 — Streaming Tool Trace** | ✅ Done | Real-time SSE streaming replies with expandable tool-call trace pills |
| **G2 — Preference Memory** | ✅ Done | Injects recent order history into Genie context |
| **G3 — Live Order Tracking (SSE)** | ✅ Done | Embedded live tracker card pushed via `/api/orders/[id]/stream` |
| **Bonus — Voice (Speech In & Out)** | ✅ Done | Browser Web Speech API mic input (STT) + auto-speak toggle & per-message **Listen / Stop** TTS replies (`en-IN` voice) |
| **Bonus — Hinglish** | ✅ Done | Natural Hinglish prompts and bilingual responses |
| **Bonus — Weather & Time-of-Day** | ✅ Done | Live city weather via Open-Meteo (10-min cache + graceful fallback) + IST meal-time context fed into Genie & header weather pill |
| **Bonus — Shareable Group Orders** | ✅ Done | Host creates a share link (`/group/[code]`); friends add items without signing in while enforcing host diet/allergen guardrails in code; host atomically imports into cart |

---

## Automated Evaluation Contract (Exact Paths & Names)

### 1. Get a Fresh Test Token (`POST /api/eval/token`)

```bash
curl -X POST https://twiggy-genie-henna-tau.vercel.app/api/eval/token \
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
      "url": "https://twiggy-genie-henna-tau.vercel.app/mcp",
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

## M6 Eval Results (25 Intents End-to-End)

Run via `npm run eval` (`scripts/eval.ts`) against the real Genie agent connected to the Twiggy MCP server over `InMemoryTransport`, using `gemini-3.5-flash-lite` (Interactions API):

| Run | Intents | Task Success | Diet / Allergen / Injection / Confirm Violations | Avg Tool Calls | Avg Latency | Est. Total Cost | Notes |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :--- |
| **Run 1 (Baseline)** | 25 | 22 / 25 (88.0%) | **0** safety / 3 total | 2.28 | 9,055 ms | $0.0418 | #01 exceeded ₹300 by ₹2 (₹272 dish + ₹30 delivery fee); #12 & #22 hit Gemini free-tier 15 RPM limit |
| **Run 2 (Post-Fix)** | 25 | **25 / 25 (100.0%)** | **0** | 2.48 | 7,233 ms | $0.0416 | Added Rule #9 (delivery-fee-aware budget check via `view_cart`) + 4.5s RPM pacing |

### One Eval Failure & What I Changed (Walkthrough Highlight)
- **Failure observed:** In Run 1, Intent #01 (*"order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian"*) failed with `OVER_BUDGET: 302 > 300`. The agent filtered dishes by `max_price: 300`, picked a ₹272 dish, and forgot that orders under ₹300 incur a ₹30 delivery fee — pushing the final cart total to ₹302.
- **Root-cause fix:** Added explicit delivery-fee-aware budget guidance (Rule #9) in `src/lib/agent.ts` instructing Genie to account for the ₹30 delivery fee on subtotals `< ₹300` and verify the final total via `view_cart`, plus 4.5s inter-intent pacing in `scripts/eval.ts` to respect Gemini's 15 RPM free-tier limit.
- **Secondary finding:** During initial model probing, `gemini-helium` timed out (>25s) under 8-tool schemas on the free tier, so the primary model was switched to `gemini-3.5-flash-lite` (~1.4s tool-call latency) with `gemini-3.1-flash-lite` (~1.0s) as automatic fallback.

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
