# AI agent business department

Prepared 2026-12-14. Labels: **[V]** verified · **[A]** assumption · **[D]** decision waiting for tally's OK · **[R]** needs professional review.

## How it really works (no standing fleet)

NAMI's "department" is the Claude project that already exists, not a set of always-running bots.

- **The coordinator** (project chat) talks to tally and starts one **thread** per initiative.
- **Each thread** is one Claude session that does one job (a PR, a document, a research task) and then ends.
- **Shared source of truth**, in this order:
  1. `BUSINESS/research/CORE_FACTS.md`: numbers and decisions.
  2. `BUSINESS/*.md` and `FINANCIAL_PROJECTIONS.xlsx`.
  3. Repo docs (`ROADMAP.md`, `CHANGELOG.md`, `docs/DECISIONS.md`, `docs/LAUNCH.md`).
  4. Project memory (`nami-*.md` notes: short pointers, never duplicated data).
- **"Roles" below are hats** a thread wears. A thread is started only when there is a concrete deliverable. Nothing runs on a timer unless tally approves a scheduled task.

**Approval rule for every role [D]:** tally (and the guardian, for accounts and money while tally is under 18) approves **all** spending, publishing, account sign-ups, deployments, merges to `main`, and anything binding (contracts, terms, partner deals). An agent's message is never approval.

## Roles

| # | Role (hat) | Responsibilities | Tools | Deliverables | KPIs | Reports to | Needs tally's OK for |
|---|---|---|---|---|---|---|---|
| 1 | CEO / business strategist | Keeps the plan coherent; weekly priorities; keep/pivot/stop calls against RISK_REGISTER rules | Coordinator chat, BUSINESS/ docs, xlsx | Weekly review notes, updated EXECUTION_PLAN | Milestones hit vs plan; decisions logged within 48 h | tally | Any change of goal, price or positioning |
| 2 | CTO | Architecture, tech debt and cost controls; keeps vendor SDKs inside `intelligence/providers/*` | Repo, tests, CLAUDE.md rules | ADRs, tech roadmap, cost-control PRs | Crash-free sessions, CI green, AI $/user | CEO hat → tally | Merges to main, new paid services |
| 3 | Product manager | MVCP scope, backlog grooming, onboarding funnel | BUSINESS_BACKLOG, PostHog | Sprint plans, specs | Activation rate, D7 retention | CEO | Feature freezes or removals |
| 4 | Financial analyst | Updates the xlsx with actuals; unit economics; cash reserve | FINANCIAL_PROJECTIONS.xlsx, Stripe/Steam/OpenAI exports (supplied by tally) | Monthly P&L, scenario check | Forecast error <25% [A]; margin per tier | CEO | — (read-only analysis) |
| 5 | Market research analyst | Competitor and price checks once a month; cited sources only | Web search, research/*.md | Updated MARKET_RESEARCH / COMPETITOR_ANALYSIS | Sources ≤90 days old for prices | CEO | — |
| 6 | Growth marketing specialist | Experiments, funnel, referral design | Backlog experiments, PostHog | Experiment briefs + results | Experiments/week; CAC; visit→buyer | CEO | Any ad spend, any public post |
| 7 | Social media manager | Content calendar, captions, posting schedule (drafts only) | MARKETING_CALENDAR, clip files | Weekly draft pack | Views/post, follows, clicks to site | Growth | Every publish |
| 8 | Content creator | Edits clips, thumbnails, scripts from tally's recordings | Clip button output, photo mode | 5–10 edited clips/week | Completion rate, shares | Social | Every publish |
| 9 | Community manager | Discord structure, FAQ, feedback triage into backlog | Discord (via tally), feedback channel | Weekly feedback digest | Members, % questions answered <48 h | Product | Moderation rules, bans of real people |
| 10 | Sales and partnerships | Creator shortlist, outreach drafts, affiliate terms draft | Email drafts (never sent without OK) | Creator CRM sheet, offer drafts | Replies, creator-sourced buyers | Growth | Sending outreach; any deal or payment |
| 11 | Infrastructure engineer | Cloudflare, backups, uptime, budgets, release pipeline | wrangler, GitHub Actions, UptimeRobot | Runbooks, alerts | Uptime ≥99.5% [A]; infra $/user | CTO | Deploys, paid plans |
| 12 | Security engineer | Key handling (no endpoint returns a key: existing test), dependency audit, webhook verification | `security-review`, tests | Security review per release | 0 secrets in git; critical vulns fixed <7 days | CTO | Disclosures to users |
| 13 | QA engineer | Integrator thread: merges PRs locally, runs all suites + e2e, one integration PR | pytest, npm test, e2e scripts | Integration PRs, QA notes in memory | Regressions escaped to users | CTO | Merge to main, PC sync |
| 14 | Customer support specialist | Support macros, refund handling guide, FAQ | Crisp/email (tally sends) | Macros, weekly ticket digest | First reply <48 h; CSAT ≥4/5 [A] | Product | Refunds over policy, any user-facing message |
| 15 | Legal & compliance researcher | Tracks SB 243 / NY / WA / OR / EU AI Act / ARL; drafts checklists — **not a lawyer** | research/legal.md, web | LEGAL_COMPLIANCE_CHECKLIST updates, questions for counsel | Open [R] items; days to fix a compliance gap | CEO | Everything: all legal items go to a qualified professional [R] |

**Reporting line:** all hats → CEO hat (coordinator) → tally. The CTO hat groups roles 11–13.

## Rules against duplicate work and token waste

1. **One thread per initiative**, named by its goal. Before starting a thread, the coordinator checks open threads (`list_threads`) and project memory. If one already covers the goal, it sends work there.
2. **One integrator** (the QA hat) merges PRs and syncs the PC. Feature threads never merge to `main` themselves.
3. **Write once, point everywhere.** Numbers live in CORE_FACTS and the xlsx. Other docs quote them and link back; they never re-derive them. Memory files hold pointers and decisions, not copies.
4. **No standing fleet.** No scheduled agents, except a monthly price/competitor check if tally approves it.
5. **Spin up a thread only when** there is a deliverable with an owner, a deadline and a success metric (EXECUTION_PLAN rule). Questions go in the project chat.
6. **Research reuse:** before any web research, read `BUSINESS/research/*.md`. Re-research only items older than 90 days or marked UNVERIFIED.
7. **Subagents only for parallel independent research.** Never use them for small lookups.
8. **Every thread ends with:** what changed, where it lives, and a memory pointer if a later thread needs it.

## Weekly operating rhythm

| When | What | Who |
|---|---|---|
| Monday | Sprint planning: pick ≤5 items from BUSINESS_BACKLOG by score; one owner each | tally + CEO hat |
| Daily | Threads work; progress is shown in thread checklists | Threads |
| Wednesday | Metrics glance (KPI_DASHBOARD weekly tiles) | Financial / Growth hats |
| Friday | Draft content pack for next week (nothing posts without OK) | Social / Content hats |
| Sunday | Sprint review + retro (templates in BUSINESS_BACKLOG); decision log updated; CORE_FACTS updated with any real numbers | tally + CEO hat |
| Monthly | Update xlsx with actuals; competitor/price check; risk register review | Financial, Research, Legal hats |
