# Progress

> **Resume after power loss (2026-12-01):** lint OK (120 modules) · `npm test` 236/236 pass (incl. the uncommitted slice-4 WIP) · build OK.
> Docker Desktop had to be restarted; the suite was slow (47 min) because each DB test file waited 30 s for the idle pool — `allowExitOnIdle` added (lib/db.mjs).
> Step 1 of `docs/specs/finish-stap.md` was already done (D-87, f429907); slice 4 WIP (send-to-team, balance bars) kept and continued.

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

## Phase B — Calculations ✅ (commit `feat(stap): phase B`)
- [x] `lib/engine/calc.mjs` — Value/Volume/ASP triple with typed/derived tracking, weighted aggregation, units of measure, variance
- [x] `lib/engine/seasonality.mjs` — Dec index, daily-rate monthly indices, fallback chain (company-channel → channel → company → group → neutral), normalized weights
- [x] `lib/engine/forecast.mjs` — Closed 2026 (lookback 60/90, employment clipping, monthly-grain proration D-15, D-09 provisional), classification (D-24), CAGR (2024/2025 base, D-05/D-06/D-25, D-07 flags/caps), CMGR (normalization, deseasonalization, D-26 fallback), effective months (both D-01 policies), strength score, new-hire share per cell (D-04, surplus, unresolved gap)
- [x] `lib/engine/monthly-distribution.mjs` — index × eligible days, largest remainder (D-16)
- [x] `lib/cycle/forecasts.mjs` — immutable runs + lines + per-cell summaries + seasonality_profile rows, input hash; API `POST /cycles/:id/forecasts/run`, `GET /cycles/:id/forecasts[/:member]` (scoped, D-37)
- [x] Migration 017 (`cycle_forecast_run.cells`) + down script
- [x] `lib/errors.mjs` (AppError/fail without DB, re-exported by db.mjs)
- [x] Tests: `engine-calculations.test.mjs` (every worked example of §8, §10.1, §11, §12.1–12.3, §21 + edge cases), `cycle-forecast.test.mjs`
- Verified: lint OK, build OK, 129/129 tests
- Decision added: D-41 forecast volume = forecast value ÷ Closed 2026 ASP (ASP held constant); D-42 a person's history follows the person across teams.

## Phase C — Planning & allocation ✅ (commit `feat(stap): phase C`)
- [x] `lib/engine/reconcile.mjs` — company × channel matrix checks (incl. independent totals, units), Balance Bar, exact proportional split
- [x] `lib/cycle/setup.mjs` — reference targets (Value + ASP → Volume), matrix, readiness (data/D-09, config, targets, ASPs, matrix, seasonality, directors, executives/D-12, organisation), provisional acceptance, launch (freeze v1, director workspaces)
- [x] `lib/cycle/workforce.mjs` — directors: planned hires, teams, TL assignment (existing employee in the team), reassignment, gate (unassigned, incomplete hires, TL eligibility, duplicates, reporting lines, unresolved categories, target dates), forecast run fixed on the plan version when every director completed, audited reopen with invalidation
- [x] `lib/cycle/workflow.mjs` — validated scope / approval transitions, D-14 invalidation above a change
- [x] `lib/cycle/allocation.mjs` — six-column table per company-channel cell (actual 2024/2025, YTD, Closed, Forecast, Plan; Value/Volume/ASP weighted), allocation authority (incl. TL-less teams), save with validation, justification threshold, invalidation of changed children, READY_FOR_SUBMISSION when every cell balances, assist previews (use/proportional forecast, history, equal, reset, clear), my scopes
- [x] UI (bilingual AR/EN, RTL): `app/i18n.js`, `lib/i18n/messages.mjs`, `app/cycle/*` (cycle page with role tabs + stepper, setup/launch, matrix, workforce, allocation, planning table with Balance Bar, expandable rows, modes, search/filter/sort, CSV export, assist preview/confirm, View calculation panel, unsaved indicator). Navigation: Planning cycle is home for every role; legacy cascade Admin-only (D-21).
- [x] Tests: `cycle-allocation.test.mjs`, `i18n.test.mjs`
- [x] Visual check in Chrome against a test-DB world (EN and AR/RTL): workforce and allocation render with real numbers.

## Phase D — Workflow & governance ✅ (commit `feat(stap): phase D`)
- [x] `lib/cycle/approvals.mjs` — submit (owner, reconciled cells, mandatory allocations, justifications, approved children, current version; TL-less teams auto-approved D-43), approve (next authority only, D-12 own-submission block, stale data hash), return (any approver, comment required, D-14 routing + invalidation, revision request, new plan version after the Admin gate D-44), Admin technical gate (channel plans, approvals, employee-level reconciliation per cell, completeness, workforce, integrity, open revisions, blocking warnings), CCO → CFO → CEO strictly in order with D-12 checks, idempotency keys, inbox / timeline / versions
- [x] `lib/cycle/finalize.mjs` — CEO approval: validate prior approvals + hash → FINALIZING → monthly targets (index × eligible days, largest remainder, D-01 target start) → verify months = annual → lock scopes → FINAL snapshot → FINALIZED; any failure rolls back (D-46)
- [x] UI: `app/cycle/reviews-tab.js` (my scopes + submit, waiting approvals, return form, Admin gate, executive step with confirmation, revision requests, timeline, versions); AR/EN keys
- [x] Tests: `cycle-workflow.test.mjs` (spec §29 E2E steps 15–30 on the fixture organisation)

## Phase E — Finalization & reporting ✅ (commit `feat(stap): phase E`)
- [x] Finalization, monthly distribution and locking: implemented with the CEO approval in Phase D (`lib/cycle/finalize.mjs`, D-46)
- [x] `lib/cycle/reports.mjs` — monthly targets at employee / team / manager / director / company / channel / group level (all aggregated from employee rows, scoped), Excel export (exceljs), dashboard KPIs and chart series (§24), audit trail with filters (user, action, entity, date range, version, company, channel) and scope, a salesperson's own targets (forecast only when D-37 allows)
- [x] UI: `app/cycle/reports-tabs.js` — dashboard (KPI cards; history vs forecast vs plan, company, channel, category, grade, approved monthly distribution, recruitment timeline), monthly targets with level selector + Excel export, audit trail with filters and before/after JSON, My targets; role tabs per §23
- [x] Tests: `cycle-reports.test.mjs` (every level sums to the group total month by month, scope incl. salesperson, KPIs, audit filters/scope, export)

## Phase F — QA ✅ (commit `feat(stap): phase F`)
- [x] `tests/cycle-security.test.mjs` — every §27 rule at the API: workforce gate bypass, out-of-scope reads (channel, sibling, upward), editing another owner's allocation, non-child targets, injected / conflicting values and client totals (server recomputes; found and fixed: a conflicting Volume was silently dropped instead of rejected), stale writes, skipped stages, approval outside responsibility, D-12 with one person holding CCO + CFO, approved / finalized immutability, audit immutability, CSRF
- [x] E2E acceptance scenario (§29 steps 1–30): `cycle-allocation` (1–14) + `cycle-workflow` (15–30) + `cycle-reports`
- [x] Smoke test extended to every planning-cycle page per role (built app over HTTP)
- [x] Migration validation on a copy of production: no legacy row changed, down/up clean, real-org seeding → `migration-exceptions.md`
- [x] `FINAL_REPORT.md`
- Final run: lint OK, build OK, **160 tests, 159 pass**. The failing one is the smoke timing budget on two legacy Excel endpoints (~1.2–1.6 s vs 1 s), reproduced with the Phase E smoke files (which passed earlier), so it is machine load, not a regression. The budget was not changed. Details in FINAL_REPORT §11.

## Next steps (open items for a later session)
1. Re-run `npm test -- smoke` on an idle machine (see above).
2. Business sign-off of the ⚑ decisions (FINAL_REPORT §10).
3. Gaps listed in FINAL_REPORT §13: filling a planned hire, Salesperson logins in the accounts screen, configuration fields still API-only, unit-of-measure screen, cycle notifications.
4. Start STAP to migrate production to 017 (validated on a copy), then create the 2027 cycle in the app.

## Test readiness (session 2026-11-28, `../PROMPT_test-readiness.md`)
Backups before data changes: `C:\Users\Lenovo\AppData\Local\BMH\STAP\backups\STAP-main-2026-11-28T09-59-18-160Z.dump` (start), `…T10-19-21-398Z.dump` (before the import).

### 1. Sales history import ✅
- [x] Migration 018 (daily table, aliases, archive, ASP basis, soft removal fields, test-account flag) + down script; up → down → up on the test DB; main DB at 018
- [x] `lib/daily-history.mjs` (parse, clean D-51, match D-50, team D-52, preview/compare, commit D-53, rollback), `lib/daily-report.mjs`, `scripts/import-daily.mjs` (`npm run local:import-daily -- preview|commit|rollback|report`)
- [x] Engine: real-day lookback (D-15 revised), ASP basis (D-51), per-month projection in CMGR (D-54); cutoff from covered days (D-23 revised)
- [x] Comparison shown to the user, default approved; committed batch `91406b92-15e3-4487-9271-4efd29d0adf6` (11,026 days, 645 months derived, 520 archived)
- [x] `IMPORT_REPORT.md`: every year reconciles to the cent (271,457,649.70)
- [x] Tests: `tests/daily-history.test.mjs`

### 2. Workforce defaults ✅
- [x] Begin setup seeds the 29 salespeople of the daily history (D-56); employment start = first sale when no hire date, marked inferred (D-18 revised)
- [x] API: `workforce/members` (add existing), `members/:id` (edit grade, start, company, channel, reporting line), `members/:id/remove|restore`; Admin for any channel, Directors own channel (D-57); audited
- [x] Workforce screen: edit row (grade incl. Lead, employment date with "inferred" chip, channel for the Admin, reporting line, company, Team Leader checkbox), remove with reason + confirmation, removed list with Restore, add existing employee, read-only reasons, next-step hint, inline confirmation before completing
- [x] Tests: `tests/cycle-workforce-edit.test.mjs`, seeding test in `tests/daily-history.test.mjs`

### 3. Admin setup defaults ✅
- [x] `suggestedConfig`/`compareToSuggested` (config), `suggestReference` (engine), `closedByCell` (forecasts), `GET /cycles/:id/suggestions?growth=` (Admin only, read-only), audited accept/change on config and reference saves (D-58); historical cutoff editable before launch; new config field `referenceGrowthPct`
- [x] Cycle setup: every field shows its suggestion ("Suggested" chip or "Suggested: x"), Reset to suggested, Accept suggested configuration, unsaved marker
- [x] Matrix: growth % on screen, pre-filled suggestions on an empty matrix, "Suggested" chip per cell, Closed 2026 and ASP per cell, Reset to suggested, Clear, suggested group total + reconciliation, confirmation before saving
- [x] Tests: `tests/cycle-suggestions.test.mjs`

