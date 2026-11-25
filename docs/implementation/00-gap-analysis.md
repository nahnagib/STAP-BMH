# 00 — Gap analysis (Phase 0)

Date: 2026-11-25 · Branch: `feature/stap-2027` · Baseline: 79/79 tests passing (after rebuilding a corrupt local test database, see §6).

## 1. Current architecture

| Layer | What exists | Files |
|---|---|---|
| Runtime | Next.js 16 (App Router, webpack), React 19, Node ≥ 24, plain JavaScript ES modules (no TypeScript). | `package.json`, `next.config.mjs` |
| UI | One client page (`app/page.js`). Views are switched in React state, not by URL. Shell, design tokens (07PREPORT system, light/dark, company accents), lucide icons. | `app/*.js`, `app/tokens.css`, `app/globals.css`, `app/ux.js`, `app/shell.js` |
| API | One catch-all route handler (`app/api/[...path]/route.js`) dispatching to `lib/api.mjs#handle`. JSON envelope `{error, details}`; status codes 401/403/404/409/422. | `lib/api.mjs` |
| Auth | Local email + scrypt password, server sessions (`app_session`), HMAC CSRF token, Origin/Host allow-list, login throttle, one-time passwords. The acting role comes from the `x-stap-role` header and is checked against active `role_assignment` rows. | `lib/auth.mjs` |
| Authorization | Roles: Admin, Director, Sales Manager, Team Leader, CCO, CFO, CEO. Scope is **rule-based** and date-effective: `director_scope` (segment), `manager_scope_rule` (company + segment + region), `team_leader` (team). SQL functions `team_*_on(team, date)`. | `lib/policy.mjs`, `lib/segment-scope.mjs`, migration 012 |
| DB | PostgreSQL 18 (Docker locally), schema `stap`, raw SQL through `pg`, numbered forward-only migrations `scripts/NNN-*.sql` (recorded in `public.stap_migration`). Money is the `lyd` domain = `numeric(24,3)`. Append-only triggers (`immutable_record`) on logs. | `scripts/0*.sql`, `lib/migrate.mjs`, `lib/db.mjs` |
| Organisation | `company` (MAJAAL, TIKA), `segment` (B2B, B2C, enforced), `sales_team` (company + segment + region), `employee` (key, hire/leave date, status), `employee_rank` (Junior/Mid/Senior/Lead, dated), `seat`, `team_leader`, `manager_scope_rule`, `director_scope`. | migration 010 |
| Targets | `target_line` (year × month × seat × employee): the only additive money table; views aggregate it (`team_month_total`, …). 2025–2026 are locked history and change only through turnover events. | migration 010, `lib/turnover.mjs` |
| 2027 cascade (legacy) | `plan` / `plan_node` (group → segment → manager → team) / `plan_assignment` (monthly LYD) / `plan_seat_line` / `plan_decision` / `plan_revision` / `plan_package`. Monthly LYD splits with ±1,000 LYD tolerance, TL → Manager → Director → Admin → CCO → CFO → CEO. CEO approval copies seat lines into `target_line`. | `lib/plan.mjs`, `lib/cascade.mjs`, `lib/monthly.mjs`, migrations 013–015 |
| Forecast (legacy) | "Forecast" (base × seasonality × trend × rank mix) and "Prognosis" (rank productivity with ramp-up), in **float64**, used as reference columns. | `lib/projection.mjs`, `lib/analytics.mjs` |
| History | `actual_salesperson_month` (monthly grain: revenue, volume), `actual_team_unassigned_month`, `actual_segment_month`. Excel import with preview → commit and per-row issues. | `lib/history.mjs`, `lib/import-v4.mjs` |
| Audit | `audit_event` (append-only, little used) and `activity_log` (append-only, human-readable, used everywhere). | `lib/audit.mjs`, `lib/activity.mjs` |
| Tests | `node:test` through the API handler against the `stap_test` database; 79 tests; a smoke test of every page. | `tests/*.test.mjs`, `scripts/test.mjs` |
| i18n | **None.** All UI strings are hard-coded English. `<html lang="en">`. Arabic only appears in data (team names). | — |

