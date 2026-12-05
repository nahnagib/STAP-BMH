# Go-live: Admin-only structure, People & Teams, three uploads (4310, 05/12/2026)

Release: everything since 8bb5ff4 — Split cleanup, Reports to (028), sales history upload, demo v2, the demo Home fix,
Final plan, and ADMIN_ONLY_STRUCTURE (029). Commits a488e30 (Parts 1–5) and 8fb7de1 (demo), on top of f45e65b.

## Before (read-only, 05/12/2026 ~15:35 Libya time)
- Build 8bb5ff4 (`mx958r06-zd2wte`, built 04/12/2026 17:34), schema **027**.
- Plan **test 2027** — Organisational review, version 1, not deleted, not archived.
- Scopes: APPROVED 2 · NOT_STARTED 6 · READY_FOR_SUBMISSION 1. Approvals: SCOPE/APPROVED 2 · SCOPE/INVALIDATED 3. Segment states: none.
- 12 allocations (Σ value 424,555,867.2215 LYD, Σ volume 4,399,463.02), 0 monthly targets, 55 org nodes, 30 workforce members,
  42 employees, 22 teams, 1 acting assignment, 652 audit events, 10 users.
- Imports: sales_daily committed 1, sales_history committed 1 (+3 previews), targets_v4 committed 3 (+1 preview).

## Backup
- `%LOCALAPPDATA%\BMH\STAP\backups\STAP-main-2026-12-05T13-35-50-202Z.dump` — **572,400 bytes**.
- Restore check: restored into a scratch database `stap_restore_check` (pg_restore exit 0); every line of the state above
  identical; scratch database dropped.

## Migrations run
- **028-reports-to** — adds columns on `employee` (reports_to_key, role_title, is_seller, team_label, structure_company,
  structure_segment, structure_updated_at), two checks, an index; widens the import kinds. Additive.
- **029-admin-structure** — adds `employee.email`, `employee.odoo_user_ids`; `sales_team.valid_from / closed_at /
  created_by / created_source`; `sales_team.region` may be empty; new tables `hire_request`, `prognosis_upload_line`,
  `prognosis_upload_cell`; widens the import kinds. Additive.
- Nothing dropped, renamed or rewritten.

## After (Stop STAP → Start STAP)
- `/api/health`: status ok, build `mxagklat-5ct8in`, commit **8fb7de1**, changed false, schema **029** = expected 029.
  `/` → 302 `/login`; `/login` 200.
- State compared line by line with "Before": **identical** (only the schema line changed). "test 2027" unchanged (D-148).
- Nothing uploaded on 4310; no person, team or plan changed. UAT 4315 restarted in LAN mode on the same build.

## Rollback (only if needed)
Run in `C:\Users\Lenovo\Desktop\STAP-APP\stap-local`.
1. Stop STAP: `npm run stap:stop` (or `..\Stop STAP.cmd`).
2. Code back to the previous release: `git switch --detach 8bb5ff4`.
3. Database, either way:
   - **Keep the data** (preferred while nothing was entered with the new screens): migrations down, newest first —
     `node scripts/local/with-env.mjs scripts/migrate-down.mjs 029` then `… migrate-down.mjs 028`.
     Each refuses if data entered with it is stored (People & Teams, uploads, Reports to).
   - **Back to the backup** (loses everything entered after 05/12/2026 15:35):
     `docker exec bmh-stap-local-db-1 dropdb -U stap_owner stap` → `docker exec bmh-stap-local-db-1 createdb -U stap_owner stap` →
     `docker exec -i bmh-stap-local-db-1 pg_restore -U stap_owner -d stap --no-owner --no-privileges < "%LOCALAPPDATA%\BMH\STAP\backups\STAP-main-2026-12-05T13-35-50-202Z.dump"` →
     `npm run local:setup` (grants the app role again).
4. `npm run build`, then Start STAP (`npm run stap`). Check the footer / `/api/health` show 8bb5ff4 and schema 027.
5. Back to the release later: `git switch feature/stap-2027`, `npm run stap`.

## Your next steps on 4310 (in this order)
1. **People & Teams** — Admin › Data › Upload people & teams with your `STAP_Template_Structure.xlsx` (delete the grey
   example rows first; they are ignored anyway). Check the preview (problems per row, the tree), Load, then check the tree on
   People & Teams. Add logins on People & Teams › Logins.
2. **Sales history** — Data › Upload sales history (`STAP_Template_Sales_History.xlsx` or the golden file), Load, then
   Recalculate prognosis; copy the Assumptions into the settings if offered.
3. **Prognosis** (only if you use your own) — Data › Upload prognosis, Load, Compare, then switch "Prognosis used in the
   plan" to Uploaded.
4. Start the new plan on the Reports-to structure (D-148: "test 2027" stays on the team structure as it is).
