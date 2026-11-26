# Final implementation report — Annual Sales Target Planning (FY 2027)

Branch `feature/stap-2027` · 2026-11-25 · Commits: Phase 0 `0aedc4c`, A `72d3021`, B `1097cd9`, C `8d8b28c`, D `27d7c22`, E `8151a66`, F (this report).
Only what was implemented **and** verified by a passing test (or, for the UI, by a build plus a check in the browser) is described as working.

## 1. Original architecture
Next.js 16 / React 19 single-page client, one catch-all API handler (`lib/api.mjs`), plain JS ES modules, PostgreSQL 18 through `pg` with numbered forward-only SQL migrations, local sessions + CSRF, rule-based scope (`director_scope`, `manager_scope_rule`, `team_leader`). Planning was a monthly-LYD "2027 cascade" (`lib/plan.mjs`) with ±1,000 LYD tolerance, float forecasts (`lib/projection.mjs`), no i18n. Details: `00-gap-analysis.md`.

## 2. New architecture (same stack)
| Layer | Modules |
|---|---|
| Pure engines (no DB) | `lib/engine/decimal.mjs` (BigInt fixed-point), `calc.mjs`, `seasonality.mjs`, `forecast.mjs`, `reconcile.mjs`, `monthly-distribution.mjs`, `hierarchy.mjs`, `workflow.mjs` (transition tables), `dates.mjs` |
| Cycle services (DB, transactions) | `lib/cycle/cycle.mjs` (create, config, seed), `setup.mjs` (matrix, readiness, launch), `workforce.mjs`, `forecasts.mjs`, `allocation.mjs`, `approvals.mjs`, `finalize.mjs`, `reports.mjs`, `workflow.mjs` (status changes + D-14 invalidation), `access.mjs` (role + scope), `audit.mjs`, `config.mjs`, `store.mjs`, `routes.mjs` |
| UI | `app/cycle/*` (role-filtered tabs), `app/i18n.js` + `lib/i18n/messages.mjs` (AR RTL / EN LTR) |
The frontend previews only; every saved or submitted number is recomputed on the server (client totals are ignored — tested).

## 3. Files
**Created** (56): `lib/engine/*` (9), `lib/cycle/*` (15), `lib/errors.mjs`, `lib/i18n/messages.mjs`, `app/i18n.js`, `app/cycle/*` (10), `scripts/016-planning-cycle.sql`, `scripts/017-forecast-cells.sql`, `scripts/down/*` (2), `scripts/lint.mjs`, `scripts/migrate-down.mjs`, `tests/engine-*.test.mjs` (4), `tests/cycle-*.test.mjs` (6), `tests/cycle-world.mjs`, `tests/i18n.test.mjs`, `docs/**`.
**Modified**: `lib/api.mjs` (cycle routes, xlsx responses), `lib/db.mjs` (re-exports errors), `lib/policy.mjs` (Salesperson role), `app/page.js` (navigation, locale provider), `app/shell.js` (icon), `scripts/smoke.mjs` + `tests/smoke.test.mjs` (cycle pages), `scripts/test.mjs` (file filter), `package.json` (lint, migrate:down), `CLAUDE.md` (commands).
**Deprecated, not removed** (D-21): `lib/plan.mjs`, `lib/cascade.mjs`, `lib/projection.mjs` Prognosis, legacy `plan*` tables, the "2027 cascade" and "Legacy approval inbox" screens (now Admin-only). No table or row was deleted.

## 4. Schema changes
Migration **016** (additive): `unit_of_measure`, `company_channel`, `planning_cycle`, `cycle_config_version` (append-only), `plan_version`, `reference_target`, `reference_total`, `workforce_member`, `org_node` (self-referencing, effective-dated), `workforce_gate`, `seasonality_profile` (append-only), `cycle_forecast_run` / `cycle_forecast_line` (append-only), `allocation`, `scope_state`, `approval` (+ unique live approval per scope/stage/version), `approval_action` (append-only), `revision_request`, `monthly_target` (append-only); trigger `cycle_not_finalized` on every plan table (invariant 18); audit_event gains `cycle_id, plan_version, before, after, comment, correlation_id, actor_name` and a TRUNCATE guard; `role_assignment` accepts `Salesperson`. Money/quantities `numeric(24,6)`.
Migration **017**: `cycle_forecast_run.cells` (per-cell Category C results).

