# UX Redesign + Submission Gate Fix — Final Report

Spec: `docs/specs/ux-redesign.md`. Work on branch `feature/stap-2027`, Part A + slices 1–10 (D-83 … D-95),
rank names renamed in D-89. Date of this report: 2026-12-02. Everything below that says "verified" was run in
this session or is quoted from the commit's PROGRESS entry where it was run; nothing here is claimed without a run.

Rank names (D-89) are used throughout: on screen the Team Leader role is **Manager**, the Sales Manager role is
**Senior Manager** (codes unchanged).

---

## 1. Part A — the submission gate fix (D-83, `fix(stap): enforce reconciliation and reference readiness at every submit`)

**Bug:** a director could submit a channel plan whose employee targets did not add up to the reference target
(MAJAL B2B 25M vs 30M, MAJAL B2C 40M vs 70M, TEKA B2C 25.7M vs 30M); the gap was found only at the Admin gate.
A director could also work before the reference target was published.

**Fix (backend, workflow engine):**
- One shared check `validateScopeForSubmission` (`lib/cycle/submission.mjs`) runs on **every** submit (Manager,
  Senior Manager, Director) and on every plan at the Admin gate — same problem codes at every level.
- Per company-channel reconciliation from canonical employee rows (Σ people + planned hires = the scope's target,
  tolerance D-10); one cell over cannot hide another cell under.
- No work before the reference is frozen: 409 `TARGET_NOT_PUBLISHED` on workforce, scopes, allocations, submit;
  the director sees the waiting screen.
- Children before parent (`CHILD_NOT_APPROVED`).
- A reference change after launch creates a new frozen reference version, returns the affected director with a
  system comment ("Reference target for MAJAAL-B2C changed from X to Y") and invalidates approvals above (D-14).
- Submit carries the plan and reference version; a stale screen gets 409 `STALE_VERSION`.
- Structured problems (`code`, `scope`, `companyChannel`, `expected`, `actual`, `difference`, `messages.en/ar`);
  the UI shows them as written. Later additions: `REASON_MISSING` (D-88), `fix` deep links via
  `GET scopes/:node/preflight` (D-90).

**Tests** (`tests/cycle-submit-gate.test.mjs`, written failing first, 8 tests):
1. Director cannot open, change or submit before reference v1 is frozen.
2. The exact case: TEKA-B2C reconciles, MAJAL-B2C 30,000,000 short → Director cannot submit.
3. The Admin gate and the director submit return identical problem codes for the same data.
4. A people-level shortfall blocks even when the Director's own split balances (canonical rows).
5. Senior Manager and Manager cannot submit an unbalanced team; a parent waits for every child.
6. A stale screen (old plan or reference version) cannot submit.
7. A reference change after submission returns the director and invalidates the approvals above.
8. Empty target blocks, explicit 0 is allowed, a hire with no eligible month gets 0 automatically (D-75).

---

## 2. Pages before vs after

Before: one route with ~20 screens: the cycle page's tabs (dashboard, setup, matrix, workforce, allocation,
reviews, monthly, mine, audit) plus separate Teams, Reports, Setup (plans, org, rules, accounts, import, history,
email, legacy planning/inbox) and Activity views — the same menu for most roles.

After — menus per role (`lib/ux/flow.mjs` `menuFor`, ≤ 5 items for field roles):

| Role (screen name) | Menu |
|---|---|
| Director | Home · My Team · Split Target · Reviews · Monthly Targets |
| Senior Manager | Home · Split Target · Reviews · Monthly Targets |
| Manager | Home · Split Target · Monthly Targets (Reviews only if someone submits to them) |
| Salesperson | My Target |
| CCO / CFO / CEO | Approve · Explore · Monthly Targets |
| Admin | Setup (wizard) · Control Tower (+ Monthly Targets) · Data (+ Advanced) · Users · Audit |

Work pages share the stepper *See my target → Plan my team (Director) → Split → Submit → Approved*.

