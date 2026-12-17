# Shared by the staging scripts: run docker compose from infra/staging and read single values from .env.
STAGING_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$STAGING_DIR"
[ -f .env ] || { echo "No .env in $STAGING_DIR: copy .env.example to .env first (docs/STAGING.md)" >&2; exit 1; }
dc() { docker compose "$@"; }
# env_value NAME DEFAULT: the value of NAME in .env (quotes removed), or DEFAULT. Reads one line; runs nothing from the file.
env_value() {
  v=$(grep -E "^$1=" .env | tail -n 1 | cut -d= -f2- | sed -e "s/^['\"]//" -e "s/['\"]$//")
  [ -n "$v" ] && echo "$v" || echo "$2"
}
# confirm WORD: asks the user to type WORD; anything else stops the script.
confirm() {
  printf 'Type %s to go on: ' "$1"
  read -r answer
  [ "$answer" = "$1" ] || { echo "Stopped: nothing changed."; exit 1; }
}
