# STAP — Demo plan for the team + root redirect (/ → /demo now, / → /login after the demo) (paste at the repo root)

Read first: `CLAUDE.md`, `docs/implementation/PROGRESS.md`, `docs/implementation/DECISIONS.md`. Open only the parts of `docs/specs/target-planning-2027.md` you need. This builds on everything already done (REDESIGN, FINISH_STAP, PLAN_DELETE, SPLIT_SCREEN_V3, PROGNOSIS_2027_RULES, VOLUME_PLAN_AND_SETUP).

**Before you start:** if any part of `VOLUME_PLAN_AND_SETUP_PROMPT.md` is still in progress, finish and commit it first, so the demo shows the current process (plan in volume, 8-number matrix, new Fill for me, new chart, Print as PDF). Run the full suite and the prognosis golden test; both must pass before you touch anything here.

Work and test on the test instance (port 4315). Never change live data yourself.

---

## Goal

Before we launch the real 2027 plan, the team must be able to **try the whole process themselves** on a demo plan: Admin setup → workforce → split target → submit → reviews → Admin gate → CCO → CFO → CEO → monthly targets. The demo is a **template to learn the process**, not a plan. Nothing done in the demo may ever reach the live plan, the live database, the live audit trail or live users.

While the demo period is running, the domain root `/` opens `/demo`. When the demo period ends, `/` opens `/login` and the demo is closed. Switching between the two must not need a code change or a redeploy.

---

## Part 1 — Demo mode is fully isolated

- **Separate data store.** The demo runs on its own database (or its own schema / DB file, whichever fits the current stack), never on the live one. Pick the simplest option the stack already supports and record it as a decision. Live tables, live plan versions and the live audit trail are never read or written by a demo request.
- **A demo session can only reach demo data.** Mark every demo session (`isDemo` on the session/token). The server picks the demo data store from the session, not from anything the browser sends. A demo token is refused on every live endpoint and a live token is refused on every demo endpoint. Add tests for both directions.
- **Per-person sandbox.** Several colleagues will try at the same time, so each visitor gets **their own copy** of the demo plan (cloned from the demo seed when they enter, keyed to their demo session), so one person's clicks never change another person's demo. Sandboxes expire after a configurable time (default 24 h of inactivity) and are deleted by a cleanup job. If per-person copies are not possible in this stack, fall back to one shared demo plan with a **Reset demo** button and a nightly automatic reset, and record why.
- **Same code, same engine.** The demo uses the real screens, the real calculation engine, the real workflow engine and the real authorization checks. No fake screens, no simulated approvals: the only differences are the data store, the demo banner and the role switcher (Part 3). Rule 1 of CLAUDE.md still applies.
- Record in DECISIONS.md: "Demo mode uses sample data in an isolated store. This is the only place sample data is allowed; production flows still have no mock data."

## Part 2 — Demo data (seed)

- A demo seed script creates one demo cycle **"DEMO 2027 — training only"** with the same shape as the real one: holding group, Majaal and Tika, B2B and B2C, the 4 segments, directors, senior managers, managers, team leaders, teams (including a team with no Manager and a Senior Manager who also sells), salespeople with 2024, 2025 and 2026 history, and two planned hires.
- **Use made-up names and scaled numbers, not real people or real sales.** The demo will be shown to people who may not be allowed to see colleagues' figures. Generate history so the prognosis engine produces sensible, round-ish results; keep units per company (no volume totals across Majaal + Tika). Put the seed in a fixture file (`docs/specs/fixtures/demo-seed.*` or the repo's equivalent), not in code.
- The seed is deterministic: running it twice gives the same demo. Add a test that the seed loads, the prognosis runs on it without blocking errors, and the 8-number matrix "Use prognosis" balances.
- Every demo user exists **only** in the demo store, with no password (they are reached through the role switcher, Part 3). No demo user can log in through `/login`.

## Part 3 — The /demo page and the role switcher

### 3a. `/demo` landing page
- Bilingual (Arabic RTL / English LTR, same language switch as the app), works on desktop and tablet.
- Short intro: what STAP is, that this is a **training demo**, nothing here is saved to the real plan, and when the demo period ends (date from config, shown as `dd/mm/yyyy`).
- The process as a simple numbered map with one line per step, in the real order: 1 Admin setup (8 numbers) → 2 Workforce (My Team, new hires) → 3 Director splits in volume → 4 Senior Manager / Manager / Team Leader split → 5 Submit up → 6 Reviews and Send back → 7 Admin gate → 8 CCO → CFO → CEO → 9 Monthly targets and My Target.
- A **"Start the demo"** button that creates the visitor's sandbox and opens step 1 as Admin. A **"Continue my demo"** button if the visitor already has a live sandbox.
- No login is required to enter the demo. Protect the endpoint that creates sandboxes with a rate limit (per IP) and a cap on active sandboxes (configurable), so the server can't be filled up.

### 3b. Inside the demo
- A **demo banner** fixed at the top of every page: "DEMO — training only. Nothing here is real or saved to the 2027 plan." in a colour that is clearly different from the live app, plus the demo end date.
- **Role switcher** in the banner: pick any demo user (grouped by role: Admin, Directors, Senior Managers, Managers, Team Leaders, Salespeople, CCO, CFO, CEO). Switching changes the demo session's user; the server still applies that user's real role and scope checks. This is how one person can play the whole chain.
- **Guided steps panel** (collapsible side panel): the 9 steps from 3a as a checklist, each with 2–3 lines on what to do, which role to switch to, and a "Take me there" link that switches role and opens the right page. A step ticks itself when the real state is reached (e.g. step 7 ticks when the Admin gate is passed), read from the workflow state, not from clicks.
- Include the important "try this" moments: leave a segment short and see Submit refused with the gap; Send back a team with a comment and see the approvals above it invalidated; CFO sends one scope back to the right owner; CEO approves and monthly targets appear.
- **Reset my demo** (back to the seed) and **Exit demo** buttons in the banner. Exit ends the demo session and returns to `/demo`.
- **Exports are watermarked:** Excel exports and Print as PDF from the demo carry "DEMO — not official" in the header/footer and in the file name (`STAP_DEMO_…`).
- Emails, notifications or any outside messages are **switched off** in demo mode.

