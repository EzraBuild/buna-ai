#!/usr/bin/env bash
# Create a migration from the schema without prompts, then apply it. Non-destructive.
# Usage: bash scripts/db-new-migration.sh <name>
set -euo pipefail
name="${1:?migration name}"
dir="prisma/migrations/$(date -u +%Y%m%d%H%M%S)_${name}"
sql="$(npx prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script)"
if ! grep -qvE '^\s*(--.*)?$' <<<"$sql"; then echo "No schema changes."; exit 0; fi
mkdir -p "$dir"
printf '%s\n' "$sql" > "$dir/migration.sql"
npx prisma migrate deploy
npx prisma generate
echo "Created $dir"
