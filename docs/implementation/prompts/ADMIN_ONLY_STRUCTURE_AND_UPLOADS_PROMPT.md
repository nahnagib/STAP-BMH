# STAP: Only the Admin manages teams and people, plus three Excel uploads (structure, sales history, prognosis), in the demo and on the live version (paste at the repo root)

Read first: `CLAUDE.md`, `docs/implementation/PROGRESS.md` ("Resume here"), `docs/implementation/DECISIONS.md`, `STRUCTURE_REPORTS_TO_AND_PROGNOSIS_UPLOAD_PROMPT.md` (Parts 4 and 6), `DEMO_HOME_CRASH_FIX_PROMPT.md` and `RETURNED_STEP_FINAL_PLAN_REPORT_PROMPT.md`.

**Order:**
1. Finish and commit the demo Home crash fix, then the Final plan prompt, if they are still open.
2. Then do this prompt on UAT (4315) and in the demo.
3. Then put everything on the live version (4310), with Part 6 below.

The three upload templates are in `docs/implementation/templates/`:
- `STAP_Template_Structure.xlsx`: sheets README, Teams, People, Lists
- `STAP_Template_Sales_History.xlsx`: sheets README, Sales_Monthly, Assumptions, Lists
- `STAP_Template_Prognosis.xlsx`: sheets README, Persons, Cells, Lists

They are the **file format to accept**. Read their README sheets: the rules listed there are the upload checks. Grey italic rows are examples. The importer must **ignore or refuse rows that are still the example rows** (keys 54, 201, 202, 203 with "example" in Notes, or the same values), and say so in the preview.

---

## Part 1: Only the Admin creates or changes teams and people

Today Directors (and maybe managers) can create teams. From now on:
1. **Remove "New team", "Edit team" and "Add person / move person"** from every non-Admin screen: Director, manager, salesperson and CCO. That covers buttons, menu items, empty-state links and the "My Team" page actions.
2. **Server:** every create/update/delete on teams, people and Reports to returns **403 for non-Admin**, whatever the UI sends. Add tests for each role.
3. **Directors and managers still see** their people and teams, read-only. If something is wrong, they see one line: "Teams and people are managed by the Admin. Ask the Admin to change this." with the Admin's name.
4. **Planned hires / new positions** in a split (if that feature exists): a manager may still *request* a new position. It goes to the Admin as a request (Admin → People → Requests: Approve / Reject with comment). It only becomes a person or team when the Admin approves. If the feature doesn't exist, skip this and say so.
5. **Teams that Directors already created:** keep them, nothing is deleted. List them for the Admin (Admin → Teams, filter "Created by a Director") so the Admin can check, rename or close them. Write the audit record.
6. Record the decision (D-xx: structure is Admin-only).

## Part 2: Admin → People & Teams (screen)

One page, two tabs. Admin only.
- **Teams:**
  - Fields: Team key, name, company, segment, city, leader (searchable person), status, valid from.
  - Actions: add, edit, close. You can't delete a team that has people or targets. Closing it keeps the history.
- **People:**
  - Fields: Person key, name, email (login), company (Majaal / Tika / Group for a Director over both), segment, team, **Reports to** (searchable), position title, seller yes/no, status, joining date, left month, Odoo user IDs.
  - Actions: add, edit, set Left.
- **Org tree view:** Director → leader → people. You can click a person to edit. Drag-and-drop to change Reports to is optional, but always ask for confirmation.
- **Example to test:** the Admin adds the team **"Export"** (Majaal B2B), with leader **Name X** reporting to the **B2B Director**, then adds **Name 1** and **Name 2** in Export reporting to Name X.
  - Result: on the Director's Split screen, Name X appears as a row.
  - Name X's Split screen shows Name 1, Name 2 and "Me (my own sales)".
- **Checks** (server side, the same as the upload): unique keys, no loops, nobody reports to themself, Reports to must be Active, the leader must exist, each seller has an active team.
- **Changes during an open plan:** show a warning with the plans affected ("This moves Name 1 from Name X to Name Y: 2 plans change"). Then follow the existing rule (Part 4.3 of the structure prompt).

## Part 3: Upload the structure (Excel)

Admin → Data → **Upload people & teams**. The accepted format is `STAP_Template_Structure.xlsx`. Also keep accepting the old `Sales_Target_Structure.xlsx` format from the earlier import.
1. **"Download the template"** button: it serves the template file as it is.
2. **Preview before saving:**
   - teams and people added / changed / unchanged / skipped
   - problems per row (row number + text from the README rules)
   - the tree as it will be after the upload
   - the plans affected
3. **Load** is only possible with no blocking problems. Warnings (e.g. a seller with no history) don't block.
4. **Matched by key:** a row that's missing from the file is **not deleted** (the user sets Status = Left / Closed instead).
5. Each upload has a version and an audit record (who, when, file name, counts). The previous version can be restored if no plan has been submitted on top of it. Otherwise say why it can't be restored.

## Part 4: Upload the sales history (Excel)