### 4. Unit of measure ✅
- [x] D-59 recorded (UNIT everywhere by business decision; guard kept); removed from the open items in STATUS_REPORT.md; no screen built

### 5. Management test accounts ✅
- [x] Accounts screen: "Add Salesperson login" (`POST /accounts {role:'Salesperson'}`, `GET /accounts/salesperson-candidates`), D-61
- [x] `scripts/test-accounts.mjs` (`npm run test-accounts:create`, `npm run test-accounts:disable`), D-60; password only from `STAP_TEST_PASSWORD` (13 characters: passes the 12–256 policy)
- [x] Created 13 accounts in the test instance; sign-in verified over HTTP; `TEST_ACCOUNTS.md` (no passwords)
- [x] Test instance brought forward from task 7: `npm run uat:copy|start|stop|status` (`scripts/local/uat.mjs`, port 4315, DB `stap_uat`, own session cookie `STAP_COOKIE_NAME`)
- [x] Tests: `tests/test-accounts.test.mjs`
- Note: the main 2027 cycle was moved to Admin setup by the Admin account ("Nahla") at 10:09 UTC through the app (seeded by the earlier seat rule: 30 people incl. Hussain.elkhateb, who has left; reference targets entered). Left unchanged, as asked.

### 6. Final touches ✅
Walked through on the test instance (http://127.0.0.1:4315) as Admin, B2C Director, Sales Manager and Salesperson, in English and Arabic (RTL), with the copied cycle taken from Admin setup to target allocation. Changed:
- **Next step for every role:** a "What to do next" banner under the stepper, by role and cycle status (Admin per stage, Director in workforce planning, scope owners in allocation/review, the executive whose turn it is, "nothing to do — the cycle is at …" otherwise, final plan / My targets); the stepper marks the current step (`aria-current`).
- **Confirmations:** submit, scope approve, return (after the comment), pass the Admin gate, complete workforce planning, remove a person, cancel a hire, save reference targets — all inline (no browser dialogs); CEO approval keeps its dialog. Success messages say what happened (Submitted / Approved / Returned).
- **Bugs fixed:** the cycle header showed the effective cutoff stored at Begin setup (30 Nov) instead of the live one (1 Nov) — now the stored date is shown only after provisional data was accepted (D-09); the suggested-configuration panel crashed (`referenceYears.join`).
- **Formatting:** matrix inputs show plain numbers (no `.000000`); numbers, dates and years stay left-to-right inside Arabic pages; grades translated.
- **Translations:** 15 forecast flags that showed raw codes, revision statuses, every new screen string (EN + AR; `tests/i18n.test.mjs` checks both sets match). Static check: no missing key and no hard-coded English text in `app/cycle/*`.
- **Empty / loading states:** workforce, matrix and reviews show "Loading…" instead of a blank area; empty tables say so; read-only workforce explains why (completed / not your channel / wrong stage).
- **Inferred start dates:** the hint says where the date came from (first sale vs first seat/sales month); new Admin action "Refresh names and inferred start dates from the employee records" (per channel, audited, never touches entered dates).
- **Test instance:** serves the newest build (`STAP_SERVE_NEWEST`); own session cookie so signing in there never signs you out of the main instance.
- Known, not changed (out of scope): messages generated by the server (readiness details, validation errors) are English inside the Arabic UI; the legacy screens stay English (D-38).

### 7. Test plan and test environment ✅
- [x] Test instance: `npm run uat:copy [-- --replace]`, `uat:start`, `uat:stop`, `uat:status` → http://127.0.0.1:4315, DB `stap_uat` (D-64); refreshed from the main data at the end of the session, test accounts recreated
- [x] `TEST_PLAN.md` (English + Arabic, 48 cases: §29 steps 1–30, negative checks N-01…N-05, history spot checks H-01…H-04) and `TEST_PLAN.xlsx` (EN + AR sheets, Pass/Fail list, summary) from one source: `npm run test-plan` (`scripts/make-test-plan.mjs`; the .xlsx is git-ignored like every workbook)
- [x] Final: lint, build, `npm test` — see STATUS_REPORT.md

## Final local run (2026-11-29) ✅
- [x] Backup `STAP-main-2026-11-29T07-24-45-355Z.dump`; D-65 applied (cycle kept, Hussain.elkhateb removed "Left the company", refresh for B2B and B2C, audited), D-66 (test instance at Admin setup) and D-67 (no growth cap) recorded
- [x] Main instance restarted on the newest build, schema 018; test instance refreshed from the main data, test accounts recreated, HTTP sign-in OK for all 8 roles
- [x] lint OK, build OK, `npm test` 178/178; Planning cycle page checked in EN and AR on both instances
- [x] `PROJECT_SUMMARY.md` (management summary EN + AR); STATUS_REPORT.md updated

## Clean start (2026-11-29) ✅
- [x] D-68: every plan (2027 cycle + versions, legacy cascade + 12 revisions, legacy prognosis), the audit trail and the activity log deleted; sales history, organisation, logins and 2025/2026 targets kept; test instance stopped and `stap_uat` dropped. Backup `STAP-main-2026-11-29T09-11-28-734Z.dump`.
- Next: Admin creates the 2027 cycle in the app (Planning cycle → Create planning cycle). To recreate the test instance later: `npm run uat:copy`, `npm run test-accounts:create`, `npm run uat:start`.

## Admin setup UX for the real cycle (2026-11-29) ✅
- [x] D-69: dashboard shows history from the sales records before any forecast run (`forecasts.mjs#historyLines`, same engine functions), reasons + actions for every empty figure, company/channel charts pick the best series; Admin setup checklist (`GET /cycles/:id/guide`, `app/cycle/setup-guide.js`); legacy cascade/inbox moved to Admin setup → Legacy tools
- [x] D-70: Tika / Majaal labels (EN), export uses the company record name, test plan regenerated; test that labels equal the records
- [x] Fixed: reference-years field split on the letter "s"; grade names untranslated in the dashboard chart
- [x] Tests: `tests/cycle-setup-guide.test.mjs` (4); lint, build, `npm test` 182/182; checked in Chrome (EN + AR)
- Real cycle `81aa7ba6…` at Admin setup: still needs cutoff 11 Dec, reference targets, CFO and CEO logins, provisional acceptance, launch (steps in STATUS_REPORT / summary)

## Target allocation redesign (2026-11-29) ✅ (D-71)
Layout approved by the user (mockups A/B/C): read-only inline children, scope ASP only, warnings +50 % / −30 %.
- [x] Engine `planFromInput`, `planWarnings` (lib/engine/calc.mjs); config `planWarning` (+ `planWarningOf`); save accepts `{volume}` at the scope ASP (audit `typed`); scopeTable returns path, summary, scopeAsp, planWarning, noTarget, tolerance, per-row isScope/people/childBalance/warnings
- [x] UI rewritten: `app/cycle/planning-table.js`, `allocation-tab.js` (no left column, top-scope switcher); CSS in cycle.css; EN/AR texts
- [x] Tests: `tests/cycle-allocation-ux.test.mjs` (7); full suite 189/189 (smoke timing re-run once: history/template 1,034 ms, then passed); lint, build; checked in Chrome EN + AR at 1920 px (Admin, read-only)
- Data: Ahmed Alarfy's 1,700,000 is a VALUE (LYD; volume 26,977.82 derived at ASP 63.01), not volume. His team "مبيعات سوق مواد البناء" is assigned 1,541,383.76 → over-allocated by 158,616.24 (now flagged on screen). Not changed (user to fix).

## Allocation follow-up: freedom to split, teams only, act as (2026-11-29) ✅ (D-72, D-73)
- [x] D-72: justification rule dropped (save + submit); flags only (+50 %/−30 %), optional comment; approvers see flagged rows (inbox `flags`); spec §16/§17 updated
- [x] Allocation page lists direct children only (no inline people); plain-words gap line + Scale all to fit / Take the difference from; Auto-fill says how its total compares; progress bar coloured (green full, amber over); Status column = scope status + who splits
- [x] D-73: migration 019 `acting_assignment` (+ down, tested up→down→up on stap_test; applied to stap after backup `STAP-main-2026-11-29T12-45-37-809Z.dump`); POST `scopes/:id/acting` start/stop, audited; `canAllocate` requires an open acting period for an empty slot; ends on Team Leader assignment
- [x] Tests: cycle-allocation-ux (9), updated cycle-allocation / cycle-workflow / cycle-world for the new rules; npm test 191/191
- Note: B2B managers' teams have no Team Leader either: managers now press "Act as Team Leader" per team before splitting people.

## Submit reasons (2026-11-29) ✅ (D-74)
- [x] `submitBlockers` (approvals.mjs): all reasons with figures; same list on the page (`scopeTable.submit.blockers`) and in a refused submit (message names the reasons)
- [x] Allocation page: "Before you can submit (n)" checklist with fixes; reasons inside acting teams grouped per team; Submit disabled with tooltip
- [x] Test added (cycle-allocation-ux, 10 tests); npm test 192/192
- Live (B2C Director, 29 Nov): 19 reasons — people not split in 8 leaderless teams (act as manager), فريق معرض طبرق 43,275.76 over, Samar's team not submitted/approved

## Value-only rule, top-down flow, Admin manages every account (2026-11-30) ✅ (D-75, D-76, D-77)
- [x] D-75: `balance().ok` = value only (`volumeFlag`); `absorbLeftover` (engine) + `absorbInCell` on save and submit (limit `config.tolerance.absorb`, default 1 LYD, fallback for saved cycles); `submitFlags` ("Things to check"); gap bar hidden when nothing is left to split
- [x] D-76: `scopeHash` = own split; no CHILD_NOT_APPROVED; acting levels submitted on their own (AUTO_APPROVE); returns and target changes do not reopen the split above (`invalidateAbove upward:false`); Admin review when every director submitted and every level approved; `steps` on the scope page ("1. Split to teams ✓ → 2. Teams split to people (n of m)")
- [x] D-77: `lib/people-admin.mjs` (options, add role with scope, replace, change scope, remove role; open cycles follow; audited + activity log); Accounts screen forms and dialog
- [x] Tests: new `tests/cycle-topdown.test.mjs` (7); cycle-workflow / cycle-reports / cycle-security / cycle-allocation-ux updated to the top-down flow (`submitLeaderless` helper)
- Data: no data changed (no migration; no plan value touched, Ahmed Alarfy's 1,700,000 unchanged)
- Waiting for the user: mockup of the Director and Team pages (item 4 of the 2026-11-30 feedback) before the UI simplification is coded. The accounts screen strings are English-only like the rest of that panel (rule 13 gap, open).

## Simpler allocation page, bilingual Accounts, audit never deleted (2026-11-30) ✅ (D-78, D-79)
- [x] D-78: one back link + scope selector, one title/chip/what-to-do line, default columns + Flag column with reasons on hover, row status + "Act as" button, "Approved automatically (acted by Director)" (page, row, Reviews timeline), Scale all to fit previews first, other-script names isolated in every translation; Accounts EN/AR (`acc.*`)
- [x] Checked in Chrome on the test instance (stap_uat copy, test logins): Director, team, acting, flag hover, Scale preview, auto-approval, Accounts + Replace dialog, Arabic; fixes applied (name alignment, step wording/count, duplicate back link, read-only/approved texts, unsaved gap listed as blocker, Accounts padding)
- [x] D-79 recorded: audit never deleted from now on
- [x] npm test 200/200 (smoke after rebuild); build OK
- Before go-live (not done, user to decide): reset test entries in the real 2027 cycle — 51 allocations, 20 scope states, 12 open acting periods (no approvals, no revisions); audit (84 events) stays (D-79). The test instance (stap_uat, port 4315, test logins) is running; `npm run test-accounts:disable` / `uat:stop` when done.
- Open: Admin setup page chrome and server messages (account scope texts, Admin setup tabs) are still English only.

## Plans with a period, Admin plan management, go-live prep (2026-11-30) ✅ (D-80, D-81, D-82)
- [x] D-81: Admin setup chrome and account scopes in Arabic
- [x] D-82: migration 020; engine follows the plan period; Admin setup → Plans (list, new, cutoff/reference edit until submission, reset/archive/unarchive/delete with preview + confirm, delete with typed name + backup); archived = read-only + hidden; tests `tests/cycle-plans.test.mjs` (6); npm test 206/206; checked on 4315 (EN + AR): plans list, reset/delete previews, H1/H2 creation, overlap refused, "Actual H1 2026" labels
- [x] Found and fixed: a reset removed the directors' assigned targets (REFERENCE allocations) — reset (app and script) keeps them; reference edits after launch update them
- [x] Test accounts disabled on 4315 (13); main has none
- [x] feature/stap-2027 merged into main (fast-forward, local)
- Waiting for the user: "yes" to delete the test plan "2027" on 4310 (preview given); then the real plan(s): period(s), cutoff 11 Dec 2026, reference targets. Team Leaders: Directors/Managers use "Act as" for now.

## Next steps (open items)
Go-live checklist in `PROJECT_SUMMARY.md` §7: sign-offs (⚑) → run the test plan → fix findings → December data after 11 Dec, or accept provisional → launch the cycle → `npm run test-accounts:disable` → merge to `main` and deploy. Still open from FINAL_REPORT §13: cycle notifications, filling a planned hire, server messages and legacy screens in Arabic.

## UX redesign — Phase 0 + Part A: submission gate (2026-12-01) ✅ (D-83)
- [x] Phase 0: `ux-redesign-map.md` (every current screen → new home). Part A: shared `validateScopeForSubmission` (lib/cycle/submission.mjs) on every submit and at the Admin gate; target-not-published lock (409 on /workforce, /scopes; `targetPublished` in the summary); children before parent; reference change → new frozen version + director returned; submit needs plan + reference version; problems in EN/AR
- [x] `tests/cycle-submit-gate.test.mjs` (7, all fail on the old code); older tests moved to the new order (teams → managers → director); npm test 213/213, lint, build OK
- Not yet done: the UI shows the new reasons as text in the existing allocation page only (new pages come in Part B). Production DB untouched (no migration).
- Next: Part B slice 1 — shared layout, role navigation, number formatting, Stepper component (`docs/specs/ux-redesign.md` §Part B).

## UX redesign — slice 1: layout, role menus, numbers, stepper (2026-12-01) ✅ (D-84)
- [x] `lib/ux/flow.mjs` (menuFor, stepperFor), `app/stepper.js` + `app/flow.css`, greyed menu items with reasons (shell), page.js driven by the role menu, cycle page controlled by it; `lydPlain` one formatter; summary `hasReviews`, `workforceDone`
- [x] `tests/ux-flow.test.mjs` (8); npm test 222/222; lint, build OK; screenshots `docs/implementation/screenshots/s1-*` (EN/AR, 1440/900, Director/Manager/Admin) checked and fixed
- Open: Home still shows the old dashboard under the stepper (slice 2); Explore = Reports page until slice 7.
- Next: slice 2 — Home + waiting screen.

## UX redesign — slice 2: Home + waiting screen (2026-12-01) ✅ (D-85)
- [x] `lib/cycle/home.mjs` (GET home, POST remind, launch notification), `homeFor`/`daysSince` in `lib/ux/flow.mjs`, `app/cycle/home-tab.js`; cycle page shows only the waiting screen before publication; config `reminderCooldownHours`
- [x] Tests `tests/cycle-home.test.mjs` (4) + home states in `tests/ux-flow.test.mjs`; full suite 226/227 — the page smoke test misses its 1-second budget on two Admin downloads not touched here (history/template ~1.01 s, activity/export ~1.02–1.06 s, machine busy with two servers); lint and build OK
- [x] Screenshots `s2-waiting-*`, `s2-home-*` (UAT 4315: plan "2027 H1" launched there with the suggested references for the screenshots; test accounts re-created there)
- Next: slice 3 — My Team.

## UX redesign — slice 3: My Team (2026-12-01) ✅ (D-86)
- [x] `app/cycle/team-tab.js` (Director's My Team: grouped people, badges, side-panel actions, checklist with filter, "My team is ready"); `checklistOf` in `lib/cycle/workforce.mjs` on GET workforce and in the gate's 422
- [x] Tests `tests/cycle-team.test.mjs` (4); full suite 230/231 — only the smoke test's 1-second budget on the untouched Admin activity export (1013 ms) fails; lint and build OK
- [x] Screenshots `s3-team-*` (B2C and B2B directors, EN/AR, 1440/900) and `s2-home-director-*` retaken with the channel name; test accounts on 4315 disabled again. UAT plan "2027 H1" stays launched (workforce planning) for testers.
- Next: slice 4 — Split Target.

## Review fixes + download speed (2026-12-01) ✅ (D-87)
- [x] History template and activity export sped up (budget stays 1 s); Home target figures, step 1 done only with figures, "waiting for <name>", manager Reviews greyed; compact My Team rows with "⋯" menu, collapsible groups, strength in the edit panel; no "What to do next" bar for field roles
- [x] npm test 232/232 (smoke included); build OK; s2/s3 screenshots retaken (waiting-screen shots still show the older title)

## finish-stap Step 2 — Rename the ranks ✅ (commit d962de2, D-89)
- Done: labels only — Mid → Executive Sales, Senior → Senior / Assistant, Team Leader → Manager, Sales Manager → Senior Manager (EN + AR); one map (grade.* / acc.role.* + gradeLabel/roleLabel) in menus, badges, user chip, accounts, audit/activity (incl. Excel), legacy Admin pages, server messages. No migration.
- Verified: lint OK · `npm test` 236/236 (incl. new tests/rank-labels.test.mjs) · build OK.
- Next: slice 4 Split Target in Excel style (finish-stap Step 3); the WIP is back as uncommitted changes.
- Open: business to confirm the Arabic labels (تنفيذي مبيعات · أول / مساعد · مدير · مدير أول); legacy Lead grade keeps "Lead"/"قيادي".

## UX redesign — slice 4: Split Target in the Excel style (2026-12-02) ✅ (commit 6b81509, D-88)
- Done: workbook-style page (info block, seasonality, balance bars, 12-column grid, monthly split, Excel keys/paste/undo, filters, Fill for me, autosave, Send to my team); server `lib/cycle/split.mjs` (seasonality + months from the distribution engine, Excel export); Submit check `REASON_MISSING` (config `farReasonRequired`).
- Verified: lint OK · `npm test` 244/244 · build OK · screenshots `s4-split-director-*` (EN/AR 1440/900) and `s4-split-seniormanager-*` on UAT 4315 (Mohamed's MAJAL-B2C split left over-allocated there for testers); test accounts on 4315 disabled again.
- Next: slice 5 — Submit (pre-flight checklist page; move Submit off the split page).
- Open: business to confirm a reason is required again for far rows (D-88 partly reverses D-72; switch `farReasonRequired`); "no target" text for a Senior Manager names the Admin when the director is outside their view (pre-existing).

## UX redesign — slice 5: Submit page (2026-12-02) ✅ (commit 315e97f, D-90)
- Done: Submit page for Director / Senior Manager / Manager (`app/cycle/submit-tab.js`) from `GET scopes/:node/preflight` (`lib/cycle/preflight.mjs` = the shared submit check + where to fix each problem); team item with names, Fix-it deep links (Split row / My Team person / Reviews), disabled button with reason, confirmation naming the reviewer; Submit removed from Split ("Next: Submit"); stepper Submit step + Home button.
- Verified: lint OK · `npm test` 249/249 (smoke re-run after the final build) · build OK · screenshots `s5-submit-director-*` (EN/AR 1440/900) on UAT 4315; test accounts disabled again.
- Next: slice 6 — Reviews (problems-first review page).
- Open: the "team" item is blocking (D-83 rule, not new); the stepper still labels Submit "Locked" while Split is current even though the page opens (reason shown).

## UX redesign — slice 6: Reviews, problems first (2026-12-02) ✅ (commit 788da61, D-91)
- Done: `GET reviews` / `GET reviews/:node` (`lib/cycle/review.mjs`: shared submit check + changed-since-submit = red, far-from-forecast rows = amber, comparison per company-channel); `app/cycle/review-page.js` (list with problem counts, banner, comparison, Split grid read-only via `PlanningTable readOnly/marks/hideHead`, Problems filter, Excel export, Approve / Send back dialog pre-filled); approve/return take the scope `version` (409 when stale); `?review=` deep link + Submit "Review it"; stepper Submit = "Open" while splitting.
- Verified: lint OK · build OK · `npm test` 252/252 (new tests/cycle-reviews.test.mjs + review states in ux-flow) · screenshots `s6-reviews-list-*`, `s6-reviews-page-*` (EN/AR 1440/900) on UAT 4315.
- UAT data (stap_uat only): Mustapha split B2B to the managers; Marwan (and Muhaned's leaderless team, acting) split; Marwan's plan SUBMITTED, waiting for Mustapha's review; Muhaned's left READY with a people-total gap. Test accounts disabled again.
- Next: slice 7 — Executive Approve + Admin Control Tower. Open: Admin/executives still use the older Reviews view (slice 7).

## UX redesign — slice 7: executive Approve + Admin Control Tower (2026-12-02) ✅ (commit b0d8ea3, D-92)
- Done: `lib/cycle/tower.mjs` (`GET approve` for the executives and the Admin, `GET tower` for the Admin only): problems at the level where they are made, with owner and path; company × channel tiles; CCO → CFO → CEO line. Pages `app/cycle/approve-page.js` (tiles → drill down → "Send back to <owner>", read-only grid, Approve) and `app/cycle/tower-page.js` (gate panel with formatted numbers, difference, owner and send back per line, also used in the older Reviews view; step and time on it per person; problems by owner). Approval timeline back on Reviews and Submit.
- Verified: lint OK · build OK · `npm test` 256/256 (new tests/cycle-approve-tower.test.mjs; /approve and /tower added to the smoke run) · screenshots `s7-approve-*` and `s7-tower-*` (EN/AR, 1440/900) on UAT 4315. UAT data was not changed: the plan is still in ORGANIZATIONAL_REVIEW, so the screenshots show red tiles and a closed gate. Test accounts were disabled again.
- Next: slice 8, the Admin setup wizard.
- Open: the executives' "my turn / all green" state has tests but no screenshot (it needs the UAT plan pushed through the gate). Problems by owner can be long when many child plans have no target yet.

## UX redesign — slice 8: Admin setup wizard (2026-12-02) ✅ (commit 9120c7b, D-93)
- Done: Admin "Setup" → `app/cycle/setup-wizard.js` (settings → history → references & ASP with live server totals `POST references/preview` → seasonality → directors & executives → review & launch); states from GET guide via pure `wizardFor` (lib/ux/flow.mjs); matrix input digit-drop bug fixed (`decimalInput`).
- Verified: lint OK · build OK · `npm test` 265/265 (new tests/cycle-setup-wizard.test.mjs: wizard states, preview, launch-only freeze, new version after launch) · screenshots `s8-wizard-references-*`, `s8-wizard-launch-*`, `s8-wizard-launched-*` (EN/AR, 1440/900) on UAT 4315.
- UAT data (stap_uat only): the existing draft plan "2027 H2" (Jul–Dec) was moved to Admin setup (Begin setup) to show the not-launched wizard; "2027 H1" untouched. Test accounts disabled again.
- Next: slice 9 — Monthly / My Target. Open: check whether live references saved from a suggestion lost a digit (audit `suggestion.accepted=false` on cells the Admin did not change).

## UX redesign — slice 9: Monthly Targets and My Target (2026-12-02) ✅ (commit 333f407, D-94)
- Done: `lib/cycle/targets.mjs` (GET targets / targets/:node / targets/export, read-only from finalized monthly_target rows, scope-checked) + `app/cycle/targets-page.js` (field roles: scope + people list beside info block, 12-month chart, monthly split; Salesperson: own target, this month, history only; locked state names who still approves); shared `xl-blocks.js` also used by Split Target; Monthly menu opens once published.
- Verified: lint OK · build OK · `npm test` 271/271 (new tests/cycle-monthly-targets.test.mjs + lock states in ux-flow; `targets` in smoke) · screenshots `s9-monthly-seniormanager-*`, `s9-mytarget-*` (EN/AR 1440/900), `s9-monthly-locked-en-1440`, `s9-mytarget-locked-ar-900` on UAT 4315.
- UAT data (stap_uat only): "2027 H2" pushed through to FINALIZED (split by forecast, all approvals, 174 monthly rows); "2027 H1" untouched (locked shots). Test accounts disabled again.
- Next: slice 10 — remove the old pages under "Advanced", then the E2E acceptance scenario + UX_REDESIGN_REPORT.md. Open: Admin/executives still use the old level table for monthly targets (slice 10).

## UX redesign — slice 10: remove the old pages (2026-12-02) ✅ (D-95)
- Done: old Reviews view, setup guide, Cycle setup / matrix tabs, Monthly level table, Advanced tab row, executives' secondary tabs, field-role Teams/Reports removed; Admin/exec Monthly Targets with the whole-group scope (`targets/group`); Audit page gains the cycle audit trail; Data › Advanced keeps workforce details, splits by level, plan figures, Teams 2026, old cascade/inbox (no new home yet); wizard matrix fits at 900 px; all API endpoints kept (tests/scripts use them).
- Verified: lint OK · build OK · `npm test` 272/273 then the one failure (new "leaders" wording, rank-label rule) fixed; rank-labels, i18n, ux-flow, monthly-targets and smoke re-run green on the final build · screenshots `s10-admin-advanced-*`, `s10-director-menu-*` (EN/AR 1440) on UAT 4315; test accounts disabled again.
- Next: E2E acceptance scenario + UX_REDESIGN_REPORT.md. Open: AuditTab still shows action codes + JSON (Admin technical); Activity log / Reports text English-only (pre-existing); business to confirm whether the old 2027 cascade screens can go.

## UX redesign — final acceptance + report (2026-12-02) ✅
- Done: `tests/ux-acceptance.test.mjs` — the spec's 8-step end-to-end scenario through the new pages' endpoints, 8/8 pass; `docs/implementation/UX_REDESIGN_REPORT.md` (pages before/after, Part A, results, screenshots index, rank mapping, open items).
- Verified: lint OK (132 modules) · build OK · full `npm test` 281/281 twice (before and after the fix) · smoke on UAT 4315: 144 calls, 0 failing · UI walk-through of every role on 4315 in EN/AR; test accounts disabled again.
- Fixed: Activity log "Planning rules" entry wrote grade codes ("Mid") → D-89 labels (lib/org-admin.mjs, test in plan-suggest); old log rows unchanged (append-only).
- Next: business confirmations (Arabic rank labels, far-row reasons D-88, red tile vs Approve D-92, Monthly menu before CEO D-94, old cascade screens D-95), then the go-live checklist in `PROJECT_SUMMARY.md` §7.

## Fix plan delete — Part 1 (fix-delete-split.md, 2026-12-02) ✅ (D-97)
- Cause: in the built app `POST plans/:id/delete` always failed (HTTP 500 `ERR_INVALID_ARG_TYPE "paths[0]"`): `scripts/backup.mjs` resolved `import.meta.filename`, undefined in the Next bundle; in-process tests never saw it. Live 4310 serves the current build (GJIcQ…, restarted 13:05) but no delete ever reached it (no STAP-main backup, empty error logs).
- Fix: guard + `BACKUP_FAILED` refusal; migration 021 `purge_plan` removes every row of the plan in one transaction (audit/activity/history/users kept); 410 "deleted by the Admin"; coded errors in EN/AR; Admin sidebar shows version/commit/build time; Start STAP rebuilds on `scripts/` changes too.
- Proof on a copy of live (UAT 4315, `uat:copy --replace` replaced the testers' "2027 H1/H2" data): deleted "2027" through the UI → 0 rows in all 18 plan tables (was 1 plan, 31 workforce, 56 nodes, 58 allocations, 29 approvals, 65 actions…), audit 287→288, users/employees/history unchanged, backup `STAP-uat-2026-12-02T11-38-21-812Z.dump`; new 2027 plan created right after.
- Verified: lint OK · build OK · `npm test` 282/282 (smoke re-run on the final build) · 021 down→up on the test DB. Live DB untouched: 021 is applied by Start STAP on the next restart.
- Next: Part 2 (Admin delete at any stage incl. finalized, Arabic digits, New plan → delete and start over).

## Admin plan control — Part 2 (fix-delete-split.md, 2026-12-02) ✅ (D-96)
- Done: delete at any stage incl. FINALIZED (red warning in the preview), Admin only (403 others), typed name or year with Arabic digits/spaces accepted (`lib/cycle/confirm-text.mjs`), `DELETE_FAILED` rollback with reason; New plan always in the header; overlap → 409 `PERIOD_OVERLAP` → "Delete the existing 2027 plan and start over" → creates the plan and opens the wizard.
- Verified: lint OK (134) · build OK · `npm test` 288/288. Tests: new `tests/cycle-plan-delete.test.mjs` (confirm rule; delete in draft / launched / submitted / finalized with every plan row gone and history/users/audit kept; 403 for six roles; wrong text; forced failure mid-purge removes nothing; same year again; overlap names the plan).
- Proof on the live-data copy (UAT 4315): New plan 2027 while 2027 existed → offer → typed " ٢٠٢٧ " → deleted (backup `STAP-uat-2026-12-02T11-49-30-277Z.dump`) → new 2027 plan created and opened.
- Open: business to confirm D-96 (finalized delete; "same year" read as "same months", H1/H2 allowed). UAT now holds a fresh 2027 draft (copy of live, testers' H1/H2 plans replaced); test accounts disabled again.

## Free split — Part 3 (fix-delete-split.md, 2026-12-02) ✅ (commit e1b1f9e, D-98)
- Done: only Σ rows = assigned target per company-channel (Value, tolerance D-10) blocks Submit / the Admin gate (NOT_RECONCILED, EMPLOYEE_TOTAL_MISMATCH); removed REASON_MISSING + config `farReasonRequired` and MISSING_TARGET (empty row = 0, flag only, nothing written; gate ALLOCATION_COMPLETE is info). Kept workflow/structure codes and HIRE_NO_MONTH. Split grid refuses negatives as typed/pasted (EN/AR message).
- Verified: lint OK (135) · build OK · `npm test` 293/293 · new tests/cycle-free-split.test.mjs; cycle-split, cycle-submit-gate, ux-flow updated for the removed rules only.
- Proof on UAT 4315 (copy of live, plan 2027): Manager Samar put 50M on one of 6 people, others empty, no reason → submitted; Director approved (flags shown, "nothing blocks"), submitted; Admin gate all green → passed → Pending CCO. Test accounts disabled again.
- Open: business to confirm D-98 (negatives refused, empty row stays N/A not 0, HIRE_NO_MONTH kept). Pre-existing: Director Home "Total" adds acting-level targets (110M shown for 80M); Control Tower "Problems" column uses a red icon for amber-only counts.

## Launcher runs the latest commit; build number for everyone (2026-12-02) ✅ (D-99)
- [x] Cause: live 4310 was still the 13:05 server (build `.next-a`, schema 020) — no Start STAP run after the D-96/97/98 commits; same folder/branch, nothing to merge
- [x] `Start-STAP.ps1`: builds when the build's commit ≠ latest commit; refuses to start (loud STOP message) if it still differs; health check compares commits
- [x] Sidebar footer shows the build number for every role (`app/shell.js`)
- Next: the Admin runs Stop STAP.cmd → Start STAP.cmd (applies migration 021, switches to the new build), checks the footer, deletes plan 2027, creates the new plan

## Split redesign (split-redesign prompt, 2026-12-02) ✅ (D-100…D-103)
- Cause of "1 of 3 Senior Managers": Shaddad's DIRECTOR node covers Tika B2B + Majaal B2B; Marwan and Ibrahim are TIKA nodes, Muhaned a MAJAAL node. The old table loaded ONE company-channel (default the first, Majaal B2B) → only Muhaned; the other two appeared only after switching the "Scope" cell.
- Plan (4 commits): [ ] 1 clean screen `GET cycles/:id/split[/:node]` (lib/cycle/split-view.mjs: one row per direct report grouped by person, one Target Value per owned cell, breadcrumb drill-down, read-only below my level) + `app/cycle/split-screen.js`; [ ] 2 per-row seasonality (migration 022 `row_seasonality`, default = parent row's, finalize uses it; months preview endpoint, trend table + chart); [ ] 3 send / re-send with overwrite warning (migration 023 `target_send` snapshot; after a send edits stay a local draft; confirm → apply, reopen submitted children, notify, banner); [ ] 4 acting at send time (popup → acting_assignment, role switcher, collapsed approvals on own Submit, "(acting Manager)" in Reviews/Tower).
- Old `PlanningTable` stays for Reviews/Approve (read-only); the Split tab uses the new screen.
- [x] 1 clean screen + drill-down (D-100): `lib/cycle/split-view.mjs`, `app/cycle/split-screen.js`, routes `split[/:node]`, `/preview`, `/save`, `/send`; smoke calls `split`. Verified: lint OK · build OK · `npm test` 296/296 (new tests/cycle-split-view.test.mjs) · browser on UAT 4315 (copy of live): Shaddad sees Muhaned, Ibrahim, Marwan, two bars; drill Ibrahim → 2 teams → 3 people, read-only.
- [x] 2 per-row seasonality (D-101): migration 022 `row_seasonality`, `POST split/:node/seasonality`, `checkPcts`, `customPctsOf` / `monthsByPcts` in finalize (finalization, trend, preview), hashes include it only when set; Seasonality button + panel. Verified: lint OK · build OK · `npm test` 298/298 (smoke re-run on the final build) · panel on UAT 4315 (115.42 % → Save disabled with the reason). UAT and stap_test migrated to 022; live DB not (Start STAP applies it).
- [x] 3 send / send again with the overwrite warning (D-102): migration 023 `target_send`, `sendView` (apply → balance → CONFIRM_OVERWRITE → overwrite changed rows, reopen, notify), banner, local draft after a send. Verified: lint OK · build OK · `npm test` 300/300 · UAT 4315: Shaddad moved 1,000,000 Marwan → Ibrahim → warning listed only those 2 rows (Ibrahim "Working", Marwan "Not opened") → Yes → "Sent again to Ibrahim Garguom, Marwan Alabbar". UAT / stap_test at 023.
- [x] 4 acting at send time (D-103): `ACT_FOR_MISSING` → act → send; `roles` + role switcher; breadcrumb "(acting Manager)"; collapsed Submit; "(acting …)" in Reviews / Control Tower. Verified: new tests/cycle-split-acting.test.mjs 4/4; browser on UAT 4315 as Ibrahim: banner from Shaddad's change → Fill for me → Send → "Act as Manager?" → Yes → switcher → team → Equal split → sent to 3 salespeople; Arabic (RTL) labels checked in the DOM (screenshots timed out in the browser extension).
- Final: lint OK · build OK · `npm test` 304/304. Test logins on UAT disabled again. Live 4310 still runs the old build: the Admin runs Stop STAP.cmd → Start STAP.cmd (applies migrations 022 + 023 and switches to the new build).
- Open: business to confirm D-100 (one row per person, a cell per company), D-101 (field users edit seasonality), D-102 (overwrite cascade / reopening), D-103 (collapsed approvals). Seen once on UAT: an unexplained unsent local draft (Fill for me "by last year" values) on Shaddad's screen after a re-send; discarded, not reproduced.
- [x] 5 full-width trend + Reviews on the Split screen (D-104): `monthly-trend.js` (chart + months-as-columns table, Both toggle, dashed last-year line, RTL mirrored), `lastYearOf` + `trend.ALL`; Reviews renders `<SplitScreen readOnly marks>`; drafts per user, stale copies dropped. Verified on UAT 4315: trend width = table width (1585 px at 1920; 1031 px content emulated for 1366, no scroll, no clipped cell), month columns under the bars (0–1 px), RTL January on the right; Reviews without Scope dropdown / info block / fixed seasonality.
- Final (D-104): lint OK · build OK · `npm test` 307/307. Test logins on UAT disabled again. Live 4310 still runs the old build until Stop STAP.cmd → Start STAP.cmd (applies 022 + 023).

## Top-down Closing 2026 / Prognosis 2027 / ASP +10 % (claude-code/PROGNOSIS_2027_RULES_PROMPT.md, 2026-12-03) ✅ (D-105…D-111, D-118)
- Done: engine `lib/engine/prognosis.mjs` (Closed = Jan–Nov + avg Dec 24/25, healthy / not-healthy trend, equal share, Dec rules by joining group, ASP26 × 1.10, Volume = P ÷ ASP27, Σ-weighted parents); run `lib/cycle/topdown.mjs` + forecasts.mjs behind `forecastMethod` (default TOP_DOWN_TREND_2027; CATEGORY_ABC kept, part-year plans D-118); migration 024 + `npm run import:prognosis -- preview|commit|rollback` (Sales_Monthly + People); View calculation + cell panel, "Why?" on the Split screen, column-4 note; person plan Volume = Value ÷ own ASP 2027. Odoo sale.report sync not built.
- Verified: golden tests/prognosis-golden (12) + prognosis-run (8, via DB/API) + prognosis-allocation (1) = Expected_Results for 4 cells and 31 people (value / ASP / volume, 0.01); `npm test` 336/336 · lint OK · build OK. cycleWorld / cycle-forecast pinned to CATEGORY_ABC (no 2024 in their data).
- UAT 4315 (stap_uat, schema 025): fixture imported (batch a01851a6…); plan is in ORGANIZATIONAL_REVIEW so no new run can be stored — read-only engine on UAT data: 4 cells + group totals exact, 16 people of the 3 complete cells exact; Majaal B2C differs only because Mohamed Eljhawi (42) and Hussain.elkhateb (32) are not in the UAT workforce.
- Open: business to confirm grade weights 0.25/1.00/1.35, planned hires = 0, ASP rule, joining = first sale, Hussain's equal share, "own sales = any team" (D-105), D-118. The fixture workbook is git-ignored (*.xlsx, real data): copy it to docs/specs/fixtures/ for the golden tests on another machine.
## Per-segment approval — split-redesign Part 7 (2026-12-03) ✅ (D-112…D-117)
- [x] 7 per-segment Admin → CCO → CFO → CEO: migration 025 (`segment_state`, `approval.company_channel_id`, finalised-segment lock), `lib/cycle/segments.mjs` (state, checks, send / approve / return, pull-back, plan status = summary of segments), director submits segments separately, executive return → Admin, CEO finalises one segment and publishes its monthly targets; Control Tower tiles with stage pills → segment view (Split screen read-only for one cell), "Send all ready segments", Segment column; Approve = segments waiting for me + Approve all; Submit page segment checkboxes; segment warning on send; EN/AR.
- Verified: lint OK · build OK · `npm test` 334/334 (new tests/cycle-segments.test.mjs 7/7; cycle-workflow, cycle-approve-tower, cycle-security, ux-acceptance updated for D-114: executive return → Admin, no new plan version). Ran on the working tree shared with the parallel prognosis session (its uncommitted 024 / config changes included).
- Browser end-to-end on UAT 4315 (stap_uat migrated to 024 + 025, backup first): Muhaned split → Shaddad submitted Majaal B2B only (Submit page checkboxes; Tika B2B kept back, 2 things to fix) → Control Tower tile → segment view → "Send Majaal B2B (39.4M LYD) to the CCO for approval?" → the CFO saw nothing waiting → CCO → CFO → CEO in Arabic (RTL) → Finalised, while the 3 other segments are still being split; Muhaned's Monthly Targets show the published targets. Test logins disabled again. Migration 025 also proven on a throwaway copy of live (Shaddad's submitted B2B plan → Majaal B2B + Tika B2B "At Admin", director approval superseded; copy dropped).
- Follow-up fixes from the run: "What to do next" per segment for the Admin / executives; Submit page shows only the segment list (no duplicate checklist), labels inline.
- Open: business to confirm D-112…D-117 (renumbered from the requested D-105: D-105…D-111 are the prognosis rules). Pre-existing: the shared confirm dialog's "Cancel" / "Continue" stay English in Arabic.
- [x] 7 fill for me (D-128): Accept prognosis / Manual / History / Equally on volume, residual to the largest row; seasonality Equally (8.33, rounding in the last month). Verified: lint OK · build OK · `npm test` 363/363 (new fill-for-me, golden Accept prognosis).
- [x] 8 chart (D-129): Consolidated / segment, Annual · Monthly, Volume · Value; actual bars with December projected (hatched), plan line, growth %, prognosis marker; `historyOf` on the split view. Verified: lint OK · build OK · `npm test` 364/364 (chart data in split-golden) · UAT 4315 checked monthly and annual for Tika B2B and Consolidated.
- [x] 9 Print as PDF (D-130): button on Split (Reviews / segment view / Approve) and Monthly Targets; print stylesheet (A4 landscape, header repeated, page numbers, read-only cells, seasonality table, chart). Verified: lint OK · build OK · `npm test` 367/367 (new print-pdf) · UAT: print rules applied on screen in EN and AR.
- [x] End-to-end on UAT 4315 (browser): Admin Recalculate prognosis → Shaddad "Accept prognosis" (Majaal B2B finalised stays read-only) → send again with the volume/value warning → Ibrahim (acting Manager of both teams) re-splits in volume and his teams to their people → submits → Marwan the same → Shaddad approves both and sends Tika B2B → Admin segment view (volume ✓, value 69.9M given vs 76.2M worth as information) with Print as PDF. Not done in the browser: the Admin's "Use prognosis" on a fresh plan (deleting the UAT plan was refused by the permission check; covered by the golden tests) and pressing Print (the print dialog would block the automated browser; layout checked by applying the print rules, EN + AR). Fixes from the run: preview counts a sub-unit leftover as split (it is absorbed on save), finalised segments read-only on the Split screen, Control Tower problems keep their unit. lint OK · build OK · `npm test` 367/367. Test logins on UAT disabled; UAT stopped.
- Resume here: done. Live 4310 untouched (schema 025 + D-119…D-130 code not running there). Admin steps for live in the final report (Stop/Start STAP, import the Odoo source, Recalculate prognosis, re-enter / "Use prognosis" in Step 3 where still allowed, check the teams). Draft conversion on live only with the business's go.

## Volume plan + admin setup + teams + channels + hires + table/fill/chart/PDF (claude-code/VOLUME_PLAN prompt, 2026-12-03) — in progress
- Start: Part 7 already committed (b176326); golden + prognosis-run 21/21 green (Docker had to be started).
- Part 6a cause found first (read-only on live/UAT): the screens DO read the prognosis engine, but live's stored run (2026-12-03 09:28, plan v1) has source `{batch:null, actuals:true}` — it ran on the daily-import actuals because no Odoo Sales_Monthly batch is committed on live, and a run is frozen once the plan is past TARGET_ALLOCATION. Its cell totals are exactly the reported numbers (Majaal B2B 49,996,256.7; Tika B2B 79,742,233.6; Closed Majaal 34,567,587). UAT's run is still the old A/B run (12-02).
- Plan (one commit per part, prompt order): [ ] 1 volume plan · [ ] 2 admin setup / 8-number matrix · [ ] 3 teams under Senior Managers · [ ] 4 B2B/B2C independent · [ ] 5 new-hire fields · [ ] 6 split table + prognosis refresh · [ ] 7 fill for me · [ ] 8 chart · [ ] 9 print as PDF.
- [x] 1 plan in volume (D-119): volume input + derived value (calc `planFromVolume`, ASP locked), volume balance with `worth`, row ASP 2027 (person / weighted team), checks/tiles/reviews in volume with value as information, months in volume (value residual in the last month), Split screen edits Target Volume and shows Target Value, migration 026, draft conversion script + test. Verified: lint OK · build OK · `npm test` 341/341 (tests rewritten in volume terms, new tests/plan-volume.test.mjs). stap_test at 026; UAT/live not migrated, no conversion run.
- [x] 2 admin setup (D-120…D-122): settings without grade weights / lookback / growth % (+ volume tolerance, ASP uplift %), cutoff 30/11 and dd/mm/yyyy DateInput everywhere, 8-number matrix (computed totals, "Use prognosis" = golden 49,784,765.5 @ 195.71 → 254,380.44), volumes never across companies. Verified: lint OK · build OK · `npm test` 346/346 (new admin-setup, rewritten cycle-suggestions, golden "Use prognosis" in prognosis-run).
- [x] 3 teams under Senior Managers (D-123): tree was already right on UAT/live; My Team now nests teams in the Senior Manager block (counts of everything under him), "(acting Manager)" label on My Team and Split, new Move team (same segment only). Verified: lint OK · build OK · `npm test` 348/348 (new teams-under-sm).
- [x] 4 B2B/B2C independent (D-124): first completed channel opens allocation; per-channel guard (CHANNEL_WAITING) everywhere a split changes; that director keeps planning; reopen closes one channel; summary/stepper/channel strip per channel. Verified: lint OK · build OK · `npm test` 351/351 (new channels-independent).
- [x] 5 new hire (D-125): team required, city/country (default Libya), start date, end of probation = start + months − 1 day with audited override, migration 027, Employees import City/Country, `GET workforce/export`. Verified: lint OK · build OK · `npm test` 352/355 in the full run + plan-segments 6/6 on rerun (the 3 failures were session expiries after the machine paused ~1 h mid-run). stap_test at 027.
- [x] 6 split table (D-126, D-127): cause = live run made from the daily actuals (no Odoo batch on live, runs frozen); freshness notice + Admin "Recalculate prognosis" (plan version, plans untouched, audited); matrix suggestion ignores a stale run; new columns with 3-number history cells, red inputs / blue numbers. Verified: lint OK · build OK · `npm test` 358/358 (new split-golden) · UAT 4315 (backed up, migrated 026+027, prognosis recalculated in the browser): Muhaned 49,784,765.5, Closed 35,898,220.5, Ibrahim + Marwan 92,972,312.5.
- Resume here: Part 7 (fill-for-me: ACCEPT_PROGNOSIS / MANUAL / HISTORY / EQUAL with residual on the largest row; seasonality Equally). Specs s29, s32, k11, fill.test in the scratchpad.

## Demo plan for the team + root redirect (DEMO prompt, 2026-12-03) — done
- Start: VOLUME_PLAN finished by the other session (2fb1667…e7d9993, 367/367); this session waited for it, then worked alone in the tree.
- [x] 1 isolated demo mode and sandboxes (D-131): `lib/demo/store.mjs` (control `<db>_demo`, seed `<db>_demo_seed`, one `CREATE DATABASE … TEMPLATE` sandbox per visitor; rate limit, cap, idle expiry, cleanup in the worker), `lib/demo/api.mjs` (`/api/demo/*`, own cookie, same `routeAs` inside `withDb`), `lib/db.mjs` AsyncLocalStorage routing, `npm run demo:setup` / local setup / `uat:start` build the stores. Tests: new demo-isolation 6/6 (tokens refused both ways, per-visitor sandboxes, reset/exit, expiry cleanup, rate limit + cap, live fingerprint unchanged, demo users cannot sign in). Full suite 378/378 in groups of 10 files, one file at a time (+ smoke alone) · lint OK · build OK.
- Test runs on this PC: the machine has ~1.5–2 GB free; a single long `npm test` in the background was killed by Claude Code's low-memory guard. Run it in foreground groups of ~10 files (`npm test -- <names>`), the smoke test alone, nothing else heavy at the same time.
- [x] 2 demo seed (D-132): docs/specs/fixtures/demo-seed.json + lib/demo/fixture.mjs (made-up org, 19 salespeople, 2024–2026 history, 2 hires, units M2/KG, plan "DEMO 2027 — training only" at Admin setup with a prognosis run). Tests: new demo-seed 5/5 (exact history, made-up names, shape, prognosis + balanced "Use prognosis", deterministic); demo-isolation now creates a 2028 plan (the seed holds 2027). Full suite 388/388 (7 groups of ≤9 files, 1 worker, + smoke alone) · lint OK · build OK.
- Session break (2026-12-03 ~19:15): the session closed mid-Part 3; resumed from the drafts already in the tree (stap-app.js, app/demo/*, net.js, demo api). The prompt file is not in the repo; it was recovered from the old session.
- [x] 3 /demo page, role switcher, guided steps, watermarked exports (D-133): landing (EN/AR, end date, 9 steps, Start / Continue), the same app (`app/stap-app.js`, moved out of `app/page.js`) on `/api/demo`, striped amber banner sized to its real height, role switcher by group, steps panel ticked from the sandbox's workflow state (step 6 now = any revision request: a send back of an approved plan is an INVALIDATE, not a RETURN), Reset / Exit, xlsx header+footer "DEMO — not official" + `STAP_DEMO_…`. Fixed in the browser check: the app's first call went to the live API (net.js switched in a parent effect, after the child's) and switching to a second user of the same role left the page empty. Tests: new demo-run 4/4 (whole chain setup → send back → gate → CFO return → CEO → monthly targets with each step ticking only at its real state, live fingerprint unchanged, Team Leader refused another team, watermarked export). Full suite 393/393 (7 groups of ≤9 files, 1 worker, lowest free memory 1.79 GB) + smoke 2/2 · lint OK · build OK. UAT 4315 (demo period opened in stap_uat_demo until 20/12/2026 18:00): /demo → Start → banner → switcher (Director, Admin) → steps → Data › Sales history template downloaded as STAP_DEMO_Sales-History-Template.xlsx with the header/footer mark; screenshots `docs/implementation/screenshots/demo-*` (EN + AR).
- [x] 4 root redirect and demo period (D-134): `proxy.js` (Next 16 Proxy, matcher `/` only) → 302 + `Cache-Control: no-store` to `/demo` while active, else `/login`; `app/page.js` unchanged, the same app also at `/login` (`app/login/page.js`); `Start STAP.cmd` opens `/login`; Data › Demo period card (Active/Ended, end date Libya time, open demos, Enable/Disable, change the end date, Reset all) on `GET/POST /api/demo-period`, Admin only, audited (audit_event before/after + activity log) in the live DB; ending deletes sandboxes, keeps the seed, refuses new demos, ends open sessions on their next request. Tests: new demo-period 5/5 (Admin only, no restart, 302/no-store, Tripoli 17:59:59 → /demo and 18:00:00 → /login, audit, ending) + smoke 3/3 (built app: `/` GET+HEAD 302 no-store → /demo, then → /login after the end date and when disabled, `/demo` → `/login?demo=ended`, `/login` 200 throughout). Full suite 403/403 (7 groups, 1 worker, lowest free memory 3.3 GB) · lint OK · build OK. UAT 4315: `/` → 302 /demo no-store; "Go to the real app" → /login → sign-in stays on /login; card screenshots `demo-period-admin-en/ar.png`.
- Where the domain is served: `next start` on HOST:PORT (scripts/start.mjs, Start STAP.cmd); no reverse-proxy config in the repo. A proxy in front must not redirect `/` itself and must pass the Host header.
- [x] 5 team guide: `docs/DEMO_GUIDE.md` + `docs/DEMO_GUIDE.ar.md` (the address, what the demo is for, the 9 steps with the role to play, the "try this" moments, reset / exit, nothing saved, when it ends; Arabic labels = the Arabic screens).
- End-to-end browser run on 4315 (headless Chrome, 2026-12-03): `/` → `/demo` → Start → the 9 steps on one sandbox with the role switcher (data entry by the browser session's own `/api/demo` calls, as the screens make them; navigation, switching, steps panel, monthly targets, Print as PDF and Exit through the UI). Steps ticked one by one only at their real state (x........ → xxxx..... → xxxxxx... → xxxxxxx.. → xxxxxxxxx); short split refused with the gap (422 "MAJAAL B2B is 6,760.61 M2 short"); Director send back; CFO return → Admin → owner → redo; CEO → FINALIZED; Monthly Targets as Director; Print as PDF titled `STAP_DEMO_…` with "DEMO — not official" on the page; Exit deleted the sandbox. Then the Admin set the end date to 01/12/2026 09:00 in Data › Demo period: status Ended, 0 open demos, `GET /` → 302 `/login` no-store, `/demo` → `/login?demo=ended` with "The demo period has ended". Screenshots `demo-e2e-*`, `demo-period-ended-en.png`.
- Demo plan done. Resume here: nothing open for the DEMO prompt; live 4310 untouched (Admin steps for live in the final report).

## Split fixes and Reviews-first approval (SPLIT_FIXES_AND_APPROVAL_FLOW_PROMPT, 2026-12-03) — done
- Prompts saved: docs/implementation/prompts/SPLIT_FIXES_AND_APPROVAL_FLOW_PROMPT.md and DEMO_PLAN_PROMPT.md. Live is not read (permission): the cause is proven from the code and git history (D-135); UAT holds an older copy ("2027 -  test") — a fresh copy needs `npm run uat:copy -- --replace`, run by the user.
- [x] 1 volume everywhere (D-135): cause = a page of an older build left open (value input + "vol … · ASP"), not the server. Split save/send refuse value-only rows (409 CLIENT_OUTDATED); build id on every API answer + "STAP has been updated — Reload"; volume column "Target volume · UNIT" with "worth … LYD · ASP …" under it; bar in UNIT with "worth … of … given"; Home "UNIT · worth LYD" from the bar's record. Tests: new split-units 3/3 (each figure checked against the stored allocation at every level, Home = Split, value-only refused); cycle-segments sends volumes now. Full suite 406/406 (7 groups, 1 worker) + smoke 3/3 · lint OK · build OK.
- [x] 2 to-split = the parent's row (D-136): proven at every level incl. the Admin matrix and a re-submit from above; Home waiting lists ownerless levels I split (acting) until submitted; a run from the daily actuals with no Odoo source is flagged NO_SOURCE (Tower: import + Recalculate; Split: note). Tests: new split-to-split 5/5. Full suite 411/411 + smoke 3/3 · lint OK · build OK.
- [x] 3+4 tolerance and Split the rest equally (D-137): volume tolerance 1 UNIT by default, leftover within it on the largest row at save/submit, "Balanced (0.83 rounding)"; REST_EQUAL assist + per-segment button with preview (capped rows named). Tests: new split-tolerance 4/4 (engine, 0.83 → exact + submit, 1.5 → blocked with the gap, left / over / balanced); cycle-suggestions expects the new default 1. Full suite 415/415 + smoke 3/3 · lint OK · build OK.
- [x] 5–7 Reviews-first flow and names (D-138): Submit (down) / Request approval (up) / Justification everywhere EN + AR, stepper "Review & request approval", Reviews rows per person × segment with plain-word states and the embedded Request approval box (per-segment "1 of 1 approved · ready" / "waiting for …"), old Submit page → Reviews for people with plans coming to them. Tests: new reviews-first 4/4 (no old names anywhere, new names, routing, Shaddad's Majaal-only request while Tika waits for Marwan); ux-flow expects the renamed texts. Full suite 422/422 + smoke 3/3 · lint OK · build OK.
- [x] 8 chart (D-139): one month axis (the table under the chart, columns at the bars' x), year labels only in Annual; Home's own target counted once when acting below. Tests: new trend-chart 1/1 (bars, non-zero plan line = Σ rows' plan, % = 100, Consolidated value only); split-units checks each segment once on Home. Browser on UAT 4315 (older data copy): Muhaned's Home "213,285 UNIT · worth 39.4M LYD" = his Split bar, volume input with "worth … LYD · ASP …", chart 12 bars + 12 plan points + one axis (EN/AR); Shaddad's Reviews rows per person × segment + Request approval box. Screenshots `sf-*`. Full suite 420/420 (two files re-run after the PC slept mid-run) + smoke 3/3 · lint OK · build OK.
- [x] Demo follows the new flow: steps 3–4 end with Submit (down), step 5 = Request approval (a Manager's page; Senior Managers / Directors in the box under Reviews, "Take me there" → the Request approval page), step 6 = Reviews and Send back (ticks on any send back); DEMO_GUIDE.md / .ar.md rewritten with Submit / Request approval / Justification / Split the rest equally and the Reviews-first flow. Tests: new demo-guide 2/2 (no old names in the steps or guides, the new names and flow in both); demo-run +1 (the demo plans in volume, every level's "to split" = its parent's row; step 5/6 targets). Fixed during the typed run: re-choosing the same person in "Play as" left the menu greyed (plan info reset without a reload); "1 of 1 approved· ready" lost its space.
- Typed end-to-end demo on UAT 4315 (2026-12-04, headless Chrome, every number through the screens): demo period re-opened in Data › Demo period → Start → Admin typed the 8 numbers (26.8M/180, 9.2M/150, 37.1M/40, 14.2M/48) → launch → both Directors "My team is ready" → Karim typed Omar 148,888.89 M2 and Yousef 927,500 KG → Submit; Laila typed Tariq and one Tika B2C team, "Split the rest equally" closed Tika B2C exactly (preview first) → Submit; Senior Managers, the two acting levels and six Managers split (Fill for me) and Submit; Managers Request approval; Senior Managers approve in Reviews and Request approval (acting levels approved with it); Laila sends Tariq back with a comment → Tariq requests again → approved; Karim requests Majaal B2B alone, then Tika B2B; Admin sends the segments to the CCO; CCO approves; CFO returns Majaal B2B to the Admin with a comment → Admin sends it back to Karim → Karim requests again → Admin → CCO → CFO → CEO approve; FINALIZED, all 9 steps ticked, Monthly Targets, Print as PDF `STAP_DEMO_…`. Screenshots `demo-typed-*` (EN, and AR for split, reviews, monthly).
- Tests at the end: groups 1–5 of the final run 310/310 and smoke 3/3 on the final build; groups 6–7 (113 tests) passed in the run just before the last two client-only fixes (stap-app.js "Play as", submit-tab.js spacing — no test in those groups loads them) and their final re-run was stopped by the low-memory guard (free RAM 0.4–1.1 GB with Docker/WSL, Power BI gateway, Notion, ChatGPT and two Claude windows open). Re-run them when the PC has ≥ 1 GB free: `npm test -- plan-volume print-pdf prognosis-allocation prognosis-golden prognosis-run projection rank-labels reviews-first split-golden split-layout` and `npm test -- split-to-split split-tolerance split-units teams-under-sm test-accounts trend-chart turnover ux-acceptance ux-flow`.
- Go-live page: docs/implementation/GO_LIVE_DEMO.md. Test logins on UAT disabled; UAT stopped. Live 4310 untouched (it is running; started outside this session).
- Resume here: nothing open for SPLIT_FIXES and DEMO; re-run groups 6–7 when memory allows; then the Admin follows GO_LIVE_DEMO.md.

## Reviews cleanup, acting roles, auto-approval, redirects, Home, CCO final approver, CCO interface (REVIEWS_CCO prompt, 2026-12-04) — in progress
- Start: tree clean at c135203. Read-only check: live `stap` (2027-Test, ORGANIZATIONAL_REVIEW) has 2 segments PENDING_CCO, none PENDING_CFO/CEO, no pending CFO/CEO approvals; UAT `stap_uat` (older copy "2027 -  test") 1 FINALIZED + 1 AT_ADMIN. Nothing to move.
- Plan (one commit per part group, prompt order): [x] 1+2 Reviews warning bar + plan summary table (f5aa656) · [x] 3 acting-role split screen (43803c7) · [x] 4 acting auto-approval (D-140, 1cf3ef6) + green-tick bug · [x] 5+6 redirect after Submit, Home landing (9586824) · [x] 7 CCO only final approver (D-141, 11761eb) · [x] 8 CCO interface + total/part tokens (D-142, d087a7c).
- Tests so far: reviews-summary 5, acting-split-screen 2, acting-auto-approve 5, home-landing 4, cco-home 3 new; area groups 33 + 28 + 55 + 32 green; smoke 3/3; lint + build OK. ux-flow / cycle-setup-wizard menu expectations updated for Home first (Part 6 changes the menus).
- Decision D-142 (to record with Part 7): the Admin's Home = the Control Tower with the group boxes on top (keeps the Admin menu at 5 items).
- Part 7: tests that walk the three-step chain (cycle-workflow, -segments, -approve-tower, -monthly-targets, -security, -reports) now run with `cycleWorld({chain:FULL_CHAIN})` = the D-141 switch back; ux-acceptance, demo-run, demo guides and the new cco-final test cover the CCO-only default. No data migration: nothing was Pending CFO/CEO on live or UAT.
- Full suite: 433 tests in 76 files green (groups of ≤10 files, 1 worker; cycle-plan-delete fixed for the CCO-only chain; ux-flow and smoke re-run alone after the low-memory guard stopped the background run) · lint OK · build OK.
- UAT 4315 walk (headless Chrome over CDP, the browser extension was not connected; one-time test password, test logins disabled after): Shaddad lands on Home, Reviews bar + summary table EN/AR; Muhaned's acting Manager screen (purple bar, team title, people rows, role states); bilal Home 3×3 boxes, Approve table; Admin sent Tika B2B → bilal approved → Finalised in one step. Fixed from the walk: locked CCO step named its previous step, the finalised message kept at the top, no channel strip for the CCO, dark-mode total boxes (a dark `button` rule outranked them), dark sidebar wordmark. Screenshots `rc-*`.
- Known, not changed: the Senior Manager with only acted teams has no Reviews (menu locked, as before) — the auto-approved badge shows on Reviews of people who also have direct reports; his Request approval page shows "1 of 1 approved". The active sidebar item is dim in dark mode (older style).
- 4310 updated to bc9d867 on 04/12/2026 15:37 (Libya time; before/after state, backup and rollback in docs/implementation/GO_LIVE_REVIEWS_CCO.md). Backup `STAP-main-2026-12-04T13-34-59-677Z.dump` (562,293 bytes). The PC restarted at 17:06 (STAP and Docker down). Restarted with the normal launcher: it rebuilt once because HEAD had moved to the docs-only commit 8bb5ff4 (same app code as bc9d867); no migration (stap and stap_test already at 027). 4310 up at 17:34, footer/health = 8bb5ff4 (not "+"), schema 027. Read-only check after the start: 2027-Test in Organisational review v1; Majaal B2B + Tika B2B PENDING_CCO, not finalised; scopes 7 approved · 1 submitted · 1 not started; approvals ADMIN approved 2 · CCO pending 2 · SCOPE approved 7; 20 allocations, 0 monthly targets, 586 audit events, 4 acting assignments: same as the "Done on 4310" record.
- This PROGRESS.md entry is left uncommitted on purpose until the user's test on 4310 ends (a new commit moves HEAD and the launcher would rebuild again on the next start).
- Open items (not started; only on the user's go): (1) Muhaned never sees the "Auto-approved" badge (no Reviews page) — show it on his Request approval page next to "1 of 1 approved". (2) The selected sidebar item is hard to see in dark mode. (3) Start-STAP.ps1 rebuilds whenever the built commit ≠ HEAD; it should not rebuild when only docs/ or *.md files changed between the two.
- Resume here: 4310 ready to test (8bb5ff4 = bc9d867 + docs). Next = the user tests on 4310 as Shaddad, Muhaned and bilal (CCO); one CCO approval there finalises a segment (no way back except the backup restore). Then commit this PROGRESS.md entry and take the open items when the user says so.

## Split cleanup, seasonality fill, prognosis 194M, sales upload, reports-to tree (SPLIT_CLEANUP prompt, 2026-12-04) — in progress
- Start: 0693b04 (resume note committed). Work and tests on UAT 4315 only; 4310 only read. Order: 1+2 → 3 → 5 → 6 → 4.
- Seen on 4310 (read-only, 19:39 Libya time): plan **2027-Test was deleted through the app** (audit PLAN_DELETED, backup `STAP-main-2026-12-04T17-39-25-507Z.dump`, 562,438 bytes) and a new plan **"test 2027"** created (Organisational review, B2B workforce completed, no segments yet). Not done by this session.
- [x] 1+2 one 2027 plan column, "2026 Forecast", no grade (D-143, f800530). Tests: new split-cleanup 5/5; cycle-split export column index updated (Grade removed). Full suite 9 groups green + smoke 3/3 · lint · build.
- [x] 3 Seasonality "Fill for me" (D-144, 36c718e). Tests: new season-fill 7/7. Full suite green (one group re-run after the PC slept; two runs overlapped once — never run two test commands at the same time, they share stap_test) + smoke 3/3 · lint · build.
- [x] 5 prognosis 194M (D-145, f44ffea): data, not code — 4310 has no Sales_Monthly source, daily actuals end 01/11/2026 (Nov −18.0M, 2024 −25.4M) → 194,947,268; UAT already = golden 221,185,043. `docs/implementation/PROGNOSIS_194M.md`. prognosis-run asserts each cell + group.
- Note: every build lands in the free slot; **restarting 4310 now would switch it to the new code** (and later run new migrations). Do not restart 4310 until the user decides (Part 4.6).
- [x] 6 sales upload (D-146, 45a26a9). Tests: new sales-upload 6/6. Full suite 460 + smoke 3/3.
- [x] 4 Reports-to structure, no acting (D-147; 4.6 = option B, D-148). Migration 028 (additive; applied to stap_test only, by hand; stap_uat gets it at uat:start; stap untouched). Tests: new reports-to 6/6; acting-auto-approve turns the D-140 switch on (default now off); tests/helpers resetTestDb clears the structure columns; cycleWorld gets beforeSetup/config options. Full suite 466 in 9 groups + smoke 3/3 · lint · build. Structure fixture = local git-ignored copy docs/specs/fixtures/Sales_Target_Structure.xlsx (like the golden workbook).
- Resume here: SPLIT_CLEANUP parts done and committed; UAT browser walk + screenshots still to do; next = DEMO_V2_FOR_TEAM_PROMPT (Step 0 → Part 4) on UAT 4315 — the prompt file is not in the repo (asked the user to paste it). 4310 untouched; do not restart it (new build + migration 028).

## Demo v2 for the team (DEMO_V2_FOR_TEAM_PROMPT, 2026-12-05) — in progress
- Step 0.1 done (a75c8cb). Step 0.2: existing demo = isolated store + per-visitor sandboxes + /demo + role switcher + 9 guided steps + root redirect + Demo period card + DEMO_GUIDE (D-131…D-134). Out of date: team structure with acting, CFO/CEO in seed and steps, Submit-page steps, sales source preloaded (no upload step), switcher by technical role. Updating it in place (no second demo).
- Part 5 = option B (D-148): 4310 not touched, not restarted; only report what opening to the team needs.
- Done so far (uncommitted): demo-seed.json v2 (Reports-to tree, CCO only, manager who sells 802, new hire 829 without history, 830 left in June 2026, Tika B2C 2026 lowered → growth 31.0 / 15.2 / 34.0 / 32.4 %, group 97,575,069); lib/demo/files.mjs (demo-structure.xlsx, demo-sales-history.xlsx with engine Expected_Results); scripts/demo-files.mjs; files in docs/specs/fixtures/demo/ (.gitignore exception); fixture.mjs historyOf stops at lastMonth.
- Done (uncommitted at the time of writing): loader v2, 9 steps, switcher positions, page help, landing downloads, guides EN/AR, tests demo-files 4/4, demo-seed 4/4, demo-run 5/5 (whole chain + live fingerprint), demo-guide 3/3. D-149.
- Commits: e5a9749 files, 8346313 steps + tree, 3976a1b landing + switcher + page help, 767fb67 guides + PDF. Full suite 470 in 9 groups + smoke 3/3 · lint · build.
- UAT 4315 browser walk (Chrome extension, 05/12/2026; no test accounts needed — the demo has no sign-in): / → /demo; upload preview → Load → Recalculate → all ✓ (group 97,575,068.50); People tree; launch + workforce (API calls from the page); Karim splits with Split the rest equally → Submit → Reviews (bar + summary); Omar with "Me (my own sales)", Seasonality Fill for me (Same as 2026 preview → Apply); remaining splits, approvals, send back, gate by API calls from the page; CCO Home boxes and Approve with the final confirmation; Aya's My Target uses the applied seasonality; Arabic RTL checked. Fixed from the walk: Split table fits 1366 px (wrapping sub-lines, compact columns; tablet scrolls inside the box with the Name frozen), the Fill for me menu in the Seasonality panel was cut off, two old try-this lines (steps 2 and 6), Data opens on Upload sales history. Screenshots docs/implementation/screenshots/demo-v2-*.
- Resume here: demo ready on UAT 4315 (kept running). Part 5 waits for the user: 4310 not touched; opening to the team needs HOST=0.0.0.0, a firewall rule for TCP 4310 and a private network.

## Returned step, Final plan report, back after Approve, push (RETURNED_STEP_FINAL_PLAN_REPORT_PROMPT, 2026-12-05) — in progress
- Demo v2 committed (af18bd9); UAT 4315 runs the demo. 4310 not touched.
- [x] 1 returned plan → step 2 red (D-150): stepperFor `returned` state + who/when; step 3 "open"; Split screen red box (split answer `returned`); Home title. Tests: ux-flow updated, demo-run checks the box. Full suite 470 + smoke 3/3.
- [x] 3 back to the previous page (D-152): Review → Reviews list (refetch, message, highlight 4 s), CCO table and Control Tower likewise; confirm dialog Cancel translated. Tests: back-after-action (source wiring). Browser (UAT demo, AR): Karim approves Omar → back on Reviews, "تمت الموافقة.", Omar's row highlighted and shown approved.
- [x] 2 Final plan (D-151): lib/cycle/final-plan.mjs (scope, tree order: own people then levels, subtotals, LYD-only total, months), Excel (segments + All + Monthly), page with filters + Monthly + print, menu once final, step 4 link, CCO Home / Control Tower link. Tests: demo-run Final plan test (totals to the cent and unit, scope per role, export = screen, read-only), ux-flow menu. Browser (UAT demo, AR): menu, header, not-final list, 12 rows + 5 subtotals + 2 segment totals, Monthly. Also fixed: demo file downloads failed in the built server (fixture path) — now read the committed files, tested.
- [ ] 4 push: origin = https://github.com/nahnagib/STAP-BMH.git; secrets scan clean (only test-DB fixture passwords; no .env/dump ever committed). Push with prompts disabled; stop if credentials are asked.
- Commits: f7677af (1), 0d4bf39 (2), 04a669b (3), then the visual fixes + screenshots final-plan-* (headless Chrome over CDP at 1366×768, own demo visitor — the extension could not capture while the Chrome window was hidden).
- Resume here: RETURNED_STEP done and pushed to origin feature/stap-2027 (not main). UAT 4315 runs the demo. 4310 untouched. Open: nothing; next work waits for the user.

## Demo Home crash (DEMO_HOME_CRASH_FIX_PROMPT, 2026-12-05) — done
- Cause: ControlTower (Admin Home) had a useState after its early "loading" return (from 04a669b) → React #310. Fixed; tests/hooks-order.test.mjs guards every component (fails on the old code).
- The demo app has its own address /demo/app (/demo = landing; Continue → /demo/app); error pages with "Back to my demo" / "Home" (EN + AR).
- E2E `npm run e2e:demo -- http://localhost:4315`: 9 steps, then 6 demo people × EN/AR × light/dark, every menu item + Home + logo, /demo → Continue: 216 pages, 0 console errors, 0 problems.
- UAT can run on the network: `npm run uat:start -- --lan` (prints the links). The Windows firewall rule for TCP 4315 is the user's step (not done by Claude). UAT runs in LAN mode now (http://192.168.50.82:4315).
- Full suite 476 in 9 groups + smoke 3/3 · lint · build. Real-app Home per role not browser-walked (same components; smoke covers the server).
- Resume here: next prompt ADMIN_ONLY_STRUCTURE_AND_UPLOADS is taken by the other session (stap-local-b7). 4310 untouched.

## Admin-only structure, People & Teams, three template uploads (ADMIN_ONLY_STRUCTURE_AND_UPLOADS_PROMPT, 2026-12-05) — in progress
- Start: the Home crash fix was finished and committed by the other session (f45e65b, pushed); the Final plan prompt was already done (RETURNED_STEP). Coordinated with that session; it stopped working in the tree before this started.
- [x] 1 structure Admin-only (D-154): 403 STRUCTURE_ADMIN_ONLY on every team / person / Reports to change for every non-Admin role (people-teams, people/:key/reports-to, uploads, org/*, plan workforce POSTs except complete/reopen); My Team read-only with "Teams and people are managed by the Admin…" + the Admin's name. Teams created by Directors: **none** on 4310 or UAT (0 TEAM_CREATED by a non-Admin).
- [x] 1.4 request a new position (D-155): the feature existed (Add a new hire); now a request (hire_request) approved / rejected (comment) by the Admin on People & Teams › Requests.
- [x] 2 Admin › People & Teams (D-156): menu "Users" → "People & Teams" (Teams · People list/tree · Requests · Logins); checks = the template README; open-plan confirmation; plans still in Admin setup follow the structure (rebuilt). Export example tested end to end (Name X on the Director's Split, Name X → Name 1, Name 2, Me).
- [x] 3 structure upload (D-157): template + older format, example rows ignored, preview/problems/tree/plans, versions + restore.
- [x] 4 sales history: template download, Unit column (one per company = company setting; mixed/other blocks), golden file still uploads.
- [x] 5 prognosis upload + Calculated/Uploaded switch (D-158): Σ check, compare page, label "calculated / uploaded {date}", vs prognosis % follows.
- Migration 029 (additive; down script refuses while data is stored): applied to stap_test and stap_uat; **not** to stap (4310).
- **Disk full incident (05/12/2026 ~14:30):** C: reached 0 GB; Docker's disk gave I/O errors and the STAP database went down (4310 + 4315). Cause: 524 `STAP-test-*.dump` files (8.3 GB) in the real backups folder — the plan-delete safety backup (D-82) run by the tests. With the user's OK: deleted those test dumps, restarted Docker Desktop (wsl --shutdown); 4310 came back unchanged ("test 2027" Organisational review v1, 12 allocations, 9 scopes, 652 audit events). Fix: `scripts/test.mjs` now gives test runs a temporary BACKUP_DIR removed after the run. C: had 8.3 GB free afterwards — still low (Docker disk image 122.7 GB, Downloads 59.2 GB).
- Tests: full suite 490 in 9 groups (1 worker) + smoke 3/3 · lint · build. Committed a488e30.
- [x] 6a demo (D-159): demo templates (Export team), steps 1–2, demo accounts for uploaded people, guides EN/AR + PDFs. Tests: demo-files 5, demo-run 6, demo-guide 3 green. UAT 4315 (LAN): `scripts/e2e-demo.mjs` 216 pages (6 roles × EN/AR × light/dark), 0 console errors, 0 problems. Screenshots `admin-structure-*`.
- [x] 6b live 4310 (user's request): before-state recorded; backup STAP-main-2026-12-05T13-35-50-202Z.dump (572,400 bytes) restored into a scratch DB = identical; migrations 028 + 029 (additive); Stop/Start STAP → build 8fb7de1, schema 029, health ok; state after = before (only the schema line); "test 2027" unchanged; nothing uploaded or changed on 4310. Rollback: docs/implementation/GO_LIVE_ADMIN_STRUCTURE.md. UAT 4315 back in LAN mode (the LAN address is now 192.168.0.107 — the PC's network changed).
- Note: this docs commit moves HEAD past the build commit, so the next Start STAP rebuilds once (same app code).
- Resume here: done and pushed (feature/stap-2027). Next = the user's real uploads on 4310: structure → sales history → prognosis (if used); then a new plan on the Reports-to structure.