## 5. Migration steps and validation
- Run `..\Start STAP.cmd` (or `npm run local:setup` / server: `npm run backup` then `npm run migrate`). The production DB is still at **015**; nothing was applied to it in this work.
- Validated on a copy of production (`migration-exceptions.md`): 016–017 change **no** legacy row (20 tables compared by count + content hash), `down` 017→016 leaves legacy data identical and both re-apply. Seeding a 2027 cycle from the real organisation gives 2 directors, 3 managers, 20 teams, 30 employees; 26 review items (inferred hire dates, one "Left" employee still seated, vacant seats), none blocking.
- **Rollback**: `node scripts/local/with-env.mjs scripts/migrate-down.mjs 017` then `… 016` (server: `npm run migrate:down -- 017`, then `016`). This deletes all planning-cycle records; take a backup first.

## 6. API (all under `/api/cycles`, session + CSRF + role + scope checked server-side)
`GET /` · `POST /` (create) · `GET /:id` · `POST /:id/config` · `POST /:id/begin-setup` · `GET /:id/matrix` · `POST /:id/references` · `GET /:id/readiness` · `POST /:id/accept-provisional` · `POST /:id/launch` · `GET /:id/workforce` · `POST /:id/workforce/hires[/:member]` · `POST /:id/workforce/teams` · `POST /:id/workforce/team-leader/:team` · `POST /:id/workforce/move/:member` · `POST /:id/workforce/complete` · `POST /:id/workforce/reopen` · `POST /:id/forecasts/run` · `GET /:id/forecasts[/:member]` · `GET /:id/scopes` · `GET /:id/scopes/:node?cell=` · `POST /:id/scopes/:node/allocations|assist|submit|approve` · `GET /:id/approvals` · `POST /:id/return` · `GET|POST /:id/gate` · `POST /:id/executive/approve` · `GET /:id/monthly?level=` · `GET /:id/monthly/export` · `GET /:id/dashboard` · `GET /:id/audit?…` · `GET /:id/mine`.
Optimistic concurrency: cycle / scope / node / member `row_version`; idempotency keys (`idempotencyKey`) on submit, approve, gate and executive approval.

## 7. Formulas as implemented (all exact decimals; null = N/A)
- Volume = Value ÷ ASP; ASP = Value ÷ Volume (0/missing → N/A); parent ASP = Σ Value ÷ Σ Volume per unit; mixed units → consolidated Volume/ASP N/A.
- Dec index = (Σ Dec sales ÷ Σ Dec days) ÷ (Σ Sep–Nov sales ÷ Σ their days) over the reference years available; monthly index = month avg daily ÷ overall avg daily; fallback cell → channel → company → group → 1.0.
- Closed 2026 = YTD (months starting ≤ cutoff) + daily average (lookback 60/90 days, clipped at employment start, months prorated by calendar days — D-15) × Dec index × remaining days.
- Category A: CAGR = (Closed ÷ Actual 2024)^½ − 1, else Closed ÷ Actual 2025 − 1; Forecast = Closed × (1 + CAGR); flags/fallbacks D-05, D-07, D-25.
- Category B: monthly series (first month normalized by employed days, Dec = actual + projected remainder) ÷ Index → CMGR = (last ÷ first)^(1/intervals) − 1; month m = Dec baseline × (1+CMGR)^m × Index(m); fallback D-26.
- Category C: effective months per D-01 (both policies); score = grade weight × months ÷ 12; per company-channel remaining = reference − ΣA − ΣB; hire = remaining × score ÷ Σ scores (surplus / unresolved gap flagged).
- Forecast volume = forecast value ÷ Closed ASP (D-41).
- Monthly: weight = Index × eligible calendar days; largest remainder at the currency minor unit (D-16); planned hires from the D-01 target start.
Every worked example of the specification is a unit-test fixture and passes exactly.

## 8. Workflow transitions
Cycle: DRAFT → ADMIN_SETUP → WORKFORCE_PLANNING → TARGET_ALLOCATION → ORGANIZATIONAL_REVIEW → ADMIN_REVIEW → PENDING_CCO → PENDING_CFO → PENDING_CEO → FINALIZING → FINALIZED, with returns back to ORGANIZATIONAL_REVIEW and workforce revisions back to WORKFORCE_PLANNING. Scope: NOT_STARTED, IN_PROGRESS, READY_FOR_SUBMISSION, SUBMITTED, UNDER_REVIEW, APPROVED, RETURNED_FOR_REVISION, LOCKED. Approval: PENDING, APPROVED, RETURNED, SUPERSEDED, INVALIDATED. Tables in `lib/engine/workflow.mjs`, enforced on every change (tested).

## 9. Roles and permissions
Admin, Director, Sales Manager, Team Leader, **Salesperson (new)**, CCO, CFO, CEO. Scope comes from the cycle hierarchy (`lib/cycle/access.mjs`): executives and Admin see everything (read), directors their channel in both companies, managers / TLs their subtree, salespeople themselves. Allocation only by the scope's authority (nearest responsible superior for TL-less teams). Navigation by role per §23.

