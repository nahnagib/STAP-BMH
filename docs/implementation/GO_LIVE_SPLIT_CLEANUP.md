# Go-live: Split cleanup, seasonality fill, sales upload, Reports-to structure (2026-12-04)

Nothing here has been done on 4310. 4310 still runs 8bb5ff4 (= bc9d867). **Do not restart 4310 before the decision
below:** a restart switches it to the newest build and applies migration 028 (additive: new columns only).

## What 4310 holds now (read-only check, 04/12/2026)
- Plan **2027-Test** no longer exists: deleted through the app at 19:39 Libya time (audit PLAN_DELETED, backup
  `STAP-main-2026-12-04T17-39-25-507Z.dump`, 562,438 bytes).
- Plan **"test 2027"** created at 19:39, built on the **team structure** (the only structure 4310 knows), B2B workforce
  completed at 19:44 (its prognosis run is the 194.9M one, D-145), no segments sent yet.
- No sales history workbook loaded (the reason for 194.9M instead of 221.19M).

## Decision: what happens to "test 2027" (D-148: option B, chosen 04/12/2026)
| Option | What it keeps | What it loses |
|---|---|---|
| **A. Finish "test 2027" as it is** (team structure) | Everything done in it; the new screens work on it (one plan column, 2026 Forecast, seasonality fill, upload). An empty level is still planned by the person above it (neutral wording, no "acting"). | The Reports-to tree for this plan: levels stay teams, a Manager who sells has no "Me (my own sales)" row. |
| **B. Start a new plan on the Reports-to structure** (recommended: "test 2027" is a few hours old) | The people structure, the sales history and the plan settings; "test 2027" itself is archived (or deleted with its automatic backup) — never changed. | The work done in "test 2027" since 19:39 (B2B workforce completion; nothing split or sent yet). |
| **C. Rebuild "test 2027" on the tree in place** | Its targets where a level maps one-to-one onto a person of the tree. | Needs a data migration of org nodes, allocations and approvals with an exception report (levels without a person, people in two teams); highest risk; not written. |

## Steps for option B (Admin, after the decision; ~20 min)
1. `npm run local:backup`, then Stop STAP → Start STAP (switches to the new build, applies 028).
2. Data › **Upload sales history**: `STAP_Sales_Data_and_2027_Prognosis.xlsx` → Preview (Jan 2024 – Nov 2026, 1,212 rows)
   → Load.
3. Data › **People structure**: `Sales_Target_Structure.xlsx` → Preview (33 imported, 60 skipped, 5 Reports to filled)
   → Load. Check the tree: Shaddad (B2B) and Mohamed Eljhawi (B2C) at the top.
4. Plans: archive "test 2027"; create the 2027 plan; Begin setup (built from Reports to); in Data › Upload sales
   history, "Apply the Assumptions to the plan settings" (cutoff 30/11/2026, ASP uplift 10 %); Recalculate prognosis
   once targets are planned → Compare = all ✓ (group 221,185,043).
5. Test logins only on UAT.

## Rollback
`npm run stap:stop`; `git switch -c rollback-before-split-cleanup 0693b04`; restore the backup of step 1 if data must go
back; `npm run stap`. Migration 028 can be reverted with `node scripts/local/with-env.mjs scripts/migrate-down.mjs 028`
only while no Reports-to data is stored (it refuses otherwise).
