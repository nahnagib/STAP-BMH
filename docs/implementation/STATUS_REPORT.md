# Status report: local run after Phases 0–F

Date: 2026-11-28 · Branch `feature/stap-2027` · Code at commit `894b6e0` (Phase F) · Machine: local Windows PC (Docker Desktop + PostgreSQL 18 container `bmh-stap-local-db-1`)

## 1. Running the app

| | |
|---|---|
| Local URL | **http://127.0.0.1:4310** (start: `..\Start STAP.cmd`, stop: `..\Stop STAP.cmd`) |
| Health | `GET /api/health` → `status ok`, database `stap`, `schema 017` = `expectedSchema 017`, serving the current build (slot `.next-b`) |
| Admin login | Sign in with the local Admin account's e-mail and password. If you no longer have the password, run **`..\Reset Admin Access.cmd`**. It starts STAP if needed, then prints the Admin e-mail and a **one-time** password in its own window, and STAP asks for a new password at the first sign-in. Close that window afterwards. (Not run in this session: the Admin was already signed in in Chrome.) |

Docker Desktop was not running at the start. It was started for the backup and launch. Starting it also auto-restarted some unrelated `07ps-test-*` containers, which were left alone.

## 2. Migration

| Step | Result |
|---|---|
| Version before | `stap` (local production DB): **015** · `stap_test`: 017 |
| Backup (before migrating) | `C:\Users\Lenovo\AppData\Local\BMH\STAP\backups\STAP-main-2026-11-28T09-28-14-529Z.dump` (193,824 bytes, PostgreSQL custom format). Checked with `pg_restore --list`: valid, 41 table-data entries. |
| Launcher | `scripts/Start-STAP.ps1` succeeded on the first try: `Applied 016-planning-cycle.sql to stap.` → `Applied 017-forecast-cells.sql to stap.` → `STAP is running at http://127.0.0.1:4310`. The build was already current, so it switched slots without a rebuild. |
| Version after | `stap`: **017** (016 and 017 applied 2026-11-28 09:28 UTC) |
| Restore if ever needed | `pg_restore` from the file above, or `migrate-down 017` then `016` (removes planning-cycle data only, see FINAL_REPORT §15) |

## 3. Tests

`npm test` (2026-11-28): **160 tests, 160 passed, 0 failed** (duration ≈ 4.4 min).

- The smoke timing test that failed at the end of Phase F (`every role opens every page … every answer under 1 second`) **passed this time**, so it was not re-run on its own. The two legacy Excel endpoints (`history/template`, `activity/export`) stayed within the 1-second budget. The smoke test prints per-endpoint timings only on failure, so no exact numbers are available. This supports the Phase F conclusion that the earlier failure came from machine load. The budget was not changed.
- The suite ran against `stap_test` only. The production database `stap` was not touched by the tests.

## 4. What works now (verified this session)

- The local production database is migrated to 017, and the backup is in place.
- STAP starts through the normal launcher and passes its own health check (installation, code folder, schema, build).
- The **Planning cycle** page loads for the Admin in Chrome. It shows the 2027 cycle header, the workflow stepper (Admin setup → … → Finalized), the role tabs (Dashboard, Cycle setup, Company/channel matrix, Workforce planning, Target allocation, Reviews & approvals, Monthly targets, Audit trail) and the dashboard KPI cards. Values show N/A because no data has been entered yet.
- All 160 automated tests pass. They cover the calculation engines (every worked example in the spec), the §29 end-to-end scenario steps 1–30, §27 security rules, reports/exports, i18n, the legacy suite, and the HTTP smoke test across every role and page.

**About the 2027 cycle:** the database already has **one planning cycle, FY 2027, status DRAFT, version 1**. Its audit record says it was created through the app by the Admin account (name "Nahla") at 09:32:30 UTC, four minutes after the migration. This session did not create it: my only browser actions were opening the URL at about 09:38 UTC and taking a screenshot. I assume you created it, as planned in step 5. Nothing in it was changed. Its configuration is the default (LYD, lookback 90 days, probation 3 months, D-01 date-based policy, `dataLoadedThrough` not set, so Closed 2026 will be provisional, see D-09 below).

## 5. Open items (FINAL_REPORT §13) with rough estimates

Estimates are for one developer working in this codebase, including tests.

