# Test accounts — STAP 2027 cycle test

Where: the **test instance** only — http://127.0.0.1:4315 (database `stap_uat`, a copy of the main data). The main instance (http://127.0.0.1:4310, database `stap`) has **no** test accounts and testers never use it.

Password: the same for every account below. It comes **only** from the environment variable `STAP_TEST_PASSWORD` on this PC and is not written here, in the repository or in any log. It passes the existing password policy (12–256 characters; `lib/auth.mjs#passwordHash`), which was not changed. Test accounts do not have to change their password at first sign-in.

| # | Name | Role | Login e-mail | Scope |
|---:|---|---|---|---|
| 1 | Test Admin | Admin | test.admin@stap.test | everything (setup, workforce of every channel, Admin gate) |
| 2 | Mustapha Shaddad | Director | test@stap.ly | B2B channel |
| 3 | Mohamed Eljhawi | Director | mohamed@stap.ly | B2C channel |
| 4 | Ibrahim Garguom | Sales Manager | ibra@stap.ly | Tika B2B Central + West (TK-CNT-BB, TK-WST-BB) |
| 5 | Marwan Alabbar | Sales Manager | mar@stap.ly | Tika B2B East (TK-EST-BB) |
| 6 | Muhaned Eljahawi | Sales Manager | muhaned@stap.ly | Majaal B2B (MJ-EST-BB, MJ-EST-BB-02, MJ-WST-BB) |
| 7 | Samar Elarebi | Team Leader | samar.elarebi@stap.test | team MJ-BEN-BC-01 (Majaal B2C main showroom) |
| 8 | bilal | CCO | bilal@stap.ly | whole group (executive approval 1) |
| 9 | Test CFO | CFO | test.cfo@stap.test | whole group (executive approval 2) |
| 10 | Test CEO | CEO | test.ceo@stap.test | whole group (final approval, finalization) |
| 11 | Abdelraheam Benkhayal | Salesperson | abdelraheam.benkhayal@stap.test | self only (Majaal B2B, Muhaned's team) |
| 12 | Balqeis Khaled | Salesperson | balqeis.khaled@stap.test | self only (Majaal B2C, Samar's team) |
| 13 | Abdurrahman Laayrij | Salesperson | abdurrahman.laayrij@stap.test | self only (Tika B2C, team without a Team Leader) |

Notes
- Real names are used where the organisation has the person (directors, managers, Team Leader, salespeople). The CFO and CEO do not exist in the employee records, so they are "Test CFO" / "Test CEO". The CCO account "bilal" already existed and is reused.
- **D-12:** CCO, CFO and CEO are three different accounts (checked by the script; it fails otherwise).
- B2C has no Sales Managers in the organisation; its teams report directly to the B2C Director. Samar Elarebi is the only Team Leader.
- Accounts that already existed in the copied data keep their e-mail; the script only sets the test password, marks them `test_account` and ends their sessions — in the test instance only.

Commands (from `stap-local`, on this PC)
- Create / refresh: `npm run test-accounts:create` (default target: the test instance; it refuses the main database). Optional: `-- --sellers 3,19,7` (employee keys of the Salesperson logins).
- **Disable all test accounts in one step (run before going live):** `npm run test-accounts:disable` — deactivates every account flagged `test_account` in the main and the test database, ends their sessions, and writes an audit record.
- Salesperson logins for real users: Admin → Accounts → "Add Salesperson login", then "Issue one-time password".
