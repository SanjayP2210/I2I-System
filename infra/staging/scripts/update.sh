#!/bin/sh
# Updates staging to the newest code of the branch it runs (default: main): backup, pull, build, migrate, start.
# The API and the worker refuse to start when a migration failed or the database drifted from the schema.
set -eu
. "$(dirname "$0")/common.sh"
"$STAGING_DIR/scripts/backup.sh"
git -C "$STAGING_DIR/../.." pull --ff-only
dc build
# Migrations first: the API and the worker wait for this one-shot service to succeed (docker-compose.yml).
dc run --rm migrate
dc up -d --remove-orphans
dc ps
echo "Updated. Watch the start with: docker compose logs -f --tail=100 api worker"
