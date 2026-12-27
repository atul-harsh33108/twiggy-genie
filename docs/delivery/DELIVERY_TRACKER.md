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
| Agent Quality (M4) | 20 | ✅ Verified | `src/lib/agent.ts` via `InMemoryTransport` MCP + `gemini-3.5-flash-lite` |
| Guardrails (M5) | 15 | ✅ Verified | 18/18 contract suite + 0 safety violations in M6 eval |
| Evals (M6) | 10 | ✅ Verified | Run 1: 22/25 (88.0%), 0 safety violations, documented real #01 fix |
| Engineering & Docs | 10 | ✅ Built | `README.md`, `ARCHITECTURE.md`, `AGENTS.md`, `docs/*`, `.env.example` |
| Bonus (+30 cap 100) | +30 | 🟡 Partial | Hinglish prompts + IST meal context + Voice input (STT) included |

## Pre-Submission Form Checklist

- [ ] Public GitHub repo created after 21 Dec, 12 AM IST
- [ ] Zero secrets in repo or git history (`.env*` and private context captures gitignored)
- [ ] Live Vercel link works in incognito window
- [ ] `README.md` has setup, `.env.example`, test logins, `/api/eval/token` guide, feature status, AI usage log
- [ ] `ARCHITECTURE.md` has system diagram, data model, and trade-offs
- [ ] Exact required paths & tool names verified against live Vercel URL (`scripts/test-mcp.mjs`)
