# Progress

Resume: read `CLAUDE.md`, this file and `DECISIONS.md`; run `npm test` first; continue from the first unchecked item.

## Phase 0 — Analysis ✅
- [x] Planning files copied (CLAUDE.md, spec, kickoff); `.env` git-ignored and never committed
- [x] Repo explored (stack, schema, auth/scope, workflow, UI/i18n, legacy requirement docs)
- [x] Commands filled in CLAUDE.md and run
- [x] `00-gap-analysis.md`, `DECISIONS.md` (D-01…D-40), this file
- Baseline: 79/79 tests pass (after rebuilding the corrupt test DB, D-40)

## Phase A — Foundation
- [ ] Migration 016 (cycle, company_channel, org_node, workforce, reference targets, allocation, scope/approval/version/revision, monthly targets, seasonality, forecast snapshot, audit columns, Salesperson role) + down script
- [ ] `lib/engine/decimal.mjs` + tests
- [ ] `lib/engine/hierarchy.mjs` (children, descendants, ancestors, nearest responsible, next approver, allocation authority, scope, validation) + tests for the 5 shapes
- [ ] Cycle config validation + cycle creation seeding the org hierarchy
- [ ] Access module (role + org scope) + tests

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
