# STAP — UX Redesign + Submission Gate Fix

> **Rank names (D-89, 2026-12-01).** The screens now show new display names; codes are unchanged. Read this file with this mapping: Junior → Junior · Mid → **Executive Sales** (تنفيذي مبيعات) · Senior → **Senior / Assistant** (أول / مساعد) · Team Leader → **Manager** (مدير) · Manager / Sales Manager → **Senior Manager** (مدير أول) · Director → Director. Where this file says "Team Leader" the screen says "Manager"; where it says "Manager" or "Sales Manager" the screen says "Senior Manager".

Read `CLAUDE.md`, `docs/specs/target-planning-2027.md`, `docs/implementation/PROGRESS.md` and `docs/implementation/DECISIONS.md` first.

The calculations and workflow mostly work. The problem is that **a director was able to submit a channel plan whose employee targets do not add up to the reference target**, and the app is **too confusing for its real users**. Directors, managers and team leaders are sales people, not system people. They need to open the app and know straight away what to do next.

You have two jobs, done in this order:
1. **Fix the submission gate bug** (Part A). It is a correctness bug in a financial system and comes first.
2. **Redesign the whole user experience** (Part B) around one guided flow per person.

Keep the existing stack, calculation engine and workflow engine. This is mainly a frontend and workflow-guardrail rework. Do not rewrite formulas. If a page needs a number, get it from the existing backend services.

---

## Part A — Fix: nobody can submit a plan that isn't ready

### What happened (reproduce this first)
At the Admin technical gate, the check "Group, company and channel reconciliation" failed with:
- MAJAL B2B: employee targets 25,000,000 vs reference 30,000,000
- MAJAL B2C: employee targets 40,000,000 vs reference 70,000,000
- TEKA B2C: employee targets 25,714,285.71 vs reference 30,000,000

These plans had already been submitted by the directors and approved below. The mismatch should have been blocked at the **first** submission, not discovered at the Admin gate. Also, a director could open and work on a plan before the reference target for their channel was ready.

Write failing tests that reproduce both problems **before** you fix anything.

### Rules to enforce (backend, in the workflow engine, not just in the UI)
1. **No reference target, no work.** A director's workspace stays locked until the Admin has launched the cycle and frozen the reference version (reference target + ASP for every company-channel the director owns). The director sees a clear waiting screen: "Your 2027 target hasn't been published yet. You'll be notified when it is." No editing, no submitting.
2. **Same checks at every level.** Build one shared pre-submission check (`validateScopeForSubmission(scope, version)`) and run it on **every** submit: team leader, manager, director and Admin. The Admin gate reuses the same function on the whole group. A check that can fail at the Admin gate must be able to fail at the level where the problem was created.
3. **Per company-channel reconciliation at submit.** For the submitter's scope, for each company-channel cell: Σ employee + planned-hire targets = the target assigned to that scope, within tolerance D-10. Checked from canonical employee rows, never from stored subtotals. A director owning B2C must reconcile TEKA-B2C **and** MAJAL-B2C separately; one cell being over cannot hide another cell being under.
4. **Children before parent.** A scope can be submitted only when every direct child scope is APPROVED in the current version.
5. **Reference changes invalidate downstream work.** If the Admin changes a reference target after launch, create a new reference version, mark affected director scopes RETURNED_FOR_REVISION with an automatic system comment ("Reference target for MAJAL-B2C changed from X to Y"), and invalidate approvals above them (D-14).
6. **Stale screens can't submit.** Submit carries the plan version and reference version; the server rejects it if either is out of date.
7. **Clear error reasons.** When the server rejects a submit, it returns a structured list of problems (`code`, `scope`, `companyChannel`, `expected`, `actual`, `difference`, plain-language message in AR and EN). The UI shows these exactly; it never shows a generic "failed".

### Tests that must pass
- Director cannot open allocation or submit before reference v1 is frozen.
- Director cannot submit B2C when TEKA-B2C reconciles but MAJAL-B2C is 30,000,000 short (the exact screenshot case).
- Manager cannot submit with an unbalanced team; team leader likewise.
- Parent cannot submit while any child is not APPROVED.
- Reference change after submission returns the affected director scope and invalidates higher approvals.
- Submit with an old plan version or reference version is rejected.
- The Admin gate and the director submit return identical problem codes for the same data.

Commit Part A on its own (`fix(stap): enforce reconciliation and reference readiness at every submit`) once tests pass.

---

## Part B — Redesign: one simple, guided flow per person

