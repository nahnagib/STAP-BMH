# UX redesign — current pages → new home (Phase 0, 2026-12-01)

Spec: `docs/specs/ux-redesign.md`. The app has one Next.js route (`/`, `app/page.js`); every screen is a client
view key, and the cycle screens are tabs of `app/cycle/cycle-page.js`. All data comes from `/api/...`
(`app/api/[...path]/route.js` → `lib/api.mjs` → `lib/cycle/routes.mjs`).

## Current screens → new home

| Current (view / tab) | File | Who sees it today | New home |
|---|---|---|---|
| Sign in, change password | page.js, shell.js | everyone | unchanged |
| `cycle` › `dashboard` | cycle/reports-tabs.js (DashboardTab) | all except Salesperson | **Home** (field roles: next action + stepper); executives → **Explore** |
| `cycle` › stepper + next-step notice | cycle/cycle-page.js | all | **Home** stepper (shared Stepper component, slice 1) |
| `cycle` › `setup` + setup guide | cycle/setup-tab.js, setup-guide.js | Admin | **Setup wizard** steps 1, 2, 6 (slice 8) |
| `cycle` › `matrix` | cycle/matrix-tab.js | Admin, execs | Setup wizard step 3 (Admin); **Explore** top level (execs) |
| `cycle` › `workforce` | cycle/workforce-tab.js | Admin, Director | **My Team** (Director, slice 3); Admin: Setup › Advanced |
| `cycle` › `allocation` (+ planning-table) | cycle/allocation-tab.js, planning-table.js | all planners + execs | **Split Target** (slice 4); execs → Explore (read-only) |
| `cycle` › `reviews` (submit part) | cycle/reviews-tab.js | planners | **Submit** page (slice 5) |
| `cycle` › `reviews` (approve/return part) | cycle/reviews-tab.js | Director, Manager | **Reviews** (slice 6) |
| `cycle` › `reviews` (gate + executive steps) | cycle/reviews-tab.js | Admin, execs | **Control Tower** (Admin) / **Approve** (execs) (slice 7) |
| `cycle` › `monthly` | cycle/reports-tabs.js (MonthlyTab) | all except Salesperson | **Monthly Targets** (slice 9) |
| `cycle` › `mine` | cycle/reports-tabs.js (MineTab) | Salesperson | **My Target** (slice 9) |
| `cycle` › `audit` | cycle/reports-tabs.js (AuditTab) | Admin, Director, Manager, execs | **Audit** (Admin menu); field roles: removed from menu (still in API) |
| `teams` | teams-page.js | all except Salesperson | merged into **My Team** (Director) / Explore (execs); Admin › Advanced |
| `reports` (4 tabs) | reports-page.js | all except Salesperson | **Explore** (execs) and Admin › Data; field roles: removed from menu |
| `setup` › plans | plans-panel.js | Admin | Setup wizard step 1 + Advanced |
| `setup` › org, rules | org-panel.js | Admin | Setup › Advanced |
| `setup` › accounts | accounts-panel.js | Admin | **Users** |
| `setup` › import, history | import-panel.js, history-panel.js | Admin | **Data** (wizard step 2 links here) |
| `setup` › email | page.js (EmailStatus) | Admin | Setup › Advanced |
| `setup` › legacy, `planning`, `inbox` | page.js, planning-page.js, inbox-page.js, plan-send.js | Admin (via Legacy) | **removed** in slice 10 |
| `activity` | activity-page.js | Admin | **Audit** (with the cycle audit trail) |

## New navigation (spec table)
Director: Home · My Team · Split Target · Reviews · Monthly Targets — Manager: Home · Split Target · Reviews ·
Monthly Targets — Team Leader: Home · Split Target · Monthly Targets — Salesperson: My Target — CCO/CFO/CEO:
Approve · Explore — Admin: Setup · Control Tower · Data · Users · Audit. Not-yet-open steps are greyed with a reason.

