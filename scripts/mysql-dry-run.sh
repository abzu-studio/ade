#!/usr/bin/env bash
# Dry run of the import: creates a temporary database, loads the schema and the data from a COPY of
# workspace.json and compares the figures with the file's. Drops the temporary database at the end.
# Never touches production. Needs the `mysql` client with access to a test server
# (MYSQL_HOST, MYSQL_USER, MYSQL_PWD... or ~/.my.cnf).
#   scripts/mysql-dry-run.sh <copy of workspace.json>
set -euo pipefail
file=${1:?Usage: scripts/mysql-dry-run.sh <copy of workspace.json>}
here=$(cd "$(dirname "$0")/.." && pwd)
db="ade_dryrun_$(date +%s)"
work=$(mktemp -d)
trap 'mysql -e "DROP DATABASE IF EXISTS \`$db\`" || true; rm -rf "$work"' EXIT

npx tsx "$here/scripts/mysql-import.ts" sql "$file" > "$work/import.sql"
npx tsx "$here/scripts/mysql-import.ts" totals "$file" > "$work/expected.tsv"
mysql -e "CREATE DATABASE \`$db\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
mysql "$db" < "$here/db/schema.sql"
mysql "$db" < "$work/import.sql"
# Zero figures do not show up in the GROUP BY: drop them from the expected ones too before comparing.
mysql -N -B "$db" < "$here/db/totals.sql" | sort > "$work/actual.tsv"
grep -v -P '\t0$' "$work/expected.tsv" > "$work/expected-nonzero.tsv" || true
if diff -u "$work/expected-nonzero.tsv" "$work/actual.tsv"; then
  echo "OK: $(wc -l < "$work/actual.tsv") matching figures in $(cut -f1 "$work/actual.tsv" | sort -u | wc -l) space(s)."
else
  echo "DIFFERENCES: the import does not match. Stop here." >&2
  exit 1
fi
# Importing twice must leave the same result (so the import can be repeated during the switch window).
mysql "$db" < "$work/import.sql"
mysql -N -B "$db" < "$here/db/totals.sql" | sort | diff -q - "$work/actual.tsv" >/dev/null && echo "OK: repeating the import leaves the same result."
