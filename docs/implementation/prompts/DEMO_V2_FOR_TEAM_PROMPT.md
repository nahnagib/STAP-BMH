# STAP: Demo version for the team, updated to the new process (paste at the repo root)

Read first: `CLAUDE.md`, `docs/implementation/PROGRESS.md` ("Resume here"), `docs/implementation/DECISIONS.md`, `DEMO_PLAN_PROMPT.md` (the first demo), `STRUCTURE_REPORTS_TO_AND_PROGNOSIS_UPLOAD_PROMPT.md` and `docs/implementation/PROGNOSIS_194M.md`.

**Goal:** before the real 2027 plan starts, I share a demo with the team so they understand the process by doing it themselves. The demo must show **today's process**:
- the Reports-to tree, with no acting roles
- one "2027 plan" column, "2026 Forecast", Seasonality "Fill for me"
- the Reviews warning bar and summary table
- the CCO as the only final approver, with the new CCO Home

Nothing done in the demo may ever reach the real plan, the real database, the real audit trail or real users.

---

## Step 0: Finish what is open, then check what the demo already has

1. Finish and commit **Part 6** (upload sales history) and **Part 4** (people by Reports to) from the last prompt. The full suite + lint + typecheck + build + prognosis golden test must be green.
2. Check what exists from `DEMO_PLAN_PROMPT.md`: isolated demo store, per-person sandboxes, `/demo` page, role switcher, guided steps, root redirect, Demo period card, `DEMO_GUIDE.md`. Tell me in 5 lines what is done, what is missing and what is now out of date. Then **update** it. Don't build a second demo next to the first.

## Part 1: The demo follows the new process

Update the demo seed, the steps and the texts to match the app as it is now:

| Old demo | New demo |
|---|---|
| Teams with Team Leader / Manager / Senior Manager / Director levels, "Acting as" | **Reports-to tree**: whoever has people under them splits for them. One manager who also sells has a "Me (my own sales)" row |
| Approval Admin → CCO → CFO → CEO | **Admin gate → CCO (final)**. No CFO, no CEO anywhere: not in the role switcher, steps, guide or screenshots |
| "Submit" page | **Reviews** with the warning bar above the table, Request approval in the bar |
| Two plan columns, "2026 (Closed)", Grade / level | One "2027 plan" column, "2026 Forecast", no grade column |
| Seasonality numbers only | Seasonality **Fill for me** (preview → Apply) |
| — | Admin **Upload sales history (Excel)** with preview and the ✓ check against expected results |

The **guided steps** (the checklist panel) become:
1. **Admin:** upload the demo sales history (a demo Excel file in the golden format, made-up names) → preview → Load → Recalculate prognosis → see the ✓ check.
2. **Admin:** check People / the Reports-to tree, set up the cycle, give the two Directors their targets.
3. **Director B2B:** split to his direct reports, use "Split the rest equally" and "Fill for me", then **Submit** → lands on Reviews.
4. **A manager under him:** split to his people, including "Me (my own sales)", fill Seasonality with "Fill for me", **Submit**, then **Request approval**.
5. **Director:** Reviews: read the summary table, **Send back** one plan with a comment, then approve it after the fix.
6. **Director:** Request approval when the bar is green.
7. **Admin gate.**
8. **CCO:** Home boxes (total in blue first), segments table, **Approve** = final. See the confirmation text.
9. **Salesperson:** My Target and the monthly targets.

Each step: 2–3 plain lines, which person to switch to, "Take me there". The step ticks from the **real workflow state**, not from clicks.

Keep the "try this" moments, updated:
- Submit refused while a segment isn't balanced.
- 0.83 rounding is accepted.
- Send back clears the approvals above it.
- The CCO returns one segment to the Admin with a comment.

## Part 2: Demo data

- **Made-up people and companies-like data, scaled numbers.** No real names and no real sales figures. Keep the same shape as the real one: Majaal and Tika, B2B and B2C, 2 Directors, about 6 managers, about 25 salespeople, a manager who also sells, a new hire with no history, a person who left in 2026.
- Build two demo files in the same formats as the real ones:
  - `demo-structure.xlsx`: like `Sales_Target_Structure.xlsx`, with Reports to.
  - `demo-sales-history.xlsx`: like `STAP_Sales_Data_and_2027_Prognosis.xlsx`, with Sales_Monthly through Nov 2026, Assumptions and Expected_Results.
  - Put them in `docs/specs/fixtures/demo/`. They are what the Admin uploads in step 1.
  - Also offer them as a **download** on `/demo`, so the team sees what the real files look like.
