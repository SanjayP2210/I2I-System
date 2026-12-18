# Production deployment

For the person who runs the production server. The server is built the same way as the staging site, so this page only
lists what is different. Do the first-time server steps (account, server, ports, Docker, domain, `.env`, first start)
from **[STAGING.md](STAGING.md)** and come back here for the production settings, the release path and the rollback.

## 1. What differs from staging

| | Staging | Production |
|---|---|---|
| `.env` `APP_ENV` | `staging` | `production` (the staging guard is off; the test providers for GSP, email and SMS are **refused**) |
| Site password (basic auth) | yes | no: users sign in to the app |
| Domain | a free DuckDNS name | your own domain with a normal certificate (Caddy does it) |
| Passwords and secrets | sample | new random values, kept only in the server's `.env` and in a password manager: `JWT_SECRET`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `GSP_CREDENTIALS_KEY`, `CORS_ORIGINS` |
| Sample data | loaded by `seed-staging` | **never**. Create the company with the onboarding script ([ONBOARDING.md](ONBOARDING.md)) |
| Backups | nightly, same server | nightly **and copied off the server** (see section 5) |
| API docs (`/docs`) | on | off unless `API_DOCS=on` |

Use a separate server (or at least a separate directory and Docker project) from staging. Never point production at
the staging database, and never run `reset-staging.sh` there (it refuses unless `APP_ENV=staging`).

## 2. Settings to check in the production `.env`

`APP_ENV=production`, `TRUST_PROXY=1` (behind Caddy), `LOG_FORMAT=json`, `SESSION_MAX_DAYS`, `REFRESH_TOKEN_DAYS`,
`REFRESH_REUSE_GRACE_SECONDS`, `UPLOAD_MAX_MB`, `IMPORT_MAX_ROWS`, `IMPORT_MAX_UNPACKED_MB`, `IMPORT_READ_TIMEOUT_SECONDS`, `LIMIT_PREFIX`, `RATE_LIMIT` (leave on). `SCHEMA_CHECK` must not be
`off`: the release script refuses if it is. The full list with meanings is in `infra/staging/.env.example`.

## 3. The release path

A release is started by hand and needs a manual approval. Nothing is deployed by a push or a merge.

1. Merge the work to `main` through a pull request. CI must be green on that commit.
2. GitHub: **Actions, Deploy to production, Run workflow**, and type the commit SHA (or a tag) of that commit.
3. The job **CI passed on this commit** confirms the commit is on `main` and CI succeeded for it. If not, it stops.
4. The job **Deploy** waits for a reviewer to approve (the environment `production`, see section 4). Approve only after
   reading the pull requests in the release.
5. After approval the job connects to the server and runs `infra/production/release.sh <sha>`:
   1. refuses unless `.env` says `APP_ENV=production` and the schema check is on;
   2. **backup** of the database (the release stops if the backup fails);
   3. fetches and checks out that commit, builds the images;
   4. **`prisma migrate deploy`** (the one-shot `migrate` service) before anything is started;
   5. **drift check** (`migrate migrate check`): the database must be at the latest migration and must match
      `schema.prisma`. If it does not, the release stops and **starts nothing**: the old containers keep running;
   6. starts the new containers and waits up to 5 minutes for `/health/ready` (database, every migration, Redis).
6. The API and the worker also check the schema every time they start and refuse to start on a missing migration or on
   drift. A migration is therefore always applied before the code that needs it runs.

Migrations are forward only. Write every migration so the previous release still works with it (add columns and tables;
remove them one release later).

## 4. One-time GitHub setup

- **Environment**: Settings, Environments, New environment `production`. Tick **Required reviewers** and add the people
  who may approve a release (not only the person who deploys). Limit **Deployment branches** to `main`.
- **Environment secrets**: `PROD_HOST`, `PROD_USER`, `PROD_DIR` (path of the repository on the server),
  `PROD_SSH_KEY` (a key used for deploys only, with no other access), `PROD_SSH_KNOWN_HOSTS` (the output of
  `ssh-keyscan <host>`, checked once by a person).
- **Branch protection on `main`**: Settings, Branches, rule for `main`: require a pull request, require the status check
  `build-and-test`, require branches to be up to date, block force pushes and deletion, and include administrators.

## 5. Backups and restore

`infra/staging/scripts/backup.sh` writes a dump to `BACKUP_DIR` and keeps the newest `BACKUP_KEEP` (use 30 or more).
Schedule it nightly as described in STAGING.md. For production also:

1. Copy each dump **off the server** every night (object storage or another machine, encrypted, with its own access).
2. Once a month restore the newest dump into an empty database with `infra/staging/scripts/restore-check.sh` and confirm
   the row counts agree. A backup that was never restored is not a backup.
3. Before every release the release script takes its own dump.

## 6. Rollback

1. If the release stopped before step 6 (build, migrate or drift check failed): nothing new was started. Fix and release
   again. If `migrate deploy` failed half way, restore the dump the release just took (STAGING.md, Backups and restore)
   before trying again.
2. If the new code is running but wrong: check out the previous release's SHA (printed as "Previous:" at the end of the
   release) and run `sh infra/production/release.sh <previous-sha>`. This works because migrations are forward only and
   additive. If the new migrations must be undone, restore the pre-release dump (data entered since is lost: decide with
   the owner first).

## 7. Monitoring

- **Uptime**: an external monitor (any free one) on `https://<domain>/api/v1/health/ready`, alerting by email or phone
  when it fails for 2 minutes. `/health/live` only says the process is up.
- **Logs**: JSON lines, `docker compose logs -f api worker`. Each line has a correlation id (the one shown to a user in an
  error), the user and the company. Watch for `level":"error"`.
- **Disk**: alert at 80% (database, dumps, logs).
- **Certificate**: Caddy renews it; the uptime monitor catches a failed renewal.
- **Failed jobs**: the Scheduled Jobs page lists failed and dead-lettered jobs (e-invoice, messages); an Admin looks at it
  each morning during the first month.

## 8. Known limits

More than one API container may run behind Caddy. The request rate limits and the failed sign-ins per address count
in Redis (keys `<LIMIT_PREFIX or QUEUE_PREFIX or i2i>:limit:*`, each expiring with its window), so every container
counts together; the username lock is in the database. `REDIS_URL` must be set whenever there is more than one API
container: without it each process counts on its own, in memory (meant for a developer machine). If Redis stops
answering, requests are let through (logged) rather than refused, the username lock still holds, and
`/health/ready` reports Redis down.
