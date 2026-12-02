# STAP — Fix plan delete (still failing), Admin plan control, and free target split

Read first: CLAUDE.md, docs/implementation/PROGRESS.md, docs/implementation/DECISIONS.md. Open only the parts of docs/specs/target-planning-2027.md and docs/specs/ux-redesign.md you need.

Do this before any remaining work in `docs/specs/finish-stap.md`. Work and test on the test instance (port 4315). Never change live data yourself; the Admin deletes on the live app through the UI once the fix is in. Copying the live database into the test instance to reproduce the bug is allowed (read the live file, never write to it).

## Part 1 — Bug: deleting plan "2027" still does nothing

What happened (latest): the Admin was given these steps: (optional) restart with Stop STAP.cmd → Start STAP.cmd; log in as Admin on http://127.0.0.1:4310; open the plans list (Setup → step 1 Cycle settings → plans list, or Admin setup → Plans on the old build); choose Delete on "2027"; check the preview; type 2027; confirm. The Admin did this and nothing was deleted. Plan "2027" is still there. The Admin wants to delete it and start the 2027 plan over.

So either the current code was never running on the live app, or the delete does not work on the live data. Find the real cause before changing anything. Do not report "fixed" until you have proved the delete works on a copy of the live database.

Check at least:
- Which build is live? Compare what port 4310 is serving with git log. Does Start STAP.cmd rebuild the frontend and backend, or does it start an old build output? If the restart was "optional" and the Admin skipped it, the old screens were used. Make Start STAP.cmd always run the current build (build if out of date), and show the build version/commit in the Admin screens so the Admin can see which version is running.
- Reproduce on live data: copy the live database into the test instance, then delete "2027" through the UI (browser test). Live data may differ from test data: launched/submitted versions, approvals, monthly targets, workforce snapshots, forecasts, comments, reminders, duplicate plans for the same year, a plan whose name and year differ.
- Does the Delete button call the API? Check the network request and the server log.
- Does the server refuse without telling the UI? Look for: a status guard (launched/submitted/approved/finalized), a foreign key from child rows, a soft-delete flag the list ignores, a transaction that rolls back silently, a typed-confirmation mismatch (spaces, Arabic digits, case, name vs year), a backup step that fails and aborts, a permission check that doesn't treat this Admin as Admin.
- Does the UI show success or nothing while the data did not change?

Write a failing test that reproduces the real cause before fixing it.

Fix rules:
- Delete removes the plan and everything that belongs to it (all versions, reference targets, workforce plan and snapshots, forecasts for that plan, allocations, approvals, returns and comments, monthly targets, notifications/reminders) in one transaction. All of it goes or nothing does.
- Keep: sales history, employees, users/accounts, org data that isn't plan-specific, and the audit trail. Write an audit record (who, when, plan name/year, counts removed, backup name).
- Take a database backup before deleting, name it in the confirmation, and stop with a clear message if the backup fails.
- If the delete fails for any reason, the UI shows the exact reason in plain words (EN + AR). Never a silent failure, never "success" when nothing changed.
- After delete, the plans list refreshes and the plan is gone; users who had it open see "This plan was deleted by the Admin".
- Proof: on the copy of the live database, delete "2027" through the UI, confirm in the database that the plan rows are gone and history/users/audit remain, then create a new 2027 plan straight away. Include this result in the report.

## Part 2 — Rule: the Admin can delete plans and start new plans at any time

Standing business rule. Record it in DECISIONS.md as a new decision. It overrides invariant 18 ("Finalized plans immutable") for the Admin's delete action only; nobody else can change a finalized plan.
- Delete at any stage: draft, launched, workforce planning, split, submitted, in review, Admin gate, executive approval, approved/finalized. No state blocks it.
- Only the Admin can delete. Every other role gets a 403 from the server, and the button is not shown to them.
- Safety, not blocking: before deleting, show a preview (versions, people with targets, allocations, approvals, monthly targets, current stage). If approved/finalized, say so in red. The Admin types the plan's year/name to confirm (accept Western and Arabic digits, trim spaces). Backup first.
- Start a new plan at any time: Setup → New plan is always available to the Admin, even while another plan exists or is in progress, including for the same year.
- If a plan for that year exists, the screen offers "Delete the existing 2027 plan and start over" (same delete flow, then continues into the wizard) or "Cancel". Never two active plans for the same year.
- After a delete the year is free immediately (no leftover unique key, cache or orphan rows).
- Tests: Admin deletes a plan in each stage (draft, launched, submitted, approved/finalized) → plan rows gone, history/users/audit intact, audit entry and backup name present. Non-Admin → 403, nothing changed. Delete then create the same year → works. Forced failure mid-delete → nothing removed, clear error. Wrong confirmation → refused with a clear message.

## Part 3 — Rule: managers and leaders can split their target any way they want

The only condition to submit is: the total they give their people = the target assigned to them (per company-channel cell, on Value, within tolerance D-10). Nothing else about the numbers blocks Submit.

Example: Manager 1 has 4 people and a 50,000,000 target. All of these are valid and must submit without any error: 50M on one person, 0 on the other three; 25M + 25M on two people, 0 on the other two; any 4 numbers that add up to 50M. What matters is that the full 50M is planned.

Change the shared check (validateScopeForSubmission) and the Split screen so that:
- Blocking (the only number check): Σ targets of the direct people/teams/planned hires = assigned target, for each company-channel cell the submitter owns (TEKA-B2C and MAJAL-B2C each balance separately). The Balance bar and the error show the exact gap ("MAJAL-B2C: 2,000,000 left to split").
- Allowed, never blocking: zero targets; everything on one person; targets far above or below forecast or last year; targets that ignore grade weights or strength scores; people with no history or forecast; any ASP-derived volume that follows from the value.
- Far-from-forecast: amber flag stays as information only. The "Reason" cell is optional and no longer blocks Submit (replaces the rule in finish-stap.md Step 3 and ux-redesign.md §4; reverses D-88's REASON_MISSING). Reviewers still see the flags and any reason given.
- Input hygiene only: a cell must be a valid number; negative numbers are refused as you type. Flag this in the report so the business can confirm.
- Keep the workflow order (children submitted/approved before the parent, current plan version); that is not a number check.
- Apply at every level that splits a target: Director, Senior Manager, Manager, Team Leader. The Admin gate and executive approvals use the same function and must not reject anything the levels below were allowed to submit.
- Tests: 4 people, 50M: all on one → OK; two → OK; four → OK. Total 49,999,000 or 50,001,000 (outside tolerance) → refused with the gap. Far-from-forecast with no reason → OK, flag kept. Same data passes the level submit and the Admin gate. Two cells, one unbalanced → refused, naming that cell. Run the 50M-on-one-person case end to end in the browser (Manager submits → approvals up to Admin gate) with no error.

## How to work
- One commit per part after tests pass: `fix(stap): plan delete…`, `feat(stap): admin can delete/start plans any time`, `fix(stap): only total=assigned blocks submit`.
- Area tests while working; full suite + lint + typecheck + build before each commit. Update PROGRESS.md (5 lines) after each commit.
- Test instance only (port 4315); disable test logins afterwards.

## When done
Report in 12 lines max: the real cause of the failed delete (and why the earlier steps didn't work on the live app), the proof on the copy of live data, commits, test/lint/build results, decisions to confirm (finalized-plan delete, negative numbers), and the exact steps for the Admin: restart with Stop STAP.cmd → Start STAP.cmd (required, not optional), check the build version shown in Admin, delete plan 2027, start the new plan.