### Design principles
- **"What do I do now?" is always answered.** Every user lands on a home page that shows their one next action as a big button. Not a dashboard of 14 KPIs.
- **A step-by-step flow, not a menu of features.** The core work is a fixed sequence: *See my target → Plan my team → Split my target → Submit*. Show it as a stepper at the top of the work pages, with each step locked until the previous one is done, and say why it's locked.
- **Problems are shown where they are, in plain words.** Never "employee targets 25000000.000000 vs reference 30000000.000000". Instead: "MAJAL B2B is **5,000,000 LYD short** (25,000,000 of 30,000,000 assigned)" with a button that takes you to the exact place to fix it.
- **Few choices per screen.** One main action per page. Secondary actions go into a "More" menu. Hide anything the user's role can't use (backend still enforces it).
- **Numbers people can read.** Thousands separators, currency, at most 2 decimals; large amounts can show short form (25.0M) with the full value on hover. Value first; Volume and ASP shown on demand, not in every cell.
- **Arabic and English**, RTL/LTR correct, user's language remembered. Write labels in everyday sales language ("Your target", "Your team", "Still to split"), not system language ("scope", "allocation entity", "plan version").
- **Colors mean one thing each:** green = done/balanced, amber = needs attention but not blocking, red = blocking, grey = locked/waiting. Always paired with an icon and text, never color alone.
- You may use as many pages and interactions as needed, but every page must pass this test: a sales manager who has never been trained can finish the page's job without help.

### Navigation (max 5 items for field users)
| Role | Menu |
|---|---|
| Director | Home · My Team · Split Target · Reviews · Monthly Targets |
| Manager | Home · Split Target · Reviews · Monthly Targets |
| Team Leader | Home · Split Target · Monthly Targets |
| Salesperson | My Target (annual + monthly + my history) |
| CCO / CFO / CEO | Approve · Explore (group → company/channel → team → person) |
| Admin | Setup (wizard) · Control Tower · Data · Users · Audit |

"Reviews" only appears for users with subordinates who submit to them. Items for steps that aren't open yet are shown greyed with a short reason, not hidden, so people understand the order.

### Page-by-page

**1. Home (every field role)**
- Greeting + where the plan stands in one sentence: "Your B2C target is ready. Next: plan your team."
- The stepper (See target → Team → Split → Submit → Approved), current step highlighted.
- One big primary button for the next action.
- A "Waiting on others" card: which subordinates haven't submitted, with how long they've been waiting and a "Send reminder" action.
- A "Returned to you" card at the top in red if anything was sent back, with the reviewer's comment shown in full.
- If the target is not published yet: the waiting screen from Part A rule 1, nothing else.

**2. See my target (director, manager, TL)**
- Big numbers: the target given to me, split by company-channel cell (for a director: TEKA-B2C and MAJAL-B2C side by side, plus total).
- Context under each: last year actual, 2026 closed, system forecast 2027, growth %. Simple bar comparing them.
- Button: "Start planning my team" (director) or "Start splitting" (manager/TL).

**3. My Team — workforce planning (director only)**
- One list of people grouped by manager/team, as cards or rows with name, grade, company, team, and a badge: Existing / New hire / Team Leader.
- Actions in plain words: "Add a new hire", "Move person", "Make team leader", "Create team". Each opens a small side panel with only the fields needed; effective months and strength score are calculated and shown, not typed.
- A checklist at the top that turns green item by item: "Everyone has a manager or team", "New hires have a joining date and grade", "Each team leader is valid", "No one appears twice". Clicking an unchecked item filters the list to the people causing it.
- Button "My team is ready" runs the workforce gate. If it fails, show the checklist problems, never a generic error.

**4. Split my target (director, manager, TL) — the main screen**
- **Balance bar pinned at the top**, one per company-channel cell: "MAJAL-B2C: 70,000,000 to split · 40,000,000 split · **30,000,000 left**". Red when under or over, green when balanced.
- Below it, only my **direct** reports (managers, teams, direct salespeople, planned hires), one row each: name, last year, forecast, **their target (editable)**, difference vs forecast. Expand a row to look at the people under it read-only.
- Quick helpers in a single "Fill for me" menu: "Use system forecast", "Split by forecast", "Split by last year", "Split equally". Always show a preview with the new balance before applying.
- Rows that are far from forecast get an amber flag and ask for a one-line reason inline (replaces the separate "Rows far from forecast (31)" section).
- Autosave drafts; show "Saved" quietly.
- The step's button is "Send to my team" (director/manager pushes targets down so subordinates can start). Submitting upward happens on the Submit page.

**5. Submit (every level)**
- A pre-flight checklist from the shared backend check (Part A rule 2), each item green or red with plain text and a "Fix it" link that opens the exact row on the Split page or the exact person on My Team.
- Includes "All your team has submitted and you approved them" with the names of anyone missing.
- The Submit button is disabled until everything is green, and the reason is written right next to it ("2 things to fix before you can submit"). Never a grey button with no explanation.
- After submit: confirmation, what happens next, and who reviews it.