| Old screen | Now |
|---|---|
| cycle › dashboard | merged into Home (field roles), Explore (executives); Admin: kept under Data › Advanced "Plan figures" |
| cycle stepper + next-step notice | Home + shared Stepper |
| cycle › setup + setup guide | **removed** → Setup wizard (6 steps, D-93) |
| cycle › matrix | **removed** as a tab → wizard step 3; executives → Approve tiles |
| cycle › workforce | Director → My Team (D-86); Admin: kept under Data › Advanced "Workforce details" |
| cycle › allocation | Split Target, Excel style (D-88); executives read-only drill-down; Admin: Data › Advanced "Splits by level" |
| cycle › reviews | **removed** → Submit page (D-90), Reviews (D-91), Control Tower and Approve (D-92) |
| cycle › monthly | **removed** → Monthly Targets for every role (D-94) |
| cycle › mine | merged into My Target (D-94) |
| cycle › audit | merged into Admin Audit page ("Plan changes" tab) |
| teams | **removed** from menus; Admin: Data › Advanced "Teams 2026" |
| reports | Explore (executives), Data › Reports (Admin); removed for field roles |
| setup › plans | merged into wizard step 1 |
| setup › org, rules, import, history, email | Data tabs |
| setup › accounts | Users |
| setup › legacy planning / inbox | kept read-only under Data › Advanced (old 2027 cascade, deprecated D-21) |
| activity | Audit tab "Activity log" |

**Removed in slice 10 (D-95):** the older Reviews view, the setup guide and Cycle setup tab, the matrix tab, the
Monthly level table, the cycle "Advanced" tab row, the executives' secondary tabs, field-role Teams/Reports,
the Admin setup header/Plans tab, the Legacy tools panel, 39 unused i18n keys. UI only — every API endpoint,
table and audit record kept.

New server reads for the pages (no new formulas; all numbers from the existing engines): `home`, `remind`,
`workforce` checklist, `scopes/:node/send`, `scopes/:node/preflight`, `reviews`, `reviews/:node`, `approve`,
`tower`, `references/preview`, `targets`, `targets/:node`, `targets/group`, `targets/export`.

---

## 3. End-to-end acceptance scenario — `tests/ux-acceptance.test.mjs`

One plan driven through the endpoints the new pages call (against `stap_test`). Result of this run: **8/8 pass**.

| # | Step | Result |
|---|---|---|
| 1 | Director before launch: Home = waiting screen ("hasn't been published yet"), stepper/menu locked; workforce, split, allocations, submit → 409 TARGET_NOT_PUBLISHED | pass |
| 2 | Admin: wizard states from `guide` (references missing → done), live totals via `references/preview`, accept provisional, launch (field roles notified) | pass |
| 3 | Director Home shows TEKA-B2C 30,000,000 + MAJAL-B2C 70,000,000; Home button = Plan my team; adds a planned hire; checklist 4× green; "My team is ready" (both directors) → TARGET_ALLOCATION | pass |
| 4 | MAJAL-B2C split 30,000,000 short: preflight lists exactly one NOT_RECONCILED for MAJAAL-B2C (expected 70M, actual 40M, diff −30M, EN/AR text) with `fix` → Split, this scope, MAJAL-B2C cell; **submit API refuses 422** with the same codes; "Send to my team" refused (NOT_BALANCED) | pass |
| 5 | Director fixes and sends down; Senior Managers split, submit, approved by the B2B Director; the Manager (Samar) submits to the named Director; Director sends her team back with the `sendBackDraft` comment; it appears on her Home and Submit page in full; she fixes and resubmits | pass |
| 6 | Director's review page has no red problems → approves; both directors' preflight empty → submit to Admin → ADMIN_REVIEW | pass |
| 7 | Control Tower: at gate, every check green, canPass → gate; CCO sees 4 green tiles, approves; CFO sends Muhaned's plan back → RETURNED to Muhaned (comment on his Home only), B2B director approval invalidated, B2C kept, CCO approval redone; redo up to CFO | pass |
| 8 | CEO approves → FINALIZED; Monthly Targets have figures for both directors, a Senior Manager, the Manager, the CEO and the Admin; salesperson menu = My Target only, sees own annual, this month, 12 months summing to the annual; another person → 403 | pass |

