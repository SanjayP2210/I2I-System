#!/bin/sh
# Commands of the API image (docs/STAGING.md):
#   api           checks the database schema, then starts the API (PROCESS_ROLE=api in compose)
#   worker        checks the database schema, then starts the background worker (BullMQ jobs)
#   migrate       applies the pending migrations (prisma migrate deploy), then exits
#   migrate check verifies the database is at the latest migration and matches the schema (no drift), then exits 0 or 1
#   onboard       creates a company and its Admin (docs/ONBOARDING.md); the password is printed once
#   seed-staging  loads the sample data and prints the users' passwords once (APP_ENV=staging only)
# Anything else runs as given (for example: sh).
set -eu
cd /app/apps/api
PRISMA=/app/node_modules/.bin/prisma
SCHEMA=prisma/schema.prisma

# Refuses to start when a migration is not applied, or the database differs from the schema (drift).
# SCHEMA_CHECK=off skips it (only to look at a broken database; never for testers).
check_schema() {
  [ "${SCHEMA_CHECK:-on}" = "off" ] && { echo "Schema check skipped (SCHEMA_CHECK=off)"; return 0; }
  if ! out=$("$PRISMA" migrate status --schema "$SCHEMA" 2>&1); then
    echo "$out" >&2
    echo "Refusing to start: the database is not at the latest migration. Run the migrate service first (docs/STAGING.md, Update)." >&2
    exit 1
  fi
  if ! "$PRISMA" migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel "$SCHEMA" --exit-code >/dev/null 2>&1; then
    "$PRISMA" migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel "$SCHEMA" --script >&2 || true
    echo "Refusing to start: the database schema has drifted from prisma/schema.prisma (changes made outside the migrations; the SQL above would align it). Restore a backup or reset staging (docs/STAGING.md)." >&2
    exit 1
  fi
}

cmd="${1:-api}"
case "$cmd" in
  api) check_schema; exec node dist/main.js ;;
  worker) check_schema; exec node dist/worker.js ;;
  migrate) if [ "${2:-}" = "check" ]; then SCHEMA_CHECK=on; check_schema; echo "Schema check passed"; exit 0; fi; exec "$PRISMA" migrate deploy --schema "$SCHEMA" ;;
  onboard) shift; exec node dist/onboarding/onboard-cli.js "$@" ;;
  seed-staging) exec node dist/staging/seed-staging.js ;;
  *) exec "$@" ;;
esac