**6. Reviews (manager, director)**
- A list of plans submitted to me, each with a status pill and a **problem count**.
- Opening one shows a **review page built around problems first**:
  - Top: "Looks good" (green) or "3 things need attention" (amber/red), each item in plain words with the person/team it concerns.
  - Then a compact comparison: their total vs what I gave them, per company-channel; growth vs last year; biggest changes vs forecast.
  - Then the tree of their people, where every row with a problem has a red/amber dot and the path to it is highlighted, so the reviewer can see *where* the problem is without searching.
- Two clear buttons: **Approve** and **Send back**. "Send back" opens a dialog **pre-filled** with the affected scope and the detected problems as the comment draft; the reviewer can edit, then send. The comment is mandatory.

**7. Approve (executives) and Control Tower (Admin)**
- Same "problems first" layout as Reviews, at group level: the matrix TEKA/MAJAL × B2B/B2C as four tiles, each green or red with the gap shown in words ("MAJAL B2C: 30,000,000 short").
- Clicking a red tile drills down to the director → manager → team → person where the gap comes from, and offers "Send back to [owner name]" with the problem pre-filled.
- Executives see CCO → CFO → CEO progress as a simple 3-step line with names and dates.
- Admin Control Tower: one row per director/manager/TL showing their step on the stepper and how long they've been on it. Problems listed by owner. "Pass the gate" button behaves like Submit: disabled with reasons, each with a link to the owner.
- Fix the existing Admin gate display: formatted numbers, difference shown, owner named, and a "Send back to owner" action per failing line.

**8. Setup wizard (Admin)**
Turn the Admin setup pages into a linear wizard: Cycle settings → Historical data check → Reference targets & ASP (the 2×2 matrix with live totals) → Seasonality check → Assign directors & executives → Review & Launch. Each step shows ✓ or what's missing. Launch is the only place the reference version gets frozen. The detailed configuration pages stay available under "Advanced".

**9. Monthly Targets and My Target (after CEO approval)**
- A simple 12-month bar chart plus a table, annual total at the end, for me and (for managers) each of my people.
- Salesperson page: my annual target, this month's target, and my history. Nothing else.

### Notifications
In-app (and email if the app already sends email): target published to you, your team sent you their plan, your plan was sent back (with comment), your plan was approved, reminder when a step has been waiting more than N days (configurable).

### Things to remove or merge
- Separate pages that each show a piece of the same job (e.g. separate allocation pages for teams vs direct employees, separate revision-request pages) — merge into the pages above.
- Raw decimal output, internal codes and status enums shown to users.
- Buttons that are visible but do nothing for the current role or state.
Keep the old pages reachable only from "Advanced" (Admin) until the new flow is verified, then remove them in a final commit.

---

## How to work
1. **Phase 0:** inspect the current routes, pages and components; list every current page and map it to its new home (or "removed"). Write this to `docs/implementation/ux-redesign-map.md`. Then continue without waiting.
2. **Part A** (bug fix + tests) → commit.
3. **Part B in slices**, each slice buildable and committed: (1) shared layout, navigation, number formatting, stepper; (2) Home + waiting screen; (3) My Team; (4) Split Target; (5) Submit; (6) Reviews; (7) Executive Approve + Admin Control Tower; (8) Setup wizard; (9) Monthly/My Target; (10) cleanup of old pages.
4. For each slice: component tests for the key states (locked, empty, problems, balanced, submitted, returned) and one end-to-end test of the happy path for that role. Run lint, typecheck, tests and build before committing.
5. Take screenshots of each new page in English and Arabic at desktop and tablet widths and save them in `docs/implementation/screenshots/`. Look at them yourself and fix anything cluttered, misaligned or unclear before moving on.
6. Update `PROGRESS.md` after every slice.

### End-to-end acceptance scenario (must pass at the end)
1. Director logs in before launch → sees "target not published yet", cannot edit.
2. Admin completes the setup wizard and launches.
3. Director sees B2C target split into TEKA-B2C and MAJAL-B2C, plans the team, marks team ready.
4. Director splits the target leaving MAJAL-B2C 30,000,000 short → Submit page shows that exact problem with a "Fix it" link; submit is blocked (UI **and** API).
5. Director fixes it, sends targets down; manager and TL split and submit; manager sends one team back with a pre-filled comment; TL fixes and resubmits.
6. Director reviews, sees no problems, submits to Admin.
7. Admin gate shows all green; passes to CCO → CFO → CEO; CFO sends one scope back; it routes to the right owner; approvals above are invalidated and redone.
8. CEO approves; monthly targets appear for everyone; salesperson sees their annual and monthly target.

## When you finish
Write `docs/implementation/UX_REDESIGN_REPORT.md`: pages before vs after, what was merged or removed, the Part A fix and its tests, test and build results, screenshots index, and anything not done. Do not claim anything works that you did not run and verify.