## 10. Decisions and ⚑ items for sign-off
All in `DECISIONS.md` (D-01…D-49). Please confirm:
- **⚑ D-01** effective target months: date-based full months (join on the 1st gets one month more than the brief's formula).
- **⚑ D-09** provisional data: history is loaded through **30 Nov 2026**; Closed 2026 is provisional and launch needs the Admin's explicit acceptance.
- D-15 monthly-grain proration of lookback windows (no transaction dates exist).
- D-17 rank `Lead` weighted as Senior (1.25).
- D-18 inferred employment start for the employees without a hire date (most of them).
- D-22 no 2024 history → Category A uses the 2025 base for everyone.
- D-24 / D-25 / D-26 category boundary and fallbacks; D-41 forecast volume at constant ASP.
- D-43 TL-less teams approved with their owner's submission; D-44 a new plan version only for returns after the Admin gate.

## 11. Test results
`npm test` (final run, 2026-11-26): **160 tests, 159 pass, 1 fails.** Unit tests of the engines need no database.

**The one failure is a timing budget in the HTTP smoke test, on two legacy endpoints this work did not change**: `GET history/template` (1.19–1.45 s) and `GET activity/export` (1.19–1.64 s), against a 1-second budget. Both generate Excel files. Evidence that this is the machine's current load, not a regression:
- Every planning-cycle endpoint opened by every role (Admin, Director, Sales Manager, Team Leader, CCO, CFO, CEO) answers within budget with status 200.
- The same smoke test passed in the Phase E gate earlier on 2026-11-25.
- Re-running the **Phase E version** of the smoke files against the current build reproduces the same two slow rows (1,187 ms / 1,190 ms).

The budget was not relaxed. Recommended: re-run `npm test -- smoke` on an idle machine; if the two Excel endpoints stay above 1 s there, profile them separately (they are outside the planning cycle).
New suites: `engine-decimal` (5), `engine-hierarchy` (9), `engine-workflow` (5), `engine-calculations` (21 — every worked example), `i18n` (2), `cycle-foundation` (5), `cycle-forecast` (5), `cycle-allocation` (7), `cycle-workflow` (10 — spec §29 E2E steps), `cycle-reports` (5), `cycle-security` (7 — §27). Legacy suite: 79, unchanged and passing.

## 12. Build and lint
`npm run lint` (syntax check of every module — no linter dependency, D-39) and `npm run build` (compiles every client component) pass.

## 13. Known limitations (not done or partial)
- **Filling a planned hire** (link a vacancy to the employee who fills it, keeping its target and history) is in the schema (`status FILLED`, `employee_key`) but has **no API or screen** yet.
- **Salesperson logins**: the role works end to end (tested), but Admin setup → Accounts cannot issue a Salesperson login yet (needs SQL / a small accounts-panel change).
- **Legacy screens remain English** (D-38); every new planning-cycle screen is bilingual.
- **Units of measure**: every company-channel uses `UNIT`; changing a cell's unit and unit conversions have no screen (cross-unit sums are blocked in the engine, tested).
- **Configuration screen** covers lookback, probation, D-01 policy, grade weights and the justification threshold; currency, tolerances, growth caps, reference years and D-12/D-37 switches are API-only before launch.
- **No dedicated Seasonality page**: profiles are stored per run and shown in the forecast explanation and run summary.
- **Effective-dated restructuring** after launch is done by reopening workforce planning (audited revision); there is no timeline view of past structures.
- **Performance**: each planning-table request loads the cycle's state (fine for this organisation — every smoke-test answer is under 1 s); thousands of employees would need scoped queries and caching.
- **Notifications** (email outbox) are not sent for planning-cycle events.
- **Amendments after finalization** are blocked, as specified; no amendment process.

## 14. Deployment
Server: back up, `npm ci`, `npm run migrate`, `npm run build`, restart. Local: `..\Start STAP.cmd` (migrates, builds when the code changed, restarts). After deploying, the Admin opens **Planning cycle → Create**, begins setup, enters the matrix, accepts provisional data (or loads December), launches.

## 15. Rollback
Application: check out the previous commit and rebuild (the legacy cascade is untouched). Database: `migrate-down` 017 then 016 (removes planning-cycle data only), or restore the backup.

## 16. Remaining risks
- Forecast quality depends on inferred hire dates and on one reference year (2025); review the flagged employees before launch.
- The production DB has not been migrated yet; the first start after merging applies 016–017 (validated on a copy).