User-facing text checked for D-89: role labels `Manager` / `مدير` and `Senior Manager` / `مدير أول`; problem
messages and the send-back draft carry no old rank name.

Adaptation: the fixture has no Senior Manager with a led team below, so step 5's "send one team back" is done by
the B2C Director on the Manager's team (same Reviews page and endpoints). Bugs found by the scenario: none
(one wrong assumption in the test itself — the salesperson menu id is `mytarget` — corrected in the test).

---

## 4. Verification results (this session)

| Check | Result |
|---|---|
| `npm test -- ux-acceptance` | 8/8 pass (≈14 s) |
| `npm run lint` | 132 modules pass the syntax check |
| `npm run build` | OK (built into `.next-b`, then again into `.next-a` after the fix below) |
| Full `npm test` (run 1, before the fix) | **281/281 pass**, 0 fail, 323 s — confirms slice 10's last text fix (slice 10 had not re-run the whole suite) |
| Full `npm test` (run 2, final code) | **281/281 pass**, 0 fail, 407 s |
| `npm run smoke` against the test instance 4315 (9 logins: Admin, 2 Directors, Senior Manager, Manager, CCO, CFO, CEO, Salesperson) | 144 calls, 0 failing, slowest 233 ms (login) |

**Bug found and fixed in this pass:** the Admin's Audit › Activity log showed the old grade name "Mid" in the
"Planning rules" entry — the server wrote the rank weights and the seniority index with the grade codes
(`lib/org-admin.mjs` `setRules`). It now writes the D-89 labels (`gradeLabel`), e.g. "Executive Sales 1";
assertion added in `tests/plan-suggest.test.mjs`. Entries already in the log are not rewritten (append-only), so
older "Planning rules" entries on the test instance still read "Mid".

---

## 5. Screenshots index (`docs/implementation/screenshots/`)

