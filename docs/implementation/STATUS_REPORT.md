# Status report: allocation follow-up (29 Nov 2026)

- **Freedom to split (D-72):**
  - The 15 % justification rule is gone: a difference from the forecast never blocks Save or Submit.
  - Rows beyond +50 % / −30 % get an amber ⚠ with a tooltip; approvers see these rows in Reviews & approvals.
  - The only hard rule is Remaining = 0.
- **Over / under in words:** "Your plan is X LYD (p %) above your target. Reduce it by this amount to submit.", with **Scale all to fit target** and **Take the difference from / Put the difference on [row]**. Auto-fill reports how its total compares with the target.
- **Director sees teams only;** a team opens read-only.
- **Act as (D-73):** for a team with no manager / Team Leader, the nearest responsible superior presses "Act as manager (or Team Leader) for this team". A banner then shows "You are acting as …", with Back and Stop.
  - It is audited and ends when the slot is filled.
  - It is approved with the superior's own submission (D-43), so nobody approves their own work.
- **Database:** migration 019 (additive, reversible) applied after backup `STAP-main-2026-11-29T12-45-37-809Z.dump`. No saved plan values were changed.
- **Checks:** lint OK · build OK · `npm test` **191 / 191** · checked in Chrome (Admin, read-only).

---

# Status report: Target allocation redesign (29 Nov 2026)

- **New screen (D-71):**
  - full width, with a breadcrumb scope switcher;
  - Director pages show teams first; ▸ shows a team's salespeople read-only;
  - one labelled input per row, Value by default with Volume on request, at the scope's ASP;
  - thousands separators while typing;
  - a sticky live summary bar and a live Total row;
  - amber warnings (+50 % / −30 % vs forecast; a volume that looks like a value; a team over its target);
  - an Auto-fill menu with a preview before applying;
  - a Columns menu, a frozen name column and a sticky action bar (Cancel / Save draft / Submit);
  - English and Arabic.
- **Ahmed Alarfy:** the saved 1,700,000 is a **value in LYD** (volume 26,977.82 derived at ASP 63.01), +10.3 % vs his forecast. His team "مبيعات سوق مواد البناء" has 1,541,383.76 assigned, so it is **over-allocated by 158,616.24**. Not changed; the screen now flags it.
- **No saved data changed.**
- **Checks:** lint OK · build OK · `npm test` **189 / 189** (the smoke timing check failed once on the legacy `history/template` at 1,034 ms and passed on re-run) · checked in Chrome in English and Arabic.

---

# Status report: Admin setup UX for the real 2027 cycle (29 Nov 2026)

- **Why the history showed N/A:** the dashboard read Actual/YTD/Closed only from a stored forecast run, and none exists in Admin setup. The history itself was loaded and linked (29 of 29 cycle members). Now the dashboard reads it straight from the sales records until a forecast is run (D-69): Actual 2024 62,529,527.05 · Actual 2025 92,509,134.58 · 2026 YTD 116,418,988.07 · total **271,457,649.70 LYD**. Every remaining empty figure says why and what fills it.
- **Company names:** Tika and Majaal (D-70). The records were already right; the English label table was wrong. Fixed there, in the export and the test plan; Arabic تيكا / مجال. IDs and keys unchanged.
- **Setup checklist** on the Planning cycle page (Admin, Admin setup stage) with status, reason and Open button per step. Current state: history ✓, cycle setup ✓ (cutoff **1 Nov 2026**, to be set to 11 Dec), reference targets ✗ (4 of 4 empty), approvers ✗ (**no CFO and CEO login**), forecast optional, provisional not needed at the 1 Nov cutoff, launch blocked.
- **Sidebar:** the legacy cascade and inbox moved to Admin setup → Legacy tools.
- **No data changed** in this round (so no backup was needed); the audit trail is untouched.
- Checks: `npm run lint` OK (106 modules) · `npm run build` OK · **`npm test` 182 / 182** · main instance restarted on the new build (schema 018); dashboard, checklist and Accounts link checked in Chrome in English and Arabic.

---

# Status report: clean start (29 Nov 2026)

At your request (D-68), all planning data was deleted so the real 2027 plan can start from zero. Backup before: `C:\Users\Lenovo\AppData\Local\BMH\STAP\backups\STAP-main-2026-11-29T09-11-28-734Z.dump`.