### Live data (production DB `stap`, 2026-11-25)
- 2 companies, 2 segments, 20 active teams, 42 employees (only **6 with a hire date**), 42 rank rows (incl. `Lead`).
- Actuals: **2025 Jan–Dec, 2026 Jan–Nov**, monthly grain only. **No 2024 data. No transaction dates.**
- One legacy 2027 `plan` in stage `building` (26 nodes); 8 accounts.

## 2. Target architecture mapped onto this stack

The spec's conceptual `src/` layout maps onto the repo's `lib/` + `app/` convention (no `src/` folder; keep the stack):

| Spec | This repo |
|---|---|
| `services/calculation-engine` | `lib/engine/calc.mjs` (Value/Volume/ASP, aggregation, units) + `lib/engine/decimal.mjs` (BigInt fixed-point decimal) |
| `services/forecasting-engine` | `lib/engine/seasonality.mjs`, `lib/engine/forecast.mjs` (pure), `lib/cycle/forecasts.mjs` (loads inputs, stores snapshots) |
| `services/allocation-engine` | `lib/engine/allocation.mjs` (balance, assist actions, variance) |
| `services/reconciliation-engine` | `lib/engine/reconcile.mjs` (matrix and tree reconciliation) |
| `services/monthly-distribution-engine` | `lib/engine/monthly-distribution.mjs` |
| `services/workflow-engine`, `approval-engine` | `lib/engine/workflow.mjs` (transition tables, pure) + `lib/cycle/workflow.mjs` (transactions) |
| `domains/organization`, `workforce` | `lib/engine/hierarchy.mjs` (pure tree utilities) + `lib/cycle/org.mjs`, `lib/cycle/workforce.mjs` |
| `domains/planning-cycles`, `target-allocation`, `monthly-targets`, `audit`, `reporting` | `lib/cycle/*.mjs` |
| `core/authorization` | `lib/cycle/access.mjs` (role + org-scope checks on the cycle hierarchy) |
| `core/configuration` | `planning_cycle.config` (versioned JSON, validated in `lib/cycle/config.mjs`) |
| `features/*` | `app/cycle/*.js` (role-filtered views in the existing single-page shell) |
| i18n | `lib/i18n/en.mjs`, `lib/i18n/ar.mjs`, `app/i18n.js` (locale + `dir`) |
| `tests/unit`, `integration`, `end-to-end` | `tests/*.test.mjs` (same runner; unit tests need no DB) |

API: new routes under `/api/cycles/...` in the existing handler, same envelope, CSRF and session.

## 3. Gap table

| Area | Current | Spec | Action |
|---|---|---|---|
| Stack, auth, sessions, CSRF, migrations runner, design tokens, shell | Working | Same | **Keep** |
| Company / channel | `company`, `segment` (B2B/B2C) | Company, SalesChannel, CompanyChannel cell | **Keep + extend**: `segment` = channel; new `company_channel` (unit of measure, active) |
| Org hierarchy | Rule-based scopes, fixed group→segment→manager→team levels | Self-referencing, optional levels, effective-dated, per cycle | **Add** `org_node` per cycle, seeded from the existing rules (migration of org structure, no data moved) |
| Team Leader | `team_leader` dated | TL = assignment on an existing employee | **Keep** concept; cycle copy on `org_node.responsible_employee_key` |
| Salesperson role | Not a login role | Salesperson sees own targets | **Extend** `role_assignment` check (+ `Salesperson`) |
| Planning cycle & config | `target_year`, `planning_rule` (global key/values) | `PlanningCycle` + versioned configuration | **Add** `planning_cycle` (+ config JSON, version) |
| Reference targets / matrix | Group + segment monthly LYD on plan nodes | Company-channel Value + ASP (+Volume), matrix reconciliation, launch gate | **Add** `reference_target` |
| Workforce planning | Seats + vacant seats with hire month | Existing + planned hires, gate before allocation | **Add** `workforce_member`, gate in workflow |
| Historical sales | Monthly actuals | Transactions with dates | **Keep** monthly grain; calendar-day proration (D-15) |
| Seasonality | Basis-points patterns (float) | Daily-rate indices, Dec index, fallback chain | **Replace** for the cycle: `seasonality_profile` |
| Forecast | float "Forecast"/"Prognosis" | Categories A/B/C, Closed 2026, explainability, snapshots | **Replace** for the cycle (`forecast_snapshot`); legacy kept for legacy reports |
| Allocation | Monthly LYD splits, ±1,000 LYD tolerance | Annual Value/Volume/ASP per company-channel, balance bar, D-10 tolerance 0.01 | **Replace**: `allocation` |
| Approval workflow | Node statuses, packages | Explicit scope/cycle/approval state machines, plan versions, invalidation (D-14), D-12 | **Replace**: `scope_state`, `approval`, `plan_version`, `revision_request` |
| Monthly targets | CEO copies seat lines into `target_line` | Index × eligible days distribution, largest remainder | **Replace**: `monthly_target` (2027 `target_line` is no longer written by the new flow) |
| Audit | `activity_log` (text) + thin `audit_event` | Structured before/after, version, correlation id | **Extend** `audit_event` (additive columns) |
| Decimal math | BigInt milli-LYD in cascade; float in projection | Fixed-precision decimals everywhere | **Add** `lib/engine/decimal.mjs` (BigInt, no new dependency) |
| i18n | None | Arabic RTL / English LTR | **Add** dictionaries for all new business components; legacy screens remain English (documented gap) |
| Legacy cascade (`lib/plan.mjs`, plan_* tables) | Working, live plan in `building` | Superseded | **Deprecate**, keep read-only/available to Admin; no table dropped |
| `lib/projection.mjs` Prognosis | Senior/Junior multipliers | Not in spec | **Deprecate** (legacy reference only) |

