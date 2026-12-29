# Delivery Tracker — India AI Open Round 2

**Deadline:** Sun 27 Dec 2026, 11:59 PM IST  
**Track:** AI Engineer · Build  
**Uptime Requirement:** Live link must work in incognito until **31 Jan 2027**

## Rubric Scorecard Tracker (100 Core + up to 30 Bonus, capped at 100)

| Rubric Area | Max Pts | Status | Verification Evidence |
| :--- | :-: | :---: | :--- |
| Auth & Data Model (M1) | 10 | ✅ Built | Supabase RLS + `scrypt` + SHA-256 tokens + per-user isolation |
| Commerce API (M2) | 15 | ✅ Built | ETA formula, filters, closed-restaurant rule, lifecycle simulator |
| MCP Server (M3) | 20 | ✅ Built | `/mcp` Streamable HTTP, exact 8 tools, `confirmation_id` lock |
| Agent Quality (M4) | 20 | ✅ Verified | `src/lib/agent.ts` via `InMemoryTransport` MCP + `gemini-3.5-flash-lite` (live SSE verified) |
| Guardrails (M5) | 15 | ✅ Verified | **18/18** live MCP contract tests + **0** safety violations across M6 eval |
| Evals (M6) | 10 | ✅ Verified | Run 1: 22/25 (88.0%) → Run 2: **25/25 (100.0%)**, 0 violations, 7.2s avg, $0.0416 |
| Engineering & Docs | 10 | ✅ Verified | `README.md`, `ARCHITECTURE.md`, `AGENTS.md`, `docs/*`, `.env.example` |
| Bonus (+30 cap 100) | +30 | ✅ Verified | Hinglish + Voice In/Out (STT + TTS) + Live Open-Meteo Weather + Shareable Group Orders (`/group/[code]`) |

## Pre-Submission Form Checklist

- [x] Public GitHub repo created after 21 Dec, 12 AM IST (`https://github.com/atul-harsh33108/twiggy-genie`)
- [x] Zero secrets in repo or git history (`.env*` and private context captures gitignored)
- [x] Live Vercel link works in incognito window (`https://twiggy-genie-henna-tau.vercel.app`)
- [x] `README.md` has setup, `.env.example`, test logins, `/api/eval/token` guide, feature status, M6 eval table, AI usage log
- [x] `ARCHITECTURE.md` has system diagram, data model, and trade-offs
- [x] Exact required paths & tool names verified against live Vercel URL (`18 passed, 0 failed`)
