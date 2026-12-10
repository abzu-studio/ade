#!/usr/bin/env bash
# Round trip: imports a COPY of workspace.json into a temporary database and checks that the read API
# returns exactly the same (and that a viewer never receives emails or notes). Never touches production.
#   scripts/mysql-roundtrip.sh <copy of workspace.json>     (same connection variables as mysql-dry-run.sh)
set -euo pipefail
file=${1:?Usage: scripts/mysql-roundtrip.sh <copy of workspace.json>}
here=$(cd "$(dirname "$0")/.." && pwd)
db="ade_roundtrip_$(date +%s)"
work=$(mktemp -d)
trap 'mysql -e "DROP DATABASE IF EXISTS \`$db\`" || true; rm -rf "$work"' EXIT
mysql -e "CREATE DATABASE \`$db\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
mysql "$db" < "$here/db/schema.sql"
npx tsx "$here/scripts/mysql-import.ts" sql "$file" | mysql "$db"
socket=$(mysql -N -B -e "SELECT @@socket")
user=${MYSQL_USER:-$(whoami)}
cat > "$work/mysql.php" <<PHP
<?php return ['dsn' => 'mysql:unix_socket=$socket;dbname=$db;charset=utf8mb4', 'user' => '$user', 'password' => '${MYSQL_PWD:-}'];
PHP
php "$here/tests/php/dump_space.php" "$work" editor > "$work/editor.json"
php "$here/tests/php/dump_space.php" "$work" viewer > "$work/viewer.json"
npx tsx "$here/scripts/mysql-roundtrip.ts" "$file" "$work/editor.json" "$work/viewer.json"
# Writes: real changes, a conflict and rules the server stops.
(cd "$here" && ADE_TEST_DB="$db" npx tsx scripts/mysql-write-test.ts "$work")
