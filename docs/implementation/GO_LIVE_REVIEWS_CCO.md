# Go-live: Reviews cleanup, acting roles, Home, CCO as final approver (2026-12-04)

Commits f5aa656 … c1baa3f on `feature/stap-2027`. No database migration (schema stays at 027). Decisions D-140, D-141, D-142.

## Before
- Read-only check done on 2026-12-04: live `stap` (plan 2027-Test) has 2 segments **With CCO** (Majaal B2B, Tika B2B) and **none** at Pending CFO / Pending CEO. After the switch, the CCO's approval of those 2 segments is the **final** approval (they will be locked and their monthly targets published). If the CCO approved anything on live between this check and the switch, check again: a segment at Pending CFO / Pending CEO must not be moved without the business's decision.
- Back up first: `npm run local:backup`.

## Steps (Admin)
1. **Stop STAP.cmd**, then **Start STAP.cmd** (it serves the newest build; no migration to apply).
2. Check the build number in the sidebar footer: it shows commit `c1baa3f` (or later).
3. Log in as **Shaddad** (Director): lands on **Home**; open **Reviews** — the warning bar is above the table, no Request approval box under it; the table shows each person per segment ("—" until they send their plan).
4. Log in as **Muhaned**: in **Split my target**, "Acting as" lists his roles with their state; choose the acting Manager role — purple bar "You are acting as Manager of …", title "Split the team target · …", the team's people as rows. Submit → he is taken to step 3 with "Submitted to … Auto-approved as Senior Manager."
5. Log in as **bilal** (CCO): lands on **Home** (3 × 3 boxes, total first in blue); **Approve** shows one table with the bar above it; approving a segment asks "This is the final approval…" and says "<segment> finalised."
6. The CFO and CEO logins still work and see Home, Explore and Monthly Targets read-only.

## To bring the CFO and CEO back (only on the business's decision)
Set `approvalChain` to `["CCO","CFO","CEO"]` in the plan's configuration (D-141). To turn acting auto-approval off: `autoApproveActingRoles: false` (D-140).

## Done on 4310 (2026-12-04, 15:37 Libya time)
- Before: build `66b0107` (+ uncommitted changes, later committed as 4097a5e / c135203), schema 027; plan **2027-Test** in Organisational review; segments **Majaal B2B, Tika B2B = With CCO (PENDING_CCO)**; scopes 7 approved · 1 submitted · 1 not started; approvals ADMIN approved 2 · CCO pending 2 · SCOPE approved 7; 20 allocations, 0 monthly targets, 586 audit events, 4 acting assignments. Cycle config stores no `approvalChain` / `autoApproveActingRoles` → the defaults apply (`["CCO"]`, `true`).
- Backup: `C:\Users\Lenovo\AppData\Local\BMH\STAP\backups\STAP-main-2026-12-04T13-34-59-677Z.dump` (562,293 bytes); restored into a throwaway database: 69 tables, same counts as live; throwaway dropped.
- After: build `bc9d867` (built 04/12/2026 15:34), schema 027 (no migration ran; 027 was applied at 10:49 that morning); the state above is identical.

## Rollback (STAP stopped; ~1 min for the data, ~5 min for the rebuild)
From `C:\Users\Lenovo\Desktop\STAP-APP\stap-local` in Git Bash:
```
npm run stap:stop
# 1. the previous code (the build before this release = commit c135203)
git switch -c rollback-before-reviews-cco c135203
# 2. the data as it was before the update (only if data must go back too — this discards everything done since 15:35)
export MSYS_NO_PATHCONV=1
docker cp "C:/Users/Lenovo/AppData/Local/BMH/STAP/backups/STAP-main-2026-12-04T13-34-59-677Z.dump" bmh-stap-local-db-1:/tmp/rollback.dump
docker exec bmh-stap-local-db-1 pg_restore --clean --if-exists -U stap_owner -d stap /tmp/rollback.dump
# 3. start (it rebuilds c135203 first; no migration: the schema stays 027)
npm run stap
```
Back to this release afterwards: `npm run stap:stop`, `git switch feature/stap-2027`, `npm run stap`.

## A finalised segment cannot be returned
After the CCO approves a segment it is **Finalised**: targets locked, monthly targets published. The workflow has no transition out of Finalised (nobody can return it, D-112/D-116). The only way back is the database restore above, which also undoes everything else done since the backup.
