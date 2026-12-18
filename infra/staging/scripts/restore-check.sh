#!/bin/sh
# Backup and restore check (6f). Dumps a database with the command backup.sh uses, restores the dump into a new,
# empty database with the command restore.sh uses, then compares the row count of every table and the number of
# triggers (the ledgers' lock and balance triggers must come back). Exit 1 on any difference. Changes nothing in the
# source database; the copy (<source>_restore_check) is dropped at the end unless KEEP_COPY=1.
#   CI:      infra/staging/scripts/restore-check.sh <postgres container> <user> <source database>
#   Staging: infra/staging/scripts/restore-check.sh "$(docker compose ps -q postgres)" "$POSTGRES_USER" "$POSTGRES_DB"
set -eu
[ $# -eq 3 ] || { echo "Usage: $0 <container> <user> <source-db>" >&2; exit 1; }
c=$1; u=$2; src=$3; dst="${src}_restore_check"
dump=$(mktemp)
trap 'rm -f "$dump" "$dump.a" "$dump.b"' EXIT
x() { docker exec -i "$c" "$@"; }

# The same commands and flags as backup.sh and restore.sh.
x pg_dump -U "$u" -d "$src" --format=custom --no-owner > "$dump"
x dropdb -U "$u" --if-exists --force "$dst"
x createdb -U "$u" "$dst"
x pg_restore -U "$u" -d "$dst" --no-owner --exit-on-error < "$dump"

counts() {
  x psql -U "$u" -d "$1" -At -c "
    SELECT table_name || ' ' || (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text
    FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    UNION ALL SELECT 'triggers ' || count(*) FROM pg_trigger WHERE NOT tgisinternal
    ORDER BY 1"
}
counts "$src" > "$dump.a"
counts "$dst" > "$dump.b"
if ! diff "$dump.a" "$dump.b"; then echo "Restore check FAILED: the restored copy differs (above)." >&2; exit 1; fi
rows=$(awk '$1 != "triggers" { s += $2 } END { print s }' "$dump.a")
echo "Restore check passed: $(wc -l < "$dump.a") tables and triggers, $rows rows, $(wc -c < "$dump") bytes of dump."
[ "${KEEP_COPY:-0}" = 1 ] || x dropdb -U "$u" --if-exists --force "$dst"
