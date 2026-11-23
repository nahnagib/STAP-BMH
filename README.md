# People STAP · Sales Target Planning

Sales target planning for Ben Moussa Holding (Majaal and Tika, B2B and B2C): the 2026 organisation and its
2025–2026 targets as history, the 2027 target cascade with approvals, sales history, actual vs target, a rank
prognosis and an explained forecast. Next.js 16 + PostgreSQL. Server deployment: see **[DEPLOY.md](DEPLOY.md)**.

## Run it locally (Windows development PC)

Requirements: Node.js 24, Docker Desktop.

- **Start STAP.cmd** (in the folder above `stap-local`) runs `scripts/Start-STAP.ps1`: it starts Docker Desktop and the
  local PostgreSQL container (`compose.yaml`, port 55464 on 127.0.0.1), creates the `stap` and `stap_test`
  databases, applies the migrations, builds the app when the code changed, starts it on **http://127.0.0.1:4310**
  and opens the browser. It refuses to open the browser if something else answers on the port (a different
  installation, code folder or schema), and restarts its own server after an update.
- **Stop STAP.cmd** stops the app and the email worker; the data stays.
- **Reset Admin Access.cmd** gives the Admin a one-time password (it must be changed at the next sign-in).

The local data folder is `%LOCALAPPDATA%\BMH\STAP` (`runtime.json` with the local database passwords and secrets,
backups, logs). It is outside the repository. `.env` in this folder (git-ignored) only says where it is:
`STAP_DATA_DIR=C:\Users\<you>\AppData\Local\BMH\STAP`.

**Keep it running:** `npm run stap` (or Start STAP.cmd) starts it; `npm run stap:stop` stops it. A supervisor restarts
the server if it ever exits, and a new build is made next to the running one and switched in only when it built
(`npm run build`). To start STAP at every Windows sign-in, run `npm run stap:autostart` once yourself
(`powershell -File scripts\Install-STAP-Autostart.ps1 -Remove` undoes it). Logs: `%LOCALAPPDATA%\BMH\STAP\logs`
(earlier runs in `logsrchive`). `npm run smoke -- <url> <logins.json>` checks every page over HTTP.

Useful commands: `npm test` · `npm run local:backup` · `npm run local:import-v4 -- preview <file.xlsx>` ·
`npm run dev` (Next dev server on 4310 with the local environment).

## Roles and scope

| Role | Sees and edits |
|---|---|
| Admin | Everything. Enters the Group and segment targets, runs the consistency check, manages the organisation, rules, accounts and imports. |
| Director | Their segment in both companies (B2B: Mustapha Shaddad, B2C: Mohamed Eljhawi). |
| Sales Manager | The teams their rule covers: Majaal B2B any region (Muhaned Eljahawi), Tika B2B East (Marwan Alabbar), Tika B2B West and Central (Ibrahim Garguom). B2C has no Sales Managers. |
| Team Leader | Their team (Samar Elarebi: فريق المعرض الرئيسي). Leaders are dated per team in Admin setup → Organisation. |
| CCO, CFO, CEO | The whole group, read-only, and the final approval chain after the Admin. |

Manager scope is rule-based (company + segment + region, or any region), so a new team falls under the right
manager automatically. Logins for Directors, Managers and Team Leaders are created by the workbook import without
a password; the Admin types the email and issues a one-time password under **Admin setup → Accounts** (shown once,
never stored or logged), and the person must choose their own at the first sign-in.
The CCO, CFO and CEO are not in the workbook: the Admin adds them by name under **Admin setup → Accounts**
(one active account per role) and then issues their one-time passwords the same way.

## The 2027 cascade

**Golden rule:** only the seat lines (month × seat × salesperson) add up. Every team, manager, director, segment,
company and group figure is their sum; amounts handed down are accountability numbers and are never added on top.

1. **Admin** enters the 2027 Group target and the B2B and B2C targets, monthly (they must match within the
   tolerance, default 1,000 LYD) and releases them.
