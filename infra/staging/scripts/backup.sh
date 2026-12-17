#!/bin/sh
# Dumps the staging database to BACKUP_DIR (from .env) and keeps the newest BACKUP_KEEP dumps.
# Run by hand, or each night from cron (docs/STAGING.md, Backups). The dump is pg_dump's custom format (.dump).
set -eu
. "$(dirname "$0")/common.sh"
dir=$(env_value BACKUP_DIR "$HOME/erp-backups")
keep=$(env_value BACKUP_KEEP 14)
mkdir -p "$dir"
chmod 700 "$dir"
file="$dir/erp-staging-$(date +%Y%m%d-%H%M%S).dump"
# pg_dump runs inside the postgres container with its own user and database; the password never leaves the server.
if ! dc exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner' > "$file.part"; then
  rm -f "$file.part"
  echo "Backup FAILED at $(date)" >&2
  exit 1
fi
mv "$file.part" "$file"
chmod 600 "$file"
echo "Backup written: $file ($(du -h "$file" | cut -f1))"
# Retention: keep the newest $keep dumps, delete older ones.
ls -1t "$dir"/erp-staging-*.dump 2>/dev/null | tail -n +"$((keep + 1))" | while read -r old; do rm -f "$old"; echo "Deleted old backup: $old"; done
