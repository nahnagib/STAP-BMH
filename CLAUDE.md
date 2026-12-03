# CLAUDE.md — Bin Mousa Holding · Annual Sales Target Planning (STAP)

Standing rules for every Claude Code session in this repository. The full business specification lives in `docs/specs/target-planning-2027.md`; this file holds only what applies to every task.

## What this system is
An enterprise planning system for Bin Mousa Holding (مجموعة بن موسى القابضة) and its companies TEKA (تيكا — construction chemicals) and MAJAL (مجال — ceramics & porcelain), across B2B and B2C channels. It covers historical sales analysis, forecasting, workforce planning, top-down target allocation, bottom-up and executive approval (Admin → CCO → CFO → CEO), monthly target distribution, and a full audit trail. Treat it as a financial system: correctness and traceability come before speed and polish.

## Working agreements
- **Keep the existing stack.** Extend the current frameworks, ORM, auth and design system. Introduce a new library only when nothing existing can do the job, and record why in `docs/implementation/DECISIONS.md`.
- **Track state in files, not in your head.** Update `docs/implementation/PROGRESS.md` at the end of every phase and before your context gets long, so a fresh session can resume from it.
- **Record decisions.** Any business-rule interpretation not settled by the spec goes into `DECISIONS.md` (ID, question, choice made, reason, reversible?). Choose the documented default and continue; do not stop for non-blocking ambiguities.
- **Stop and ask only for:** a destructive or irreversible migration of existing data, deleting existing production records, missing credentials or infrastructure, or a business-rule conflict that would change financial results and has no documented default.
- **Commit per phase** with a clear message, once that phase builds and its tests pass. Never commit secrets or `.env` files.
- **Verify before you claim.** A feature is done only when it is implemented, wired into the UI/API, and covered by passing tests. Report failures honestly; never weaken, skip or special-case a test to make it pass.
- **No placeholders in shipped paths:** no mock data in production flows, no TODO-only services, no buttons without behavior, no simulated approvals.

## Non-negotiable engineering rules
1. **One calculation engine.** All financial formulas live in the backend calculation services (`services/calculation-engine`, `forecasting-engine`, `allocation-engine`, `reconciliation-engine`, `monthly-distribution-engine`). The frontend may preview, but saved and submitted values are always recomputed on the server. Never duplicate a formula in a component, controller or SQL view.
2. **Exact numbers.** Use fixed-precision decimal types for money and quantities (DB `NUMERIC/DECIMAL`, a decimal library in code). No binary floats in authoritative calculations.
3. **Missing ≠ zero.** Missing data is `null` and shows as `N/A` with a warning. Zero denominators return `N/A`, never `0` or `Infinity`.
4. **Weighted ASP only.** Parent ASP = Σ Value / Σ Volume. Never average child ASPs.
5. **Units of measure.** Never sum volumes with different units; show per-unit totals and mark consolidated ASP as not applicable.
6. **Separation of figures.** Reference targets, system forecasts, manager plans and approved targets are separate fields/records. A manager plan never overwrites a forecast.
7. **Count each employee once.** Team Leader is an assignment on an existing employee, not a new employee record.
8. **Backend authorization.** Every protected operation checks role **and** organizational scope on the server. Hidden buttons are not security.
9. **Workflow through the engine.** State changes go through the workflow engine with explicit transitions, plan versions and optimistic-concurrency checks. No ad-hoc boolean "approved" flags.
10. **Configuration, not constants.** Dates, lookback windows, probation length, grade weights, tolerances, currency and policies live in planning-cycle configuration. No hardcoded org structures, users, targets or approver assignments.
11. **Append-only audit.** Every material action writes a structured audit record (before/after JSON, user, role, scope, plan version, correlation ID).
12. **Safe migrations.** Reversible where possible, never drop historical data, produce an exception report for records that cannot be mapped.
13. **i18n.** Arabic (RTL) and English (LTR). No hardcoded UI strings in business components.

## Commands
Stack: Next.js 16 + React 19, plain JavaScript ES modules (no TypeScript), PostgreSQL 18 via `pg`, Node ≥ 24. Local Windows dev reads secrets from `%LOCALAPPDATA%\BMH\STAP\runtime.json` (`.env` only holds `STAP_DATA_DIR`).
- Install: `npm ci`
- Local DB + migrations (Docker): `npm run local:setup` (starts the Postgres container, creates `stap` and `stap_test`, migrates both)
- Run the app: `..\Start STAP.cmd` / `npm run stap` (builds if needed, serves http://127.0.0.1:4310); stop: `..\Stop STAP.cmd` / `npm run stap:stop`
- Dev server: `npm run dev` (Next dev on 127.0.0.1:4310 with the local environment)
- Unit + integration tests: `npm test` (node:test, all `tests/*.test.mjs`, sequential, against `stap_test` only — it is emptied). Unit tests of `lib/engine/*` need no DB. One file: `npm test -- <part-of-file-name>` (e.g. `npm test -- engine`). Full suite ≈ 20–30 min (378 tests).
- Safe test runs on this PC (low memory, see PROGRESS.md): the runner already runs one file at a time (`--test-concurrency=1`, i.e. 1 worker). Run the suite in foreground groups of about 10 files (`npm test -- <name> <name> …`), then the smoke test alone (`npm test -- smoke`, it starts a server on 4312); stop anything a group started before the next one.
- E2E / smoke: the E2E acceptance scenario and the page smoke test are part of `npm test`; against a running server: `npm run smoke -- <url> <logins.json>`
- Lint / typecheck: `npm run lint` (syntax check of all modules, D-39) + `npm run build` (compiles all client components)
- Build: `npm run build` (builds into the free `.next-a`/`.next-b` slot; the running app keeps serving)
- Test instance for testers (copy of the main data, http://127.0.0.1:4315, DB `stap_uat`): `npm run uat:copy [-- --replace]`, `npm run uat:start` / `uat:stop` / `uat:status`. Test accounts: `npm run test-accounts:create` (password from `STAP_TEST_PASSWORD`), `npm run test-accounts:disable` (before go-live). Test plan: `npm run test-plan`.
- Daily sales history: `npm run local:import-daily -- preview|commit|rollback|report …` (workbooks live in git-ignored `data/imports/`).
- Migrations up: `npm run migrate` (server) or `npm run local:setup` (local, both DBs). Down (newest only, from 016 on): `node scripts/local/with-env.mjs scripts/migrate-down.mjs <NNN>` (local) / `npm run migrate:down -- <NNN>` (server). Back up first: `npm run local:backup`.

## Key files
- `docs/specs/target-planning-2027.md` — the business & functional specification (source of truth for behavior)
- `docs/implementation/00-gap-analysis.md` — current-state analysis and plan
- `docs/implementation/PROGRESS.md` — phase checklist and resume notes
- `docs/implementation/DECISIONS.md` — decisions log (pre-filled with D-01…D-14 from the spec)
