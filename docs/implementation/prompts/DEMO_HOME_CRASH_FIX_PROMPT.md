# STAP: FIX, the demo crashes when you click "Home" (paste at the repo root)

**Priority: do this before anything else.** If a step of `RETURNED_STEP_FINAL_PLAN_REPORT_PROMPT.md` is half done, commit or stash it cleanly first. Work on UAT (4315). Don't touch 4310.

## What happens (reproduced on UAT 4315, 5 Dec 2026)
1. Open `http://localhost:4315/demo` → **Start the demo** → the Admin setup page opens (URL `/demo?segment=…`). OK.
2. Click **Home** in the menu → the URL becomes `/demo` → **"This page couldn't load · Reload / Back"** (black screen).
3. Console:
   ```
   Uncaught Error: Minified React error #310
   at Object.useState … at t.useState (794-….js) at aY (714-….js:1:313366)
   ```
   React #310 = "Rendered more hooks than during the previous render": a hook runs only on some renders (after an early `return`, or inside an `if`).
4. Reload: `/demo` now shows the **landing page** ("Start the demo / Continue my demo"), not Home. The user is thrown out of the demo flow.

**Likely cause:** inside the demo, the Home link points to `/demo`, and `/demo` is also the landing page. The same component switches between "landing" and "app view" on the client and calls a different number of hooks in each branch.

## Fix
1. **Find the component** at `714-….js:1:313366`. Use a non-minified build or source maps to name it.
   - Move every hook above any early `return` / condition.
   - Or split landing and app view into **two separate components** (preferred), so each always calls the same hooks.
2. **Give Home its own address inside the demo:** e.g. `/demo/home`, or keep the normal app routes with the demo session. Never `/demo` itself.
   - `/demo` = landing page only.
   - Check every menu item, the logo, the stepper, "Take me there", the breadcrumb "STAP / …", the redirects after Submit / Approve (Part 5 of the earlier prompt and Part 3 of RETURNED_STEP…), and Exit demo.
3. **Inside an active demo session**, opening `/demo` shows the landing with **"Continue my demo"** clearly at the top. It never shows an error.
4. **Check all other links inside the demo** for the same problem. Click every menu item as each demo person: Admin, Director B2B, a manager, a salesperson, CCO. Do it in EN and AR, light and dark.
5. **Error page:** the "This page couldn't load" screen should offer **"Back to my demo"** (in the demo) or **"Home"** (in the real app), not only Reload / Back.

## Tests
- E2E: Start demo → click **Home** from each page in the menu, as each demo person → Home loads, no console error.
- E2E: in a demo session, open `/demo` directly → landing with "Continue my demo" → click it → back in the demo where I was.
- A test that fails on any console error (React error, uncaught exception) during the demo walk of the 9 steps.
- The same Home check in the real app (not demo) for every role.
- Full suite + lint + typecheck + build + prognosis golden test.

## How to work
- Commit: `fix(stap): demo home route and hooks order (React #310)`.
- Then rebuild and restart **UAT 4315 only**. Tell me "fixed" so I can try `http://localhost:4315/demo` again.
- Then continue `RETURNED_STEP_FINAL_PLAN_REPORT_PROMPT.md` (and its GitHub push).

## When done
Report in 6 lines max:
- the component and the cause
- what you changed
- the routes checked
- the test results
- the commit
