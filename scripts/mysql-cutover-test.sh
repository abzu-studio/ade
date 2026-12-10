#!/usr/bin/env bash
# Rehearses the move from JSON to MySQL with a COPY of workspace.json. Never touches production.
#   scripts/mysql-cutover-test.sh <copy of workspace.json>   (same connection variables as mysql-dry-run.sh)
set -euo pipefail
file=${1:?Usage: scripts/mysql-cutover-test.sh <copy of workspace.json>}
here=$(cd "$(dirname "$0")/.." && pwd)
db="ade_cutover_$(date +%s)"
work=$(mktemp -d)
port=${PORT:-8797}
pid=
trap '[ -n "$pid" ] && kill $pid 2>/dev/null; mysql -e "DROP DATABASE IF EXISTS \`$db\`" || true; rm -rf "$work"' EXIT
mysql -e "CREATE DATABASE \`$db\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
mysql "$db" < "$here/db/schema.sql"
socket=$(mysql -N -B -e "SELECT @@socket")
user=${MYSQL_USER:-$(whoami)}
mkdir -p "$work/data"
cp "$file" "$work/data/workspace.json"
cat > "$work/data/mysql.pending.php" <<PHP
<?php return ['dsn' => 'mysql:unix_socket=$socket;dbname=$db;charset=utf8mb4', 'user' => '$user', 'password' => '${MYSQL_PWD:-}'];
PHP
ADE_DATA="$work/data" php -S "127.0.0.1:$port" "$here/tests/php/router.php" > "$work/server.log" 2>&1 &
pid=$!
sleep 1
(cd "$here" && npx tsx scripts/mysql-cutover-test.ts "http://127.0.0.1:$port" "$work/data") || { cat "$work/server.log"; exit 1; }