## Part 4 — Root redirect and the demo period

- New settings (stored config, editable by the live Admin, with an environment-variable override for emergencies): `demoEnabled` (yes/no) and `demoEndsAt` (date and time, Africa/Tripoli time zone). The demo is **active** when `demoEnabled` is yes **and** now is before `demoEndsAt`.
- **`/` while the demo is active → `/demo`. `/` when it is not active → `/login`.** Do this on the server (or in the existing router/middleware that runs before the page renders), with a **302 / temporary** redirect and `Cache-Control: no-store` on the root response, so browsers and any proxy don't remember the old target after the switch. Never use 301.
- When the demo is not active: `/demo` and every demo endpoint redirect to `/login` with a short message "The demo period has ended"; creating new sandboxes is refused; existing demo sessions are ended on their next request; the cleanup job deletes the sandboxes (keep the seed so the demo can be reopened later).
- A logged-in live user who opens `/` while the demo is active still goes to `/demo` (that's the rule), but `/login` and every live page keep working normally throughout the demo period. Add a visible **"Go to the real app → Login"** link on `/demo`.
- The switch is automatic at `demoEndsAt`: no restart needed. Admin can also end it early (set `demoEnabled` = no) or extend it (change the date). Every change to these settings is audited in the **live** audit trail.
- Find where the domain is served (the app server itself, IIS / nginx / a reverse proxy config in the repo, `Start STAP.cmd`, etc.). If a proxy already redirects `/` somewhere, change it so the app decides; if that config is outside the repo, write the exact change needed in the report instead of guessing.
- Add an Admin card **"Demo period"** in the live Admin setup: status (Active / Ended), end date, number of active sandboxes, Enable/Disable, change end date, and "Reset all demo sandboxes".

## Part 5 — Team guide

Write `docs/DEMO_GUIDE.md` (English, plus an Arabic version `docs/DEMO_GUIDE.ar.md`): one page the team can read before trying. The link to use (the domain root), what the demo is for, the 9 steps with the role to switch to, the "try this" moments, how to reset, that nothing is saved to the real plan, and when the demo ends. Keep it short and plain; no technical words.

---

## Tests (must pass)
- **Isolation:** demo token on a live endpoint → refused; live token on a demo endpoint → refused; after a full demo run (setup → CEO approval → monthly targets) the live database, live plan versions and live audit trail are byte-for-byte unchanged (compare counts and a hash before/after).
- **Sandboxes:** two visitors in parallel; A splits and submits, B still sees the untouched seed. Reset returns to the seed. Expired sandboxes are deleted by the cleanup job. Rate limit and sandbox cap work.
- **Demo users** cannot log in through `/login`.
- **Role switcher:** switching to a Manager gives exactly that Manager's scope; the server rejects an action outside it even in demo.
- **Guided steps** tick from real workflow state.
- **Redirect:** active → `GET /` returns 302 to `/demo` with `Cache-Control: no-store`; `demoEndsAt` in the past or `demoEnabled` = no → `GET /` returns 302 to `/login`; `/demo` redirects to `/login` with the message; no restart needed between the two (change the setting, call again). Time zone respected (test a time just before and just after `demoEndsAt` in Africa/Tripoli).
- **Exports** from the demo carry the DEMO watermark and file name.
- Full suite + prognosis golden test + lint + typecheck + build green.
- Run end to end in the browser on the test instance: open `/` → `/demo` → Start the demo → follow the 9 steps with the role switcher, including one Send back and the CFO return → CEO approves → monthly targets → Print as PDF (watermarked) → Exit. Then set the end date in the past and open `/` → `/login`. Screenshots (EN + AR) of `/demo`, the banner with the switcher, and the steps panel into `docs/implementation/screenshots/`.

## How to work
- One commit per part, in this order: `feat(stap): isolated demo mode and sandboxes` · `feat(stap): demo seed` · `feat(stap): /demo page, role switcher and guided steps` · `feat(stap): root redirect and demo period settings` · `docs(stap): demo guide for the team`.
- Area tests while working; full suite + lint + typecheck + build before each commit. Update PROGRESS.md (5 lines, with a "Resume here" line) after each commit.
- Test instance only (port 4315); disable test logins afterwards. Ask before anything that touches live data or the live server/proxy config.
- Stop and ask only if isolation can't be guaranteed with the current stack (e.g. no way to use a separate data store). Otherwise choose the documented default, log it in DECISIONS.md, and continue.

## When done
Report in 15 lines max: commits; how the demo is isolated (which data store) and the proof that live data was untouched; per-person sandboxes or shared fallback (and why); test/lint/build results; where the domain is served and what you changed for the redirect (or the exact change I must make if it's outside the repo); decisions added; and the Admin steps for live: Stop STAP → Start STAP, check the build version, open Admin → Demo period, set the end date, enable, open the domain root and check it goes to `/demo`; to finish the demo: disable (or let the date pass) and check the root goes to `/login`.
