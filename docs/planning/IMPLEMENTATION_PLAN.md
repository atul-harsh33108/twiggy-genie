# Implementation Plan — Twiggy Genie

## Phase 1 — Live MVP (Submission Ready) ✅ In Progress
- [x] Analyze brief, rules, scoring rubric, and `twiggy_genie_v1/` dataset edge cases
- [x] Provision fresh Supabase Postgres project (`twiggy-genie`, `ap-south-1`)
- [x] Apply schema migration (`001_twiggy_genie_schema`) and secret-gated RPCs (`002_twiggy_genie_rpcs`)
- [x] Seed 120 restaurants (`R001`–`R120`), 3,000 dishes (`D0001`–`D3000`), and 2 demo users
- [x] Build core libraries (`types`, `geo`, `guardrails`, `db`, `auth`, `commerce`, `mcp-server`, `agent`)
- [x] Build `/api/eval/token`, `/mcp`, REST routes, SSE chat, and SSE order tracker
- [x] Build Genie Web UI with live cart, tool trace, voice input, and MCP connect modal
- [x] Create docs (`README.md`, `ARCHITECTURE.md`, `AGENTS.md`, `docs/*`) and test/eval scripts
- [ ] Pass `npm run build` and local `scripts/test-mcp.mjs`
- [ ] Create public GitHub repo (`atul-harsh33108/twiggy-genie`) & push
- [ ] Deploy live to Vercel, configure env vars, and verify `scripts/test-mcp.mjs` against live URL

## Phase 2 — M6 Evals & Hardening ✅ Completed
- [x] Add `GEMINI_API_KEY` (and `OPENROUTER_API_KEY`) to `.env.local` and Vercel
- [x] Switch primary model from `gemini-helium` (free-tier timeouts under 8-tool schemas) to `gemini-3.5-flash-lite` (~1.4s) with `gemini-3.1-flash-lite` (~1.0s) fallback
- [x] Run `npm run eval` (25 intents) — Baseline Run 1: **22/25 (88.0%)**, 0 safety violations
- [x] Fix Intent #01 (`OVER_BUDGET: 302 > 300`, ₹272 dish + ₹30 delivery fee) with Rule #9 in `src/lib/agent.ts` + 4.5s RPM pacing in `scripts/eval.ts`
- [x] Commit honest M6 eval metrics into `README.md` & `ARCHITECTURE.md` and redeploy

## Phase 3 — Bonus Features ✅ Completed
- [x] Weather-aware suggestions (Open-Meteo live lookup with 10-min cache, graceful fallback, header pill, & Genie prompt context)
- [x] Spoken TTS replies toggle (`autoSpeak`) + per-message Listen/Stop alongside Web Speech mic input (`en-IN`)
- [x] Shareable group order link (`/group/[code]`) with live basket sync, code-level host guardrail enforcement, and atomic host cart import
- [ ] Keep-alive cron for Supabase free tier & optional unit tests (`guardrails.ts` / `geo.ts`)