All taken on the test instance (http://127.0.0.1:4315, `stap_uat`), EN/AR at 1440 and 900 px unless noted.

| Slice | Files |
|---|---|
| 1 Layout, menus | `s1-admin-*`, `s1-director-*`, `s1-manager-*` |
| 2 Home + waiting | `s2-waiting-director-*`, `s2-home-director-*`, `s2-home-manager-*`, `s2-home-teamleader-*` |
| 3 My Team | `s3-team-director-*`, `s3-team-b2b-*` |
| 4 Split Target | `s4-split-director-*`, `s4-split-seniormanager-*` (2) |
| 5 Submit | `s5-submit-director-*` |
| 6 Reviews | `s6-reviews-list-*`, `s6-reviews-page-*` |
| 7 Approve / Tower | `s7-approve-*`, `s7-tower-*` |
| 8 Setup wizard | `s8-wizard-references-*`, `s8-wizard-launch-*`, `s8-wizard-launched-*` |
| 9 Monthly / My Target | `s9-monthly-seniormanager-*`, `s9-mytarget-*`, `s9-monthly-locked-en-1440`, `s9-mytarget-locked-ar-900` |
| 10 Cleanup | `s10-admin-advanced-*`, `s10-director-menu-*` (EN/AR 1440) |

88 files in total. Missing: the executives' "my turn / all green" Approve state (tested, no screenshot); the
waiting-screen shots (`s2-waiting-*`) still show the older title; shots taken before D-89 (s1, s2) may show
old rank names in the user chip.

**UI walk-through (test instance only, http://127.0.0.1:4315, `stap_uat`, rebuilt and restarted on the final
build; temporary test password, deleted afterwards; `npm run test-accounts:disable` run at the end — 13 accounts
disabled).** Every menu item opened for each role in EN and AR; text scanned for old rank names, raw status/problem
codes, 6-decimal numbers and server errors:

| Login | Lands on | Menu | Role chip EN / AR | Result |
|---|---|---|---|---|
| Director (B2C) | Home (stepper) | Home · My Team · Split Target · Reviews · Monthly Targets | Director / — | clean EN + AR |
| Senior Manager (Muhaned) | Home | Home · Split Target · Reviews (greyed) · Monthly Targets | Senior Manager / مدير أول | clean EN + AR |
| Manager (Samar) | Home | Home · Split Target · Monthly Targets | Manager / مدير | clean EN + AR |
| Admin | Setup | Setup · Control Tower · Data · Users · Audit | Admin / المسؤول | clean except the Activity-log "Mid" entry (fixed above, old rows remain) |
| CFO | Approve | Approve · Explore · Monthly Targets | CFO / المدير المالي | clean; Explore stays English in AR (known) |
| Salesperson | My Target | My Target | Salesperson / مندوب مبيعات | clean; locked "appear after the CEO approves" with the CCO → CFO → CEO line and history |

Not scanned in depth: tabs inside Data and Audit (Plan changes tab — raw codes known, see §7). No new screenshots
were taken (no visual fix needed).

---

## 6. Rank names — for business confirmation (D-89)

Display labels only; codes, DB values, permission role strings, grade weights and workflow unchanged.

| Code | Old screen name | New English | New Arabic |
|---|---|---|---|
| grade `Junior` | Junior | Junior | مبتدئ (unchanged) |
| grade `Mid` | Mid | **Executive Sales** | **تنفيذي مبيعات** |
| grade `Senior` | Senior | **Senior / Assistant** | **أول / مساعد** |
| grade `Lead` (legacy) | Lead | Lead | قيادي (unchanged) |
| role `Team Leader` | Team Leader | **Manager** | **مدير** |
| role `Sales Manager` (MANAGER level) | Manager / Sales Manager | **Senior Manager** | **مدير أول** |
| role `Director` | Director | Director | مدير القناة (unchanged) |
| Salesperson / CCO / CFO / CEO / Admin | — | unchanged | مندوب مبيعات · الرئيس التجاري · المدير المالي · الرئيس التنفيذي · المسؤول |

⚑ The four bold Arabic labels need business sign-off.

---

## 7. Not done / open decisions

Business decisions (⚑ = needs a yes/no):
- ⚑ **Reason required again for far-from-forecast rows** (D-88 partly reverses D-72); switch is config
  `farReasonRequired` (default true).
- ⚑ **A red tile does not block Approve** for the executives (D-92); the Admin gate blocks those problems.
- ⚑ **Monthly Targets menu opens once the target is published** (before the CEO approves) to show who still has to
  approve (D-94, partly reverses D-84).
- ⚑ **Old cascade screens kept under Data › Advanced** (old 2027 cascade, old approvals inbox, Teams 2026, plan
  figures, workforce details, splits by level) — can they go? (D-95)
- ⚑ Arabic rank labels (section 6).
- The "team" item on Submit is blocking (D-83 rule) — confirm.

Known gaps:
- Activity log and Reports text are English-only (pre-existing).
- The cycle audit tab (Admin › Audit › Plan changes) shows raw action codes and before/after JSON.
- Split / Review grids are not virtualised (fine for tens of rows; revisit above ~500).
- No screenshot of the executives' "all green, my turn" Approve state.
- "No target" text for a Senior Manager names the Admin when the director is outside their view (pre-existing).
- Problems-by-owner on the Control Tower can be long when many child plans have no target yet.
- Check whether live references saved from a suggestion lost a digit before the `decimalInput` fix (D-93).
- Notifications: email (outbox) only for "target published", "targets sent to your team" and reminders.
  "Your team sent you their plan", "sent back (with comment)" and "approved" are shown in-app on Home only, with no
  email; the "waiting more than N days" reminder is manual ("Send reminder", cooldown `reminderCooldownHours`), not
  automatic. Filling a planned hire is still open (FINAL_REPORT §13).

Next: business confirmations above, then the go-live checklist in `PROJECT_SUMMARY.md` §7 (test plan on the test
instance → fixes → December data or accept provisional → launch → `npm run test-accounts:disable` → merge and
deploy).
