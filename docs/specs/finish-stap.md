# STAP — Finish the redesign (resume after power loss)

Read first: `CLAUDE.md`, `docs/implementation/PROGRESS.md`, `docs/implementation/DECISIONS.md`, `docs/specs/ux-redesign.md`. Open only the parts of `docs/specs/target-planning-2027.md` you need (search by §).

The laptop powered off in the middle of the last run. That run was doing: (1) the smoke-test fix for the two slow Admin downloads, (2) fixes from the screenshot review (My Team rows, Home target figures, manager waiting message), (3) slice 4 Split Target. Some of it may be half-done.

---

## Step 0 — Recover safely (do this before anything else)
1. `git status`, `git log --oneline -10`, `git stash list`. If git complains about a `.lock` file under `.git`, check no git process is running, then remove that lock file.
2. Look at any uncommitted changes (`git diff --stat`, then only the files you need).
   - If they are coherent and the tests for that area pass, finish that piece and commit it.
   - If they are broken or unclear, `git stash push -m "power-off WIP"` (never `reset --hard`, never delete work) and redo the step from PROGRESS.md.
3. Run lint, typecheck, the full test suite and the build once to know the starting state. Write the result in 3 lines at the top of PROGRESS.md.

---

## Step 1 — Finish what was in progress
- **Smoke test:** time-box 30 min to speed up the activity export and history template downloads (missing index, N+1, building the whole file in memory). If no clean fix: file downloads get their own 3 s budget, separate from the 1 s page budget, recorded in DECISIONS.md. The suite must be green.
- **Screenshot-review fixes** (one commit):
  - My Team: one compact row per person (name, grade, company, months with a target). Move / Make manager / Edit / Remove go in a "⋯" menu per row; Remove asks for confirmation. Teams are collapsible with a count in the header. Hide "strength" except in the edit panel, with a one-line plain explanation. Remove the "What to do next" bar.
  - Home: show the target figures above the main button (each company-channel + total, short format, full value on hover). Step 1 shows as done only once those figures are visible.
  - When a user is waiting: name who they're waiting for and what that person must do ("Waiting for Mohamed Eljhawi to finish team planning"). The Reviews menu item shows greyed with its reason for every role that will review later.

---

## Step 2 — Rename the ranks (display labels only)

| Today | New label (EN) | Kind |
|---|---|---|
| Junior | Junior | sales grade (unchanged) |
| Mid | Executive Sales | sales grade |
| Senior | Senior / Assistant | sales grade |
| Team Leader | Manager | management level |
| Manager | Senior Manager | management level |
| Director | Director | management level (unchanged) |

Rules:
- **Labels only.** Keep internal codes, enum values, DB columns, API fields, permissions, grade weights (0.75 / 1.00 / 1.25) and workflow logic exactly as they are. No migration. Put the mapping in one place (the translation files or a single label map) and use it everywhere: menus, badges, stepper text, messages, emails, exports, audit display.
- Watch the clash: the word "Manager" now means the old Team Leader. Search the UI strings for every "Manager", "Team leader", "TL", "Mid", "Senior" and make sure each shows the right new label. No screen may show the old names.
- Arabic: suggested labels — Executive Sales: تنفيذي مبيعات · Senior / Assistant: أول / مساعد · Manager: مدير · Senior Manager: مدير أول · keep the current Arabic for Junior and Director. List all new Arabic labels in the report so the business can confirm them.
- Add a test that renders the label map for every code in EN and AR and fails if any old label appears.
- Record as a new decision in DECISIONS.md. Update the role names in `docs/specs/ux-redesign.md` with a mapping note at the top (don't rewrite the whole file).

---

## Step 3 — "Excel style": make the work screens look like the 2026 plan workbook

The business plans today in an Excel workbook (one sheet per director/branch). Users know it and like it. The new screens must feel like that sheet: a plain grid, a small info block on top, a monthly split underneath. Simple, dense, no cards for row data. Keep the current structure (company × B2B/B2C). Do **not** add Territory, Distribution Channel or Branch.

### The 2026 sheet layout to copy
1. **Info block** (2-column key/value table at the top): Plan, Year, Company, Channel, Level, Owner, Status, Notes.
2. **Seasonality** (Month | Percent, Jan–Dec, Total = 100.00 with "OK"). In STAP this comes from the seasonality engine and is read-only for field users.
3. **People grid**, one row per person, header row with a filter arrow on each column:
   Person · Grade · Company · Vol Y-2 · Value Y-2 · Vol Y-1 · Value Y-1 · Forecast value · **Target Volume** · ASP (locked) · **Target Value** · vs forecast %
4. **Monthly split** under the grid: Month | % | Volume | Value, with a Total row equal to the annual figure. Shows the selected row, or the whole scope when nothing is selected.

### Grid behaviour
- Excel colour conventions: **blue text = you can edit**, black = calculated, grey cell = locked. Editable cells have a white background, everything else light grey.
- Type either Target Volume or Target Value; the other is calculated from the locked ASP (spec §8.1, server is authoritative). Totals row at the bottom of the grid, always visible.
- Keyboard like Excel: arrows move, Enter/Tab confirm and move, Esc cancels, Ctrl+Z undo (current session). Paste a column of numbers copied from Excel into consecutive rows. Numbers right-aligned with thousands separators.
- Sticky header row and sticky Person column. Column filters (grade, company, far-from-forecast). No pagination for a normal scope; virtualise rows if a scope is large.
- The Balance bar stays pinned above the grid, one per company-channel.
- Far-from-forecast rows: amber cell plus a "Reason" cell in that row (required before Submit).
- **Export to Excel** button producing a workbook with this exact layout (info block, seasonality, grid, monthly split), one sheet per scope. No import in this phase.

### Where to use this style
- Split Target (editable grid) — this is slice 4; rebuild it in this style if it already exists.
- Reviews and executive Approve — same grid, read-only, with the problem rows marked red/amber and a "Problems" filter.
- Monthly Targets and the salesperson's My Target — info block + monthly split table.
- My Team can stay as the compact list from Step 1.

---

## Step 4 — Remaining slices (from `docs/specs/ux-redesign.md`)
4. Split Target (Excel style, above) · 5. Submit · 6. Reviews · 7. Executive Approve + Admin Control Tower · 8. Admin setup wizard · 9. Monthly Targets / My Target · 10. Remove the old pages kept under "Advanced".
Then run the end-to-end acceptance scenario in `ux-redesign.md` (with the new rank names) and write `docs/implementation/UX_REDESIGN_REPORT.md`.

---

## How to work (keep token use low and survive another power cut)
- **Use one fresh subagent per step/slice.** Give it this file's relevant section plus PROGRESS.md; it returns a 10-line summary. Keep your own context small.
- Search before opening files; read only the lines you need; don't re-read files you just edited.
- Run the tests for the area while working; full suite + lint + typecheck + build only before each commit. Show only failing output.
- **Commit after every step and slice**, then update PROGRESS.md (done, next step, open questions — 5 lines). If the power goes again, nothing more than one slice is lost.
- Screenshots (EN + AR, 1440 and 900 px) only at the end of each slice, into `docs/implementation/screenshots/`. Look at them and fix clutter before committing.
- Test instance only (port 4315); disable test logins afterwards. Never touch the live data.
- Don't stop between slices. Stop only for a decision that changes financial results or needs a data migration. Otherwise choose the documented default, log it in DECISIONS.md, and continue.

## When everything is done
Report in 15 lines max: commits, test/lint/build results, what's left or failed, decisions I need to confirm (including the Arabic rank labels), and how to restart the live app (Start STAP.cmd).