## API the new pages reuse (no new formulas)
`GET /cycles/:id` (summary), `/scopes`, `/scopes/:node`, `/approvals` (inbox), `/gate`, `/workforce`, `/matrix`,
`/monthly`, `/mine`, `/dashboard`, `/readiness`, `/guide`; actions `scopes/:node/allocations|assist|acting|submit|approve`,
`/return`, `/gate` (POST), `/executive/approve`, `/workforce/*`, `/references`, `/launch`.
New in Part A: `GET /cycles/:id/scopes/:node/preflight` (shared submission check, structured problems).

## Existing building blocks
Number formatting `lib/format.mjs` (`Money` in app/ux.js, `Num` in cycle/common.js); i18n `lib/i18n/messages.mjs`
(`translate`) + `app/i18n.js` (context, toggle); stepper is inline `<ol className="stepper">` (cycle-page.js,
reviews-tab.js) → becomes a shared component in slice 1. Roles are spelled `Sales Manager`, `Team Leader`.

## Final status after slice 10 (2026-12-02, D-95)

| Old screen | Final status |
|---|---|
| `cycle` › `dashboard` (DashboardTab) | **merged**: field roles' Home (figures under the button); executives → Explore; Admin → **kept** under Data › Advanced "Plan figures" (KPIs and charts no new page shows yet) |
| `cycle` › stepper + next-step notice | **merged** into Home / the shared Stepper (field roles); Admin and executives keep the cycle status line + "What to do next" |
| `cycle` › `setup` (SetupTab) + setup guide (setup-guide.js) | **removed** → Setup wizard (begin setup, configuration form `Config`, provisional acceptance, readiness, launch) |
| `cycle` › `matrix` tab | **removed** as a tab → Setup wizard step 3 (Admin, same MatrixTab component); executives → Approve tiles + Explore |
| `cycle` › `workforce` (WorkforceTab) | Director → **My Team**; Admin → **kept** under Data › Advanced "Workforce details" (detailed per-person editing across every channel has no other Admin home) |
| `cycle` › `allocation` | field roles → **Split Target**; executives → Approve drill-down (read-only grid); Admin → **kept** under Data › Advanced "Splits by level" (open any level's split) |
| `cycle` › `reviews` (reviews-tab.js) | **removed**: Submit page (submit), Reviews (field approve/return), Control Tower (Admin gate pass + send back per line), Approve (executives approve/send back); approval timeline on Reviews/Submit; plan changes in Audit |
| `cycle` › `monthly` (MonthlyTab level table) | **removed** → Monthly Targets for every role; Admin (beside Control Tower) and executives (menu) get the whole group per company-channel + directors + everyone (`targets/group`, server scope `seesAll`) |
| `cycle` › `mine` | **merged** into My Target (slice 9) |
| `cycle` › `audit` (AuditTab) | **merged** into the Admin's Audit page (tab "Plan changes (audit trail)"); removed from field/executive tabs (API unchanged) |
| `teams` (teams-page.js) | **removed** as a view and from every menu; Admin → **kept** under Data › Advanced "Teams 2026" (2026 teams with leaders and targets; no new page lists them) |
| `reports` (4 tabs) | **Explore** (executives) and **Data › Reports** (Admin); removed for field roles |
| `setup` › plans | **merged** into Setup wizard step 1 (plans panel) |
| `setup` › org, rules, import, history, email | **Data** tabs (Organisation, Planning rules, Workbook import, Sales history, Email) |
| `setup` › accounts | **Users** (alone, no tab row) |
| `setup` › legacy (`planning`, `inbox`) | **kept** under Data › Advanced "Old 2027 cascade" / "Old approvals inbox" (deprecated D-21; read-only reference of the earlier cascade's data, nothing else shows it) |
| `activity` | **Audit** tab "Activity log" |

Menus (lib/ux/flow.mjs `menuFor`, tested in tests/ux-flow.test.mjs): Director Home · My Team · Split Target · Reviews ·
Monthly Targets — Senior Manager / Manager the same without My Team — Salesperson My Target — CCO/CFO/CEO Approve ·
Explore · Monthly Targets — Admin Setup · Control Tower (+ Monthly Targets tab) · Data (+ Advanced) · Users · Audit.
