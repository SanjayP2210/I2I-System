#!/bin/sh
# Production release (docs/DEPLOYMENT.md). Run on the production server, by the CI deploy job (after a manual approval)
# or by hand:  sh infra/production/release.sh <commit-or-tag>
# Order: refuse unless this is production -> backup -> fetch and check out the release -> build -> prisma migrate deploy
# -> schema drift check -> start -> wait until /health/ready answers. Any step that fails stops the release: the old
# containers keep running until the new ones are started, and the new ones refuse to start on a schema that drifted.
set -eu
REF="${1:?Usage: release.sh <commit-or-tag>}"
HERE="$(cd "$(dirname "$0")" && pwd)"
# The production stack is the staging stack's compose file with production settings in its .env (docs/DEPLOYMENT.md).
STAGING="$HERE/../staging"
. "$STAGING/scripts/common.sh"
[ "$(env_value APP_ENV '')" = "production" ] || { echo "Refusing: APP_ENV in $STAGING/.env is not 'production'. This script is for the production server only." >&2; exit 1; }
[ "$(env_value SCHEMA_CHECK on)" = "off" ] && { echo "Refusing: SCHEMA_CHECK=off in .env. A release always checks the schema." >&2; exit 1; }
REPO="$(git -C "$STAGING" rev-parse --show-toplevel)"
PREVIOUS="$(git -C "$REPO" rev-parse HEAD)"

echo "== 1/6 Backup"
"$STAGING/scripts/backup.sh"
echo "== 2/6 Fetch $REF"
git -C "$REPO" fetch --tags --prune origin
git -C "$REPO" checkout --detach "$REF"
echo "== 3/6 Build"
dc build
echo "== 4/6 Migrate (prisma migrate deploy)"
dc run --rm migrate
echo "== 5/6 Schema drift check"
if ! dc run --rm migrate migrate check; then
  echo "Release STOPPED: the database does not match this release's schema. Nothing was started. Previous release: $PREVIOUS" >&2
  exit 1
fi
echo "== 6/6 Start"
dc up -d --remove-orphans
tries=0
until dc exec -T api node -e "fetch('http://localhost:'+(process.env.PORT||3000)+'/api/v1/health/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"; do
  tries=$((tries + 1))
  if [ "$tries" -ge 30 ]; then
    dc ps >&2; dc logs --tail=60 api >&2 || true
    echo "Release FAILED: the API is not ready after 5 minutes. Previous release: $PREVIOUS. See docs/DEPLOYMENT.md, Rollback." >&2
    exit 1
  fi
  sleep 10
done
dc ps
echo "Released $(git -C "$REPO" rev-parse --short HEAD). Previous: $PREVIOUS"