This already exists from Part 6 of the structure prompt. Align it with `STAP_Template_Sales_History.xlsx`:
- **Download the template** button.
- New **Unit** column (one unit per company; the upload is blocked if mixed).
- **Assumptions** (cutoff year/month, ASP uplift) are offered for the cycle settings.
- **Replace by month**, versions, Recalculate prognosis, compare with Expected_Results when present.
- The golden file `STAP_Sales_Data_and_2027_Prognosis.xlsx` (no Unit column) must still upload. Take the unit from the company setting.

## Part 5: Upload the prognosis (Excel)

Admin → Data → **Upload prognosis 2027**. The format is `STAP_Template_Prognosis.xlsx`.
1. **Download the template** button.
2. **Persons** (one row per salesperson × company × segment) and **Cells** (the totals used for the check):
   - Block the upload if Σ persons ≠ Cells by more than 1 LYD, or the year ≠ the plan year.
   - Warn if your ASP differs from Value ÷ Volume by more than 0.5%.
3. Store it as an **uploaded prognosis** with source "Excel upload", the file name and the date, **separate** from the calculated prognosis (rule 6). Never overwrite the calculated one.
4. **Compare page:** uploaded vs calculated, per person and per cell, with the difference in LYD and %.
5. **Cycle setting "Prognosis used in the plan": Calculated (default) / Uploaded.** The Admin switches it, with a warning if any split has already started.
   - Every screen that shows "Prognosis 2027" shows which one it is (small label "calculated" / "uploaded 5 Dec").
   - "vs prognosis %" uses the chosen one.
6. Versions and audit records, as for the other uploads.

## Part 6: Demo and live

- **Demo:**
  - The demo Admin has the same People & Teams page and the three uploads.
  - Add demo versions of the 3 templates (made-up people) to the `/demo` downloads.
  - Update the guided steps:
    - step 1 = upload the sales history (and optionally the prognosis)
    - step 2 = upload / check people & teams, including the "Export" example
  - Directors in the demo can't create teams.
  - Update `DEMO_GUIDE.md` / `.ar.md` and their PDFs.
- **Live (4310): I'm asking you to put this release on 4310**, together with everything since 8bb5ff4 (Split cleanup, Reports to, uploads, demo v2, the Home fix, Final plan). Steps:
  1. All tests green on UAT, plus the browser walk on UAT (EN + AR) as Admin, Director, manager, salesperson and CCO.
  2. Read the state of 4310 and write it down: plans, stages, counts, the build.
  3. Back up: `npm run local:backup`. Give the name and size, and check the backup restores into a scratch database.
  4. List the migrations that will run (028 and any new ones).
     - **If any migration drops, renames or rewrites existing data, stop and ask me.**
     - Additive migrations (new tables/columns) are fine.
  5. Stop STAP → Start STAP. Check the build in the footer and /api/health.
  6. Compare the plans and states with step 2. "test 2027" must be unchanged (D-148).
  7. **Don't upload anything on 4310 and don't change people or plans.** The real uploads are mine to do.
  8. Write the rollback commands in a new `GO_LIVE_ADMIN_STRUCTURE.md`.
- **Then push to GitHub:** branch `feature/stap-2027` only, no force-push, no merge. First check that no `.env`, `*.dump` or passwords are tracked. If there is no remote or it asks for credentials, stop and tell me.

---

## Tests
- Non-Admin (Director, manager, salesperson, CCO): no team/person buttons, and every structure API returns 403.
- Admin page: the "Export" example works end to end, and the Split screens show the new rows. Loops, self-reporting and inactive Reports to are refused.
- Structure upload:
  - the template uploads
  - the example rows are refused or ignored
  - preview, problems and the tree view work
  - re-upload doesn't duplicate, and missing rows are not deleted
  - version and restore work
- Sales history upload: Unit column, mixed units blocked, the golden file still uploads, Expected_Results ✓.
- Prognosis upload: Σ check blocks, the compare page works, the Calculated/Uploaded switch changes "vs prognosis %", and the label shows the source.
- Demo: the guided steps tick, the templates download, Directors can't create teams.
- 4310: the state is the same before and after the deploy (counts + "test 2027"), the build is correct, the health check is OK.
- Full suite + lint + typecheck + build + prognosis golden test.

## How to work
- Commits:
  - `feat(stap): structure is admin-only`
  - `feat(stap): admin people and teams page`
  - `feat(stap): structure upload with template`
  - `feat(stap): sales history template and unit`
  - `feat(stap): prognosis upload and source switch`
  - `feat(stap): demo uses admin structure and uploads`
  - `docs(stap): go-live admin structure`
  - then the push
- Put screenshots in `docs/implementation/screenshots/admin-structure-*`: the People & Teams page, the tree, the three upload previews, and the compare page.

## When done
Report in 12 lines max:
- commits and test results
- the teams created by Directors that you found (count, names)
- whether the planned-hire request exists
- the 4310 deploy: backup, migrations, build, before/after match
- the GitHub branch URL and commit
- what I need to do next (my real uploads, in order: structure → sales history → prognosis if used)
