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
