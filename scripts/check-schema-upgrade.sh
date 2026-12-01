#!/usr/bin/env bash
set -euo pipefail

workspace_root="$(git rev-parse --show-toplevel)"
cd "$workspace_root"

database_url="${SCHEMA_UPGRADE_DATABASE_URL:-}"
expected_database_url="postgresql://postgres:postgres@localhost:5432/api_schema_upgrade"
if [[ "$database_url" != "$expected_database_url" ]]; then
  echo "Refusing to run schema upgrade check outside its disposable CI database." >&2
  exit 1
fi

base_sha="${1:-}"
if [[ -z "$base_sha" || "$base_sha" =~ ^0+$ ]]; then
  base_sha="$(git rev-parse HEAD^)"
fi
git cat-file -e "${base_sha}^{commit}"

for command in psql createdb dropdb; do
  if ! command -v "$command" >/dev/null 2>&1; then
    echo "Required PostgreSQL client command not found: $command" >&2
    exit 1
  fi
done

old_schema_dir="${RUNNER_TEMP:-/tmp}/schema-upgrade-prior-${GITHUB_RUN_ID:-local}"
cleanup() {
  dropdb --if-exists --host=localhost --username=postgres api_schema_upgrade >/dev/null 2>&1 || true
  if git worktree list --porcelain | grep -Fq "worktree $old_schema_dir"; then
    git worktree remove --force "$old_schema_dir" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

export PGPASSWORD=postgres
dropdb --if-exists --host=localhost --username=postgres api_schema_upgrade
createdb --host=localhost --username=postgres api_schema_upgrade

git worktree add --detach "$old_schema_dir" "$base_sha"
ln -s "$workspace_root/node_modules" "$old_schema_dir/node_modules"
ln -s "$workspace_root/lib/db/node_modules" "$old_schema_dir/lib/db/node_modules"

echo "Creating prior schema from ${base_sha}..."
(
  cd "$old_schema_dir"
  DATABASE_URL="$database_url" pnpm --filter @workspace/db run push-force
)

echo "Seeding representative workspace, outlet, team, and stock records..."
psql "$database_url" --set=ON_ERROR_STOP=1 --file=scripts/schema-upgrade/seed-prior-data.sql

echo "Applying the current schema..."
DATABASE_URL="$database_url" pnpm --filter @workspace/db run push-force

echo "Checking existing records after the schema upgrade..."
psql "$database_url" --set=ON_ERROR_STOP=1 --file=scripts/schema-upgrade/assert-preserved-data.sql
