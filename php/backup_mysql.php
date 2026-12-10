<?php
// Daily backup of Adê's MySQL database. Command line only (a cron job on the host):
//   php /path/to/the/web/folder/backup_mysql.php
// Writes /home/<user>/ade-backups/ade-mysql-YYYY-MM-DD.sql.gz (plain SQL, restored with
// `gunzip -c file | mysql db`) and deletes backups older than 30 days. Reads the connection from
// ade-data/mysql.php, so the password never shows in the cron job. From the web, .htaccess blocks it
// and it does nothing anyway.

declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require __DIR__ . '/store_mysql.php';

$home = preg_match('#^(/home/[^/]+)/#', __DIR__, $m) ? $m[1] : (getenv('ADE_HOME') ?: dirname(__DIR__, 2));
$dir = getenv('ADE_DATA') ?: "$home/ade-data";
$out = getenv('ADE_BACKUPS') ?: "$home/ade-backups";
$pdo = mysql_connect_ade($dir);
if (!$pdo) { fwrite(STDERR, "Sin ade-data/mysql.php\n"); exit(1); }
if (!is_dir($out) && !mkdir($out, 0700, true)) { fwrite(STDERR, "No se pudo crear $out\n"); exit(1); }

$file = "$out/ade-mysql-" . gmdate('Y-m-d') . '.sql.gz';
$tmp = "$file.tmp";
$gz = gzopen($tmp, 'wb6');
gzwrite($gz, "-- Adê · MySQL backup · " . gmdate('c') . "\nSET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS = 0;\n");
$tables = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
$rows = 0;
foreach ($tables as $t) {
  if (!preg_match('/^[a-z_]+$/', $t)) continue;
  gzwrite($gz, "\nDELETE FROM `$t`;\n");
  $st = $pdo->query("SELECT * FROM `$t`");
  $batch = [];
  $cols = null;
  while ($r = $st->fetch()) {
    $cols ??= '(`' . implode('`, `', array_keys($r)) . '`)';
    $batch[] = '(' . implode(', ', array_map(fn($v) => $v === null ? 'NULL' : (is_bool($v) ? (int)$v : $pdo->quote((string)$v)), $r)) . ')';
    $rows++;
    if (count($batch) === 200) { gzwrite($gz, "INSERT INTO `$t` $cols VALUES\n" . implode(",\n", $batch) . ";\n"); $batch = []; }
  }
  if ($batch) gzwrite($gz, "INSERT INTO `$t` $cols VALUES\n" . implode(",\n", $batch) . ";\n");
}
gzwrite($gz, "\nSET FOREIGN_KEY_CHECKS = 1;\n");
gzclose($gz);
rename($tmp, $file);
@chmod($file, 0600);

$gone = 0;
foreach (glob("$out/ade-mysql-*.sql.gz") ?: [] as $old) {
  if (filemtime($old) < time() - 30 * 86400) { unlink($old); $gone++; }
}
echo "OK $file · " . count($tables) . " tablas · $rows filas · $gone copias viejas borradas\n";
