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
| Agent Quality (M4) | 20 | ⏳ Needs LLM Key | `src/lib/agent.ts` wired via `InMemoryTransport` MCP client |
| Guardrails (M5) | 15 | ✅ Built | Code-level diet/allergen/closed/₹2,000/injection defenses |
| Evals (M6) | 10 | ⏳ Needs LLM Key | `scripts/eval.ts` ready for 25–40 intents |
| Engineering & Docs | 10 | ✅ Built | `README.md`, `ARCHITECTURE.md`, `AGENTS.md`, `docs/*`, `.env.example` |
| Bonus (+30 cap 100) | +30 | 🟡 Partial | Hinglish prompts + IST meal context + Voice input (STT) included |

## Pre-Submission Form Checklist

- [ ] Public GitHub repo created after 21 Dec, 12 AM IST
- [ ] Zero secrets in repo or git history (`.env*` and private context captures gitignored)
- [ ] Live Vercel link works in incognito window
- [ ] `README.md` has setup, `.env.example`, test logins, `/api/eval/token` guide, feature status, AI usage log
- [ ] `ARCHITECTURE.md` has system diagram, data model, and trade-offs
- [ ] Exact required paths & tool names verified against live Vercel URL (`scripts/test-mcp.mjs`)