2. **Directors** split their segment: B2B to the Sales Managers, B2C directly to the teams (including
   مبيعات الإدارة, Mohamed Eljhawi's own sales).
3. **Sales Managers** split to their teams.
4. **Team Leader** splits the team to seats with *Suggest split* (last year's seat plan or rank weights) and
   *To close gap*. A team without a Team Leader is split by the next level up (Manager, otherwise Director); the
   screen says so.
5. A child gets an annual amount spread by the parent's monthly pattern, editable per month. Release and submit
   need the gap (target − split) within the tolerance in **every month and for the year**.
6. Approval goes back up: Team Leader → Manager → Director → Admin (consistency check) → CCO → CFO → CEO.
   A rejection goes back one level with a required comment and optional items; changing an approved number
   reopens only its branch. Every step is in the plan timeline and the activity log.
7. CEO approval writes the seat lines as the 2027 targets. The 2027 seats start from those occupied or vacant in
   December 2026, plus Mohamed Eljhawi's own quota seat.

Split tables: **LYD | %** input (months as % of the row's Year, adding up to 100%), a Monthly pattern row (target
received, even, 2026 target pattern, 2025–26 actual seasonality, saved patterns), whole LYD with the remainder on the
largest month. Reference columns **Forecast** and **Prognosis** at every level (sums of the seats; click a value for
its working), target vs Forecast/Prognosis in %, and the Seniority mix index. Suggest split: default, last year,
Forecast, Prognosis, Blended (60/40), rank weights, even. The Admin sends **B2B, B2C or both** to the CCO; a sent
segment is locked until the C-level decides. Every coefficient is under Admin setup → Planning rules.

2025–2026 are locked history: only turnover events change them (`lib/turnover.mjs`, a port of the workbook's
`targets_model.py` rules: Resign, Replace, Transfer, NewSeat, RankChange, RemovePlaceholder, Handover; no deficit
roll-over).

## Import templates

- **sales_targets_V4.xlsx** (Admin setup → Workbook import): organisation, people, ranks, seats, turnover history
  and the 2025–2026 targets. Preview first; the workbook's own Checks are re-run per month (every level must equal
  the salesperson total) before and after the commit. Backoffice and Inter Company teams are not imported.
- **Sales history** (Admin setup → Sales history → *Download template*): `Sales_History_Salesperson`,
  `Sales_History_Team` (sales not tied to a person), `Sales_History_Segment` (months before people-level data),
  `Lists` and `README`. Errors are shown per sheet and row; nothing is saved until Commit. ASP is calculated
  (revenue ÷ volume), never typed. A blank copy is in `public/templates/` (no people or teams in it; the
  download fills the lists from the database).

## Reports

Targets by level · actual vs target with YTD variance by level · rank prognosis (achievement by rank and months
in seat; ranks the owner assumed are marked) · forecast for the rest of the year and next year, where every
team-month is **base × seasonality × trend × rank mix** and each factor is shown.

## Code map

`lib/cascade.mjs` (golden-rule sums, gaps, Suggest split) · `lib/plan.mjs` (2027 workflow) · `lib/turnover.mjs`
· `lib/import-v4.mjs` · `lib/history.mjs` · `lib/analytics.mjs` · `lib/segment-scope.mjs` + `lib/policy.mjs`
(roles and scope) · `lib/auth.mjs` · `lib/config.mjs` (environment only) · `scripts/NNN-*.sql` (migrations) ·
`scripts/local/` (Windows development only) · `app/` (screens).

## Tests

`npm test` runs 79 tests against the test database only (it is emptied): the cascade sums and gaps, every turnover
event, both importers, the accounts (including the C-level accounts) and one-time passwords, scope per role, the full 2027 cycle (Admin targets →
CEO approval with rejections and a branch reopen) and the sales history reports and forecast.

## Design source

Colours, type and spacing come from the 07PREPORT design system (`app/tokens.css`), with the BMH, Majaal and Tika
marks in `public/brand/`. Excel exports carry the BMH logo.
