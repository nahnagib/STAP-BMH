# Progress

Resume: read `CLAUDE.md`, this file and `DECISIONS.md`; run `npm test` first; continue from the first unchecked item.

## Phase 0 — Analysis ✅
- [x] Planning files copied (CLAUDE.md, spec, kickoff); `.env` git-ignored and never committed
- [x] Repo explored (stack, schema, auth/scope, workflow, UI/i18n, legacy requirement docs)
- [x] Commands filled in CLAUDE.md and run
- [x] `00-gap-analysis.md`, `DECISIONS.md` (D-01…D-40), this file
- Baseline: 79/79 tests pass (after rebuilding the corrupt test DB, D-40)

## Phase A — Foundation ✅ (commit `feat(stap): phase A`)
- [x] Migration 016 (cycle + config versions, company_channel + units, org_node, workforce_member, workforce_gate, reference targets/totals, seasonality, forecast runs/lines, allocation, scope_state, approval + approval_action, revision_request, monthly_target, finalized-lock trigger, structured audit columns, Salesperson role) + `scripts/down/016-*.down.sql`; up → down → up verified on the test DB
- [x] `lib/engine/decimal.mjs` (BigInt fixed-point, null-propagating) — `tests/engine-decimal.test.mjs`
- [x] `lib/engine/hierarchy.mjs` — 5 shapes, TL-less team, TL personal target, cycle/cross-channel/cross-company/double-count validation — `tests/engine-hierarchy.test.mjs`
- [x] `lib/engine/workflow.mjs` transition tables — `tests/engine-workflow.test.mjs`
- [x] `lib/cycle/config.mjs` (validated, versioned), `audit.mjs`, `store.mjs`, `access.mjs` (role + scope), `cycle.mjs` (create, config, begin setup = seed org/workforce from the date-effective rules, D-36), `routes.mjs` (`/api/cycles…`)
- [x] `tests/cycle-foundation.test.mjs` (create/authz/config/seed/scope/audit)
- Verified: lint OK, build OK, 103/103 tests
- Note: production DB is still at schema 015; the launcher (`Start STAP.cmd`) applies 016+ on next start.

## Phase B — Calculations
- [ ] calc (Value/Volume/ASP, weighted aggregation, units)
- [ ] seasonality (Dec index, monthly indices, fallback)
- [ ] Closed 2026, classification, CAGR, CMGR, new-hire forecast, explainability, snapshots

## Phase C — Planning & allocation
- [ ] Reference targets + matrix + launch validation
- [ ] Workforce planning + gate
- [ ] Allocation engine, Balance Bar, assist actions, variance
- [ ] Six-column table API + UI, i18n

## Phase D — Workflow & governance
- [ ] Transition tables, submit/approve/return, Admin gate, CCO→CFO→CEO, D-12, D-14, idempotency, audit

## Phase E — Finalization & reporting
- [ ] Finalization transaction, monthly distribution, lock, dashboards, reports, export

## Phase F — QA
- [ ] E2E scenario, authorization tests, docs, FINAL_REPORT
