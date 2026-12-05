# STAP: Returned plan shows "Split" in red, Final plan report person by person, Approve / Send back go back to the previous page, push to GitHub (paste at the repo root)

Read first: `CLAUDE.md`, `docs/implementation/PROGRESS.md` ("Resume here"), `docs/implementation/DECISIONS.md`. This follows `DEMO_V2_FOR_TEAM_PROMPT.md`. If any part of the demo work is still open, commit it first (green suite), then start here.

Work and test on **UAT (4315)** and in the demo. **Don't touch or restart 4310.**

What we saw in the demo (Arabic, Omar Fadel · Majaal B2B, plan returned by Karim Haddad):
- The stepper shows "1. See my target ✓", **"2. Split my target ✓ Done" in green**, and "3. Review & request approval" in red with "Returned to you: read the comment".
- The plan was sent back, so the work to do is in step 2. Showing step 2 as green "Done" is wrong.

---

## Part 1: A returned plan makes "2. Split my target" red

When my plan is **Returned** (sent back to me):
1. Step **2. Split my target** turns **red**:
   - icon ↩
   - text "Returned: fix your split" (Arabic: "أُعيد: عدّل توزيعك")
   - the reviewer's name and the date under it
2. Step 3 is no longer red. It becomes **open/grey** ("Open after you submit again"), because there is nothing to do there until I fix and submit.
3. Clicking step 2 opens my Split screen, with the **comment shown at the top** in the same red box as on the review page ("Returned by Karim Haddad on 5 Dec 2026", plus the comment).
4. After I submit again, step 2 goes back to green "Done". Steps 3 and 4 follow the normal rules.
5. The same applies on Home ("Your plan was returned: fix your split") and in the menu badge.
6. It works in EN and AR, at every level of the tree, and in the demo.
7. Test: return → step 2 red and step 3 not red → resubmit → step 2 green.

## Part 2: Final plan report, person by person (after approval)

When a segment is **Finalised** (CCO approval), step **4. Approved** opens and leads to a new page: **"Final plan 2027"** (Arabic: "الخطة النهائية 2027").

1. **One table, one row per person × segment**, for everyone in the final plan, sorted by the Reports-to tree (Director → their people → their people).
   - **Columns:** Name · Reports to · Team · Company · Segment · 2024 · 2025 · 2026 Forecast · Prognosis 2027 · **Target 2027 volume (unit)** · **Target 2027 value (LYD)** · ASP · vs 2026 Forecast % · vs prognosis % · Justification.
   - Value and volume follow the same display rules as the Split screen (value with volume @ ASP under it).
   - **Subtotal rows** per manager and per segment. Group total in LYD only (never add different units).
   - A **"Monthly"** switch shows Jan … Dec target columns for each person (target × seasonality), with the same totals.
2. **Filters:** company, segment, manager (the whole subtree), team, search by name.
3. **Who sees what** (checked on the server):
   - **CCO and Admin:** everyone.
   - **A person with people under them:** themself and their whole subtree.
   - **A salesperson:** only their own row (that is their "My target").
4. **Export:** Excel (one sheet per segment + a "All" sheet, the same columns, monthly sheet included) and Print as PDF (A4 landscape, header with plan name, version, approval date, approved by).
5. **Read-only.** The numbers come from the **approved plan version** (rule 6), never from a draft. Show at the top: "Final · approved by bilal (CCO) on … · version …".
6. **Where to find it:**
   - stepper step 4
   - a **"Final plan"** item in the menu (shown once at least one segment is finalised)
   - a link on the CCO Home
   - Before anything is finalised, the menu item is hidden and step 4 says "Opens after the CCO approves".
7. **Partly finalised plan:** show the finalised segments. The others are listed above the table as "Tika B2C: not final yet (with CCO)".
8. It works in EN and AR, in the demo too (watermarked exports), and at 1366 px with the Name column frozen.
9. Tests:
   - the totals equal the approved allocations to the cent and the unit
   - each role sees only its rows
   - the export matches the screen
   - the page reads the approved version, not later drafts

## Part 3: Approve / Send back take you back to the previous page

After clicking **Approve**, **Approve all**, **Send back**, or the CCO **Return to Admin** (after its confirmation, if it has one):
1. Do the action, then **go back to the page the user came from**, e.g. the Reviews list, the CCO segments table or Home. Show a short success message there ("Majaal B2B approved", "Plan sent back to Omar Fadel").
2. If there is no previous page (a direct link or a new tab), fall back to: Reviews for directors and managers, Approve for the CCO, the Control Tower for the Admin.
3. The row just acted on is **updated and highlighted** for a few seconds in the list. The list must not show old data, so refetch it.
4. **Submit** and **Request approval** keep the rule from the earlier prompt: they go to "3. Review & request approval".
5. Double-click safe: the button is disabled while the action runs. A second click never approves twice. The server checks the plan version.
6. Test: for each of these buttons, the user ends on the previous page and the list shows the new state. Check the fallback too.

## Part 4: Push to GitHub

1. Before pushing:
   - full suite + lint + typecheck + build + prognosis golden test, all green
   - PROGRESS.md "Resume here" updated
2. Check `git remote -v`.
   - **If a GitHub remote exists:** push the branch **`feature/stap-2027`** (`git push -u origin feature/stap-2027`).
     - Don't push to `main`.
     - Don't force-push.
     - Don't merge.
   - **If there is no remote, or the push asks for credentials:** stop and tell me. Don't create a repo or type a token yourself.
3. Before the push, check that no secrets go up:
   - no `.env`, `*.dump` backups or test passwords
   - `.gitignore` covers them
   - run a quick scan of what's tracked
   - If something sensitive is already committed, **stop and tell me**. Don't push it.
4. After the push, give me the branch URL and the last commit hash on GitHub.

---

## How to work
- Commits:
  - `fix(stap): returned plan marks the split step red`
  - `feat(stap): final plan report person by person`
  - `fix(stap): approve and send back return to the previous page`
  - then the push
- Area tests while working. Full suite before each commit. Walk in the browser on UAT and in the demo, EN + AR. Put screenshots in `docs/implementation/screenshots/final-plan-*`.

## When done
Report in 10 lines max:
- the commits and test results
- screenshots: the returned stepper, the Final plan page, and the Monthly view
- the push result: branch URL and commit, or why it stopped
- anything you need me to decide