- **Deleted:** the 2027 cycle and all its versions, the legacy 2027 cascade (12 revisions), the legacy prognosis, the audit trail and activity log. The test instance (http://127.0.0.1:4315, `stap_uat`) is stopped and its database dropped.
- **Kept:** the sales history (1 Jan 2024 – 1 Nov 2026, 29 salespeople, 271,457,649.70 LYD), the organisation (companies, channels, 22 teams, 42 employees, 40 seats, managers), the 8 logins and the historical 2025/2026 targets.
- **Now:** http://127.0.0.1:4310 → Planning cycle shows "No planning cycle exists yet" → **Create planning cycle**. Health: schema 018, newest build.
- The sections below describe the state before the clean start and are kept for history.

---

# Status report: final local run (29 Nov 2026)

Branch `feature/stap-2027` · management summary: `PROJECT_SUMMARY.md` (EN + AR) · decisions D-65…D-67.

| Step | Result |
|---|---|
| Git | Clean at the start (`bc26389`); nothing to commit. |
| Backup (main DB, before changes) | `C:\Users\Lenovo\AppData\Local\BMH\STAP\backups\STAP-main-2026-11-29T07-24-45-355Z.dump` (449,784 bytes). Docker Desktop was not running and was started. |
| Decisions applied | (a) cycle kept: Hussain.elkhateb soft-removed ("Left the company"), "Refresh names and inferred start dates" run for B2B (7 changes) and B2C (18), as the Admin through the audited workforce functions. 3 audit records, correlation `d1c0fb37-e400-4193-a1dd-086ee3bfb38a`. Cycle now 29 active + 1 removed; configuration and reference targets unchanged. Test instance starts at Admin setup (D-66). No growth cap (D-67). |
| Main instance | Restarted. `/api/health`: status ok, DB `stap`, schema **018** = expected, build `odyqyMeM58LjyY6XQNXZW` (no source file newer than it). |
| Test instance | `uat:copy -- --replace` (old copy backed up: `STAP-uat-2026-11-29T07-27-32-957Z.dump`), 13 test accounts recreated, started on :4315. HTTP sign-in OK for Admin, Director, Sales Manager, Team Leader, CCO, CFO, CEO, Salesperson. |
| Checks | `npm run lint` OK (105 modules) · `npm run build` OK · **`npm test`: 178 / 178 pass** (≈ 8.9 min); the smoke timing check passed on the first run. |
| Browser | Planning cycle page loads as Admin on both instances in English and Arabic (RTL). The sidebar stays English (legacy navigation, D-38). |

---

# Status report: test readiness for the 2027 cycle

Date: 2026-11-28 · Branch `feature/stap-2027` · Session brief: `../PROMPT_test-readiness.md` (7 tasks) · Details: `PROGRESS.md` ("Test readiness"), decisions D-50…D-64 in `DECISIONS.md`.

## 1. Where things are

| | |
|---|---|
| Main instance | http://127.0.0.1:4310 · DB `stap` · **schema 018** (migrated this session, additive). It still serves the build from before this session: restart it (`..\Stop STAP.cmd`, then `..\Start STAP.cmd`) to switch to the new build. |
| **Test instance (testers)** | **http://127.0.0.1:4315** · DB `stap_uat` (fresh copy of the main data, 12:12 UTC) · start/stop: `npm run uat:start` / `npm run uat:stop` · fresh copy: `npm run uat:copy -- --replace` |
| Backups | before any change: `…\BMH\STAP\backups\STAP-main-2026-11-28T09-59-18-160Z.dump`; before the import: `STAP-main-2026-11-28T10-19-21-398Z.dump`; earlier test-instance copy: `STAP-uat-2026-11-28T12-12-44-690Z.dump` |
| Tests | `npm run lint` OK (105 modules) · `npm run build` OK · **`npm test`: 178 tests, 178 pass** (final run). During the session the smoke timing check failed twice on legacy Excel endpoints (1,048 ms and 1,087 ms vs the 1,000 ms budget) and passed on re-run, as in Phase F; the budget was not changed. |

## 2. Import (task 1)
- Batch `91406b92-15e3-4487-9271-4efd29d0adf6` (roll back: `node scripts/local/with-env.mjs scripts/import-daily.mjs rollback <batch>`). Report: `IMPORT_REPORT.md` (on this PC; git-ignored because it holds real figures).
- 11,053 rows read → 11,026 imported, 27 zero/zero dropped. Flagged and kept: 41 positive value / negative volume, 1 negative value, 3 value without volume (volume = null, left out of ASP), 14 zero value with volume.
- 29 of 29 salespeople matched by key; 3 names shown in proper case (original spelling kept as alias).
- **Reconciliation to the cent:** 2024 62,529,527.05 · 2025 92,509,134.58 · 2026 (to 1 Nov) 116,418,988.07 · total **271,457,649.70** (per person and year too). Spot checks Samar Elarebi 2024 = 7,703,983.50 and Marwan Alabbar total = 63,362,247.86 both match.
- Against the earlier monthly history: 459 person-months identical, 14 differ before November (mainly Ibrahim Garguom +176…+4,101 in 7 months), 2024 is new. As you approved, all Nov-2026 monthly rows (10.02 M, whole month) were archived and replaced by 1 Nov only (747,124).
- Effective cutoff is now **1 Nov 2026** (was 30 Nov). D-09: Closed 2026 stays provisional, with 60 remaining days instead of 31. The 90-day lookback uses real daily sales (D-15 revised).

## 3. What else changed
- **Workforce (task 2):** Begin setup seeds the 29 salespeople of the daily file. A missing hire date becomes the first sale date, marked "inferred". Every person can be edited (grade incl. Lead, company, channel, team or manager, start date, Team Leader), soft-removed with a reason and restored, and people can be added. The Admin can do this for any channel and Directors for their own; the server enforces it and every change is audited.
- **Admin setup (task 3):** suggested configuration and suggested reference targets (Closed 2026 × (1 + growth %), Closed ASP), with Reset to suggested and Clear. Accepting or changing a suggestion is audited; nothing is official until saved.
- **UoM (task 4):** UNIT everywhere by business decision (D-59). No screen built; the mixed-unit guard stays.
- **Accounts (task 5):** Salesperson logins from the Accounts screen; 13 test accounts in the test instance (`TEST_ACCOUNTS.md`); `npm run test-accounts:disable`.
- **Final touches (task 6):** next-step banner per role, confirmations before submit / approve / return / gate / complete / remove / save, cutoff display fixed, a crash in the suggested-config panel fixed, number formatting and right-to-left fixes, 15 forecast flags translated, loading and empty states (list in `PROGRESS.md`).
- **Test plan (task 7):** `TEST_PLAN.md` (EN + AR, 48 cases in §29 order plus negative and history checks) and `TEST_PLAN.xlsx` (`npm run test-plan`).

## 4. Decisions needed from you
1. **The existing 2027 cycle.** At 10:09 UTC, before the import, the Admin account "Nahla" began setup and entered configuration and reference targets in the app. That seeding used the earlier rule: 30 people including **Hussain.elkhateb (Left)**, start dates inferred from the first month, and old name spellings. Your references are 60 M / 50 M / 50 M / 40 M (MAJAL B2B / B2C, TEKA B2B / B2C). I did not change it. Options: (a) keep it, remove Hussain and click "Refresh names and inferred start dates" per channel (D-63); or (b) let me reset it to Draft and seed again from the daily file. Either change needs your yes.
2. The test instance is a copy of that same cycle, so testers start at Admin setup. Should the test instance instead start from Draft?
3. The ⚑ sign-offs are still open: D-01 and D-09 (now with a 1 Nov cutoff and 60 remaining days), plus D-15 (revised), D-17, D-18 (revised), D-41, D-43, D-44 and the new D-51…D-58.
4. Forecasts from the daily history show strong growth for some people. For example, Abdelraheam Benkhayal sold 15.1 M in 2026 up to 1 Nov against 9.6 M in all of 2025. CAGR applies this mechanically and flags `EXTREME_GROWTH`; there is no cap by default (D-07). Do you want a growth cap for 2027?

---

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
| Configuration fields still API-only | Currency, tolerance, reference years, cutoff and growth % are now on screen. Still API-only: growth floor/cap and the D-12/D-37 switches. | ½ day |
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