| Item | What's missing | Estimate |
|---|---|---|
| Filling a planned hire | Schema support exists (`status FILLED`, `employee_key`, already used by the forecast). Still needed: an API action, validation, audit, the workforce-tab UI, and a decision on how history/target carry over. | 1–2 days |
| Salesperson logins | The role works end to end. The Accounts panel cannot issue a Salesperson login yet. Needed: a role option plus employee linking in `accounts-panel.js` and its API. | ½ day |
| Configuration fields still API-only | Add currency, tolerances, growth floor/cap, reference years and the D-12/D-37 switches to the Cycle setup screen, all bilingual. | 1 day |
| Units of measure screen | Every cell uses `UNIT`. Needed: per-cell unit selection before launch. Conversions are a larger, separate item. | 1 day (selection only); 2–3 days with conversions |
| Planning-cycle notifications | The legacy e-mail outbox exists (`lib/audit.mjs`, `lib/config.mjs`). Needed: events for submit/approve/return/finalize, recipients by scope, and templates in AR/EN. | 1–2 days |
| Legacy screens English only (D-38) | Translate the legacy screens (cascade, inbox, teams, reports, activity, admin). | 2–3 days |
| No dedicated Seasonality page | Profiles exist per forecast run. Needed: a read-only page with indices per cell and the fallback used. | 1 day |
| No timeline view of past structures | Restructuring works by an audited workforce reopen. Needed: a history view of `org_node` over time. | 1–2 days |
| Performance at large scale | Fine for this organisation (all smoke answers < 1 s). Thousands of employees would need scoped queries and caching. | Only if needed: 2–4 days |
| Amendments after finalization | Blocked by design (spec). Adding them needs a spec decision first. | Spec decision, then 3–5 days |

## 6. Decisions waiting for your sign-off

Marked ⚑ in `DECISIONS.md`:

- **⚑ D-01. Effective target months for new hires:** a new hire's target starts on the 1st of the first full month after probation and runs to December. Someone who joins on the 1st of a month therefore gets one month more than the brief's formula `12 − JoiningMonth − 3` would give. The formula is available as a switch.
- **⚑ D-09. Provisional data:** sales history is loaded only through 30 Nov 2026 while the cutoff is 11 Dec 2026, so "Closed 2026" is an estimate marked provisional. The cycle cannot launch until the Admin explicitly accepts that, or the December data is loaded.

FINAL_REPORT §10 also asks you to confirm these:

- **D-15:** Sales are only stored per month, so a month's sales are spread evenly over its days when computing the 60/90-day averages.
- **D-17:** The existing rank "Lead" is weighted like Senior (1.25).
- **D-18:** For the 36 of 42 employees without a hire date, the start date is taken from their first seat or first sale and flagged for review.
- **D-22:** There is no 2024 sales history, so growth for experienced staff is measured from 2025 only.
- **D-24 / D-25 / D-26:** People employed for 12+ months use annual growth and newer people use monthly growth. When there is too little or negative data, the forecast stays flat instead of inventing growth.
- **D-41:** Forecast volume assumes the 2026 average selling price stays the same in 2027.
- **D-43:** A team without a Team Leader is approved together with its manager's own submission, not by a separate approval step.
- **D-44:** A plan returned by CCO/CFO/CEO creates a new plan version. A return before the Admin gate stays in the same version (still fully audited).

## 7. Recommended next steps (in order)

1. **Sign off D-01 and D-09** (and the D-15…D-44 items above). D-01 changes new-hire targets and D-09 decides whether you launch on provisional data, so settle both before launch.
2. **Enter hire dates** for the employees flagged `HIRE_DATE_INFERRED` (D-18), and review the 26 items in `migration-exceptions.md` (one "Left" employee still seated, vacant seats). Forecast quality depends on this.
3. **Continue the 2027 cycle you created:** review its configuration, begin setup, enter the company × channel matrix (reference targets + ASPs), then either load December data or accept provisional data, then launch.
4. **Salesperson logins** (½ day) before salespeople need access to "My targets".
5. **Configuration fields on screen** (1 day) if you want to change currency, tolerances or growth caps without the API before launch.
6. **Filling a planned hire** (1–2 days), needed once hires join during 2027.
7. **Notifications** (1–2 days) so approvers see when something is waiting for them.
8. **Merge `feature/stap-2027` into `main`** once you have signed off. The local production DB is already on 017, and the server needs `npm run backup` → `npm run migrate` → `npm run build` → restart (FINAL_REPORT §14).
