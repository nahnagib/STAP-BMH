# Deploying People STAP

A Next.js 16 app plus a small email worker, on PostgreSQL. All settings come from environment variables
(`.env.example` lists every one). Nothing in the app depends on Windows; the `.ps1`/`.cmd` launchers and
`scripts/local/` are only for the developer's PC and are not used on a server.

## Requirements

| | Version |
|---|---|
| Node.js | **24 LTS** (`engines: >=24`; tested on 24.18). npm comes with it. |
| PostgreSQL | **18** (developed and tested on 18.6). The migrations use `btree_gist` (a trusted extension, available in standard builds) and `gen_random_uuid()`. |
| `pg_dump` | Same major version as the server, on the PATH of whoever runs `npm run backup`. |

The app listens on plain HTTP. Put it behind your reverse proxy for HTTPS and access control.

## Database

Create the database and two roles, for example:

```sql
CREATE ROLE stap_owner LOGIN PASSWORD '…';      -- runs the migrations, owns the schema
CREATE ROLE stap_app   LOGIN PASSWORD '…';      -- used by the running app
CREATE DATABASE stap OWNER stap_owner;
```

`stap_owner` needs to create the `btree_gist` extension in that database (it is a trusted extension, so the
database owner can). For tests, create a separate database whose name contains `test` (e.g. `stap_test`).

## Environment variables

| Variable | Required | Meaning |
|---|---|---|
| `DATABASE_URL` | yes | The app's connection, e.g. `postgresql://stap_app:…@db:5432/stap` |
| `SESSION_SECRET` | yes | Random secret for the CSRF tokens (`openssl rand -hex 48`) |
| `MIGRATION_DATABASE_URL` | for migrate/backup | Connection of the schema owner (`stap_owner`). Defaults to `DATABASE_URL`. |
| `APP_DB_USER` | recommended | The role in `DATABASE_URL` (e.g. `stap_app`); `npm run migrate` grants it read/write and keeps the logs append-only |
| `HOST` | no | Bind address. Default `127.0.0.1`; `0.0.0.0` inside a container |
| `PORT` | no | Default `4310` |
| `ALLOWED_HOSTS` | yes on a server | Host names the app answers to, as the browser sends them, comma separated (e.g. `stap.example.com`). Requests with another Host are refused. Default: `127.0.0.1:PORT,localhost:PORT` |
| `TRUST_PROXY` | behind a proxy | `true`: trust `X-Forwarded-Host` and `X-Forwarded-Proto` from the proxy (the CSRF origin check then expects the public `https://` origin) |
| `COOKIE_SECURE` | no | Session cookie only over HTTPS. Defaults to `TRUST_PROXY` |
| `DISABLE_WEB_SETUP` | yes on a server | `true` turns off the browser's first-run Admin screen; create the Admin with `npm run create-admin` |
| `INSTALLATION_ID` | no | Free text reported by `/api/health` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | no | Notification email. Without `SMTP_HOST` messages stay in the outbox table |
| `BACKUP_DIR` | no | Where `npm run backup` writes (default `./backups`) |
| `TEST_DATABASE_URL` | for `npm test` | A test database owned by the role in the URL; the tests empty it |

The npm scripts load a `.env` file in the app folder if it exists (`node --env-file-if-exists`); variables set in
the service environment work the same.

## Install, migrate, build, start

```sh
npm ci
npm run migrate      # applies scripts/NNN-*.sql in order on an empty (or older) database; safe to re-run
npm run build        # next build; needs no database or secrets
npm start            # next start on HOST:PORT + the email outbox worker; stop with SIGTERM
```

`npm run migrate` prints the schema version (currently **013**). It records applied migrations in
`public.stap_migration`, so running it again applies only new ones.

## Health check

`GET /api/health` → `200` with
`{"application":"People STAP Local","status":"ok","installationId":"…","codeFolder":"…","schema":"013","expectedSchema":"013"}`.
It queries the database, so it fails when the database is down. `schema` must equal `expectedSchema`
(otherwise run `npm run migrate`). Note that `codeFolder` shows the server path; hide `/api/health` at the
proxy if that matters.

## First Admin

With `DISABLE_WEB_SETUP=true`:

```sh
npm run create-admin -- --email admin@example.com --name "Full Name"
```

It prints a one-time password once (it is not stored anywhere in plain text). The Admin signs in with it and must
choose their own password at once. Running it again for the same email with `--reset-password` issues a new
one-time password. Then, in the app: **Admin setup → Workbook import** (sales_targets_V4.xlsx) creates the
organisation and the logins of the Directors, Managers and Team Leader; **Admin setup → Accounts** issues their
one-time passwords.

## Backup and restore

```sh
npm run backup       # pg_dump --format=custom of MIGRATION_DATABASE_URL (or DATABASE_URL) into BACKUP_DIR
pg_restore --clean --if-exists --dbname "$MIGRATION_DATABASE_URL" backups/STAP-main-<timestamp>.dump
```

The activity log, the audit log and the plan timeline are append-only for `APP_DB_USER`.

## Tests

```sh
TEST_DATABASE_URL=postgresql://stap_owner:…@db:5432/stap_test npm test
```

41 tests; the test database is emptied. The command refuses a database whose name does not contain `test`.
Apply the migrations to the test database first (`MIGRATION_DATABASE_URL=<test url> npm run migrate`).

## What is not in the repository

`.env`, `runtime.json`, backups, logs, data folders, TLS keys and every `.xlsx`/`.csv` except the blank template
in `public/templates/` are git-ignored. Business data (the sales targets workbook, sales history) is uploaded
through the app.