## 4. Affected dependencies
- `lib/api.mjs` (new routes), `lib/auth.mjs#getSession` (Salesperson role), `lib/policy.mjs` (roles), `app/page.js` (navigation by role), `tests/helpers.mjs` (truncate new tables).
- Migrations 016+ are additive. No existing table is altered destructively; `role_assignment.role` check is widened; `audit_event` gets nullable columns.

## 5. Migration risks
| Risk | Mitigation |
|---|---|
| Live DB has a legacy 2027 plan | Not touched. New cycle tables are separate; the legacy plan stays visible to the Admin as "legacy". |
| No 2024 history | Actual 2024 = `N/A` (null), never 0; Category A uses the 2025 base (spec §12.1). |
| Only monthly grain | Lookback and remaining-days calculations prorate months by calendar days (D-15), flagged in the explanation. |
| Missing hire dates (36/42) | Employment start inferred from first seat occupancy / first sales month, flagged `HIRE_DATE_INFERRED` (D-18). |
| `Lead` rank not in grade weights | Mapped to Senior weight unless configured (D-17). |
| Data cutoff (Nov 30) earlier than 11 Dec | D-09 provisional mode, Admin must accept before launch. |
| Rollback | Every new migration has a `scripts/down/NNN-*.down.sql`; backups via `npm run local:backup`. |

## 6. Environment finding
The local test database `stap_test` recorded schema 015 but was missing most tables (it had been half-reset), so 79/79 tests failed with `null value in column "external_code"`. It was dropped and rebuilt with `npm run local:setup` (test DB only; it is emptied by every test run). Afterwards 79/79 pass.

## 7. Phase plan (spec §32)
- **A — Foundation:** migration 016 (cycle, company-channel, org nodes, workforce, reference targets, allocation, scope/approval/version/revision, monthly targets, seasonality, forecast snapshot, audit columns, Salesperson role) + down script; `decimal`, `hierarchy`, `access`, cycle creation with org seeding; config validation.
- **B — Calculations:** `calc`, `seasonality`, Closed 2026, classification, CAGR, CMGR, new-hire forecasts, explainability, snapshot storage; every worked example as a fixture.
- **C — Planning & allocation:** reference matrix + launch validation, workforce planning + gate, allocation engine + Balance Bar + assist actions, six-column table API and UI.
- **D — Workflow & governance:** transition tables, submit/approve/return, Admin gate, CCO→CFO→CEO, D-12, D-14 invalidation, idempotency keys, structured audit.
- **E — Finalization & reporting:** single-transaction idempotent finalization, monthly distribution, lock, dashboards/KPIs, monthly reports, export.
- **F — QA:** E2E acceptance scenario (§29), authorization tests (§27), docs, FINAL_REPORT.
