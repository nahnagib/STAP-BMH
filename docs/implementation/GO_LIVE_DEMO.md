# Go live: split fixes + team demo (one page, for the Admin)

Everything below runs on the STAP PC, in `C:\Users\Lenovo\Desktop\STAP-APP\stap-local` unless it says otherwise. Do the steps in order.

## 1. Back up the live database (Postgres in Docker, port 55464)
Docker Desktop must be running.
```
cd C:\Users\Lenovo\Desktop\STAP-APP\stap-local
npm run local:backup
```
It prints `Backup saved (stap, … bytes): C:\Users\Lenovo\AppData\Local\BMH\STAP\backups\STAP-main-<date-time>.dump`. **Write that file name down** — it is your way back.
(The same thing by hand, from `cmd.exe` and not PowerShell: `docker exec bmh-stap-local-db-1 pg_dump -U stap_owner -d stap --format=custom > "%LOCALAPPDATA%\BMH\STAP\backups\stap-before-go-live.dump"`.)

Also write down the build number at the bottom of the STAP menu now ("Version 0.1.0 · build xxxxxxx") — that is the previous build.

## 2. Stop STAP → Start STAP
Double-click `Stop STAP.cmd`, wait until it says STAP stopped, then double-click `Start STAP.cmd`.
Start STAP applies the database changes live does not have yet (at the last check: 026 plan in volume, 027 person place/probation), builds the new version, creates the demo databases (`stap_demo`, `stap_demo_seed`) and opens `http://127.0.0.1:4310/login`.
If it stops with an error, do not retry — go to **7. Roll back**.

## 3. Check the build number
Bottom of the menu: "build" must be the newest commit of this folder: `git log -1 --format=%h` (at hand-over: the commit that last changed this file, `git log -1 --format=%h -- docs/implementation/GO_LIVE_DEMO.md`, unless something was committed after it).
Anyone who had STAP open from before sees "STAP has been updated — Reload": they press Reload.

## 4. Recalculate the prognosis on the real plan
The split fixes show when the plan's prognosis was made from the daily sales history instead of the Odoo source (this is why Forecast 2027 showed 49,996,257 instead of 49,784,765.5).
1. Log in as Admin → **Control Tower**. If it says "The prognosis of this plan comes from the daily sales history…":
2. **Data › Workbook import**: import the Odoo `Sales_Monthly` file and commit it.
3. Back in the **Control Tower**: press **Recalculate prognosis** (in that notice; it is there while targets are being split). Plans are not changed; only the prognosis columns and suggestions are.
4. Check: Majaal B2B prognosis = 49,784,765.5.
Then log in as **Shaddad**: Home and Split show the target in UNIT with its worth in LYD; after Submit his next step is **Reviews**. Log in as **Muhaned**: his "to split" equals Shaddad's row for him, to the decimal.

## 5. Open the demo
1. Admin → **Data › Demo period**: type the **end date and time** (Libya time) → **Save end date** → **Enable the demo**. Status says **Active**.
2. Open the domain root (the main address, nothing after it): it must go to **/demo**.
3. Press **Start the demo**: you are the demo Admin. Check the striped orange banner ("DEMO — training only…" with the end date), the **Play as** list and **Steps**. Press **Exit demo** when done.
4. The real app stays at **/login** during the demo ("Go to the real app → Login" on the demo page).
5. Send the team `docs/DEMO_GUIDE.md` (Arabic: `docs/DEMO_GUIDE.ar.md`).

## 6. When the demo ends
It ends by itself at the end date (no restart). To end it early: **Data › Demo period → Disable the demo**. The domain root then goes to **/login**; open demos close and are deleted; the demo data itself is kept.

## 7. Roll back (if something is wrong)
- **Only the demo is wrong:** Data › Demo period → **Disable the demo**. Nothing else changes.
- **The new version is wrong:**
  1. `Stop STAP.cmd`.
  2. Put the database back from the backup of step 1:
     ```
     docker cp "%LOCALAPPDATA%\BMH\STAP\backups\<your file>.dump" bmh-stap-local-db-1:/tmp/restore.dump
     docker exec bmh-stap-local-db-1 pg_restore -U stap_owner -d stap --clean --if-exists /tmp/restore.dump
     ```
  3. Go back to the previous build you wrote down: `git switch --detach <previous build number>`.
  4. `Start STAP.cmd` (it builds and serves that version). Later, `git switch feature/stap-2027` returns to the new one.