- The prognosis on the demo files must produce round-ish, sensible numbers (growth between 10% and 40% per segment). The demo Expected_Results must match the engine within 0.01 LYD. Add a test.
- The seed is deterministic, and demo users exist only in the demo store (no `/login`).

## Part 3: Make it easy for the team

- **`/demo` landing page** (EN + AR):
  - 3 lines on what STAP is
  - the process as 9 numbered steps (one line each)
  - "Start the demo" / "Continue my demo"
  - the demo end date
  - the two demo Excel downloads
  - "Go to the real app → Login"
- **Role switcher:** show people by **name and position in the tree**, e.g. "Sara Hadi · Director B2B", "Omar Saleh · reports to Sara". Not by technical role.
- **Each page gets a short "What is this page?"** (one collapsible line at the top, demo only), e.g. Reviews: "Plans your people sent you. Open one, approve or send back."
- **Demo banner** stays: "DEMO: training only. Nothing here is saved to the 2027 plan." It has the switcher, Reset my demo and Exit.
- **Watermark** on exports ("DEMO: not official", file name `STAP_DEMO_…`). No emails or notifications.
- Run the browser walk at 1366 px and on a tablet. Nothing should overflow.

## Part 4: Team guide

Update `docs/DEMO_GUIDE.md` and `docs/DEMO_GUIDE.ar.md`:
- one page, plain words, no technical terms
- the link, what the demo is for, the 9 steps with the person to switch to, the "try this" moments, how to reset, when the demo ends
- remove every CFO/CEO and "Acting as" mention

Also make a **PDF of the guide** (EN and AR), so I can send it on WhatsApp or by email.

## Part 5: Where the team opens it. Ask me before touching 4310

The team must reach the demo from their own PCs, at the domain root (`/` → `/demo` while the demo period is active, as in the first demo).

The demo needs the new code on **4310**. That means restarting 4310 and applying the new **additive** migration from Part 4. The real plan **"test 2027"** (created today at 19:39) lives there, and the Part 4.6 decision about it is still open. So:
1. Report the state of "test 2027" on 4310, read-only: stage, segments, allocations, submissions, approvals. If it is still at Admin setup with nothing split, say so.
2. Give me the options in 3–5 lines with what each keeps or loses. For example:
   - (a) restart 4310 with the new code and set "test 2027" up again on the Reports-to tree
   - (b) keep "test 2027" on the old structure until it's finished, and run the demo elsewhere
   - (c) another option you see
3. **Wait for my answer.** Then: back up (`npm run local:backup`), restart, check the build, enable the Demo period with the end date I give you, and check from **another PC on the network** (or with the PC's network address, not localhost) that `/` opens `/demo`.
4. Tell me the exact link the team should use (e.g. `http://<PC name or IP>:4310`). Also tell me whether the Windows firewall allows it and what to change if not. Don't change firewall or proxy settings yourself.

---

## Tests
- Isolation: a full demo run (upload → … → CCO final → monthly targets) leaves the real database, the real plans and the real audit trail unchanged (counts + hash before and after). A demo token is refused on real endpoints, and a real token on demo endpoints.
- Two people in parallel don't see each other's demo. Reset returns to the seed.
- Demo files: upload preview works, Expected_Results ✓ for every cell, prognosis growth 10–40%.
- No CFO, CEO or "Acting as" text in the demo (EN + AR).
- Guided steps tick from workflow state. "What is this page?" lines show only in demo.
- Root redirect: active → `/demo`; ended → `/login`; no restart needed.
- Full suite + lint + typecheck + build + prognosis golden test.
- Walk the 9 steps in the browser on UAT, EN and AR. Put screenshots of `/demo`, the switcher, the steps panel, Reviews, the CCO Home and a watermarked PDF in `docs/implementation/screenshots/demo-v2-*`.

## How to work
- Commits:
  - `feat(stap): demo follows reports-to tree and CCO-only approval`
  - `feat(stap): demo structure and sales history files`
  - `feat(stap): demo landing, switcher by name, page help`
  - `docs(stap): demo guide v2 + PDF`
- UAT (4315) for everything until I answer Part 5. Disable test logins afterwards.

## When done
Report in 12 lines max:
- what was already there and what you changed
- the commits and test results
- proof the real data wasn't touched
- the state of "test 2027" and your options (Part 5)
- the guide PDFs (path)
- what I must do to open it for the team
