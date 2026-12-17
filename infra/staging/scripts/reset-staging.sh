#!/bin/sh
# Resets staging to fresh sample data: empties the database, applies the migrations and runs the staging seed.
# The seed prints each user's new password ONCE, here on screen: copy them before you close the terminal.
set -eu
. "$(dirname "$0")/common.sh"
echo "This deletes ALL data in staging and loads fresh sample data. Take a backup first if anything is worth keeping."
confirm RESET
dc stop api worker
dc exec -T postgres sh -c 'dropdb -U "$POSTGRES_USER" --if-exists --force "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
# Clears the job queues too, so no job of the old data runs against the new one.
dc exec -T redis redis-cli FLUSHALL >/dev/null
dc run --rm migrate
dc run --rm --no-deps api seed-staging
dc up -d api worker
echo "Staging reset. Copy the passwords above now: they are not saved anywhere."
