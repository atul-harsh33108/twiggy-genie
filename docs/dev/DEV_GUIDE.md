# Developer Guide

## Quick Start

1. `npm install`
2. Copy `.env.example` → `.env.local` and populate:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `DB_RPC_SECRET`
   - `GEMINI_API_KEY` (and optional `GROQ_API_KEY` / `OPENROUTER_API_KEY`)
3. Start dev server: `npm run dev`
4. Run contract test suite: `npm run test:mcp -- http://localhost:3000`

## Project Layout

- `src/lib/types.ts` — Shared types & `CommerceError`
- `src/lib/geo.ts` — City centroids, Haversine distance, ETA formula, IST meal context
- `src/lib/guardrails.ts` — Code-level diet/allergen checks, prompt-injection sanitizer, order simulator
- `src/lib/db.ts` — Supabase client + secret-gated RPC wrapper
- `src/lib/auth.ts` — scrypt password hashing, SHA-256 bearer tokens, cookie/header auth
- `src/lib/commerce.ts` — Business logic backing all 8 MCP tools and REST endpoints
- `src/lib/mcp-server.ts` — `createTwiggyMcpServer(user)` with exact 8 tools
- `src/lib/agent.ts` — Genie agent using MCP `InMemoryTransport` + Gemini Interactions API (with Groq/OpenRouter fallbacks)
- `src/app/mcp/route.ts` — Stateless Streamable HTTP MCP route handler
- `src/app/api/eval/token/route.ts` — Automated evaluation token endpoint
- `scripts/test-mcp.mjs` — Real MCP client contract & guardrail test suite
- `scripts/eval.ts` — Reproducible M6 25–40 intent eval harness
- `supabase/migrations/` — Postgres DDL and RPC migrations
- `twiggy_genie_v1/` — Verbatim competition dataset (120 restaurants, 3,000 dishes, 40 intents)

## Testing with MCP Inspector

```bash
npx @modelcontextprotocol/inspector
```
Choose **Streamable HTTP**, point to `http://localhost:3000/mcp` (or your Vercel URL), and add header `Authorization: Bearer <token>` obtained from `POST /api/eval/token`.
