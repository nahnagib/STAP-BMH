# Go-live: Reviews cleanup, acting roles, Home, CCO as final approver (2026-12-04)

Commits f5aa656 … d087a7c on `feature/stap-2027`. No database migration (schema stays at 027). Decisions D-140, D-141, D-142.

## Before
- Read-only check done on 2026-12-04: live `stap` (plan 2027-Test) has 2 segments **With CCO** (Majaal B2B, Tika B2B) and **none** at Pending CFO / Pending CEO. After the switch, the CCO's approval of those 2 segments is the **final** approval (they will be locked and their monthly targets published). If the CCO approved anything on live between this check and the switch, check again: a segment at Pending CFO / Pending CEO must not be moved without the business's decision.
- Back up first: `npm run local:backup`.

## Steps (Admin)
1. **Stop STAP.cmd**, then **Start STAP.cmd** (it serves the newest build; no migration to apply).
2. Check the build number in the sidebar footer: it shows commit `d087a7c` (or later).
3. Log in as **Shaddad** (Director): lands on **Home**; open **Reviews** — the warning bar is above the table, no Request approval box under it; the table shows each person per segment ("—" until they send their plan).
4. Log in as **Muhaned**: in **Split my target**, "Acting as" lists his roles with their state; choose the acting Manager role — purple bar "You are acting as Manager of …", title "Split the team target · …", the team's people as rows. Submit → he is taken to step 3 with "Submitted to … Auto-approved as Senior Manager."
5. Log in as **bilal** (CCO): lands on **Home** (3 × 3 boxes, total first in blue); **Approve** shows one table with the bar above it; approving a segment asks "This is the final approval…" and says "<segment> finalised."
6. The CFO and CEO logins still work and see Home, Explore and Monthly Targets read-only.

## To bring the CFO and CEO back (only on the business's decision)
Set `approvalChain` to `["CCO","CFO","CEO"]` in the plan's configuration (D-141). To turn acting auto-approval off: `autoApproveActingRoles: false` (D-140).
