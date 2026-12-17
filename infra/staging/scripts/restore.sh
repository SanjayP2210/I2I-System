#!/bin/sh
# Restores a dump made by backup.sh: ./scripts/restore.sh /home/ubuntu/erp-backups/erp-staging-YYYYMMDD-HHMMSS.dump
# Replaces the whole staging database. Stops the API and the worker meanwhile, then applies any newer migrations.
set -eu
[ $# -eq 1 ] && [ -f "$1" ] || { echo "Usage: $0 <file.dump>" >&2; exit 1; }
file=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
. "$(dirname "$0")/common.sh"
echo "This replaces the staging database with $file. Everything entered since that backup is lost."
confirm RESTORE
dc stop api worker
dc exec -T postgres sh -c 'dropdb -U "$POSTGRES_USER" --if-exists --force "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
dc exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error' < "$file"
dc up -d migrate api worker
echo "Restored from $file. Check: docker compose ps"
