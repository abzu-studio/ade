<?php
// Applies one ChangeSet as a given user and prints the outcome. Used by scripts/mysql-write-test.ts.
//   php tests/php/apply_change.php <ade-data dir> <space id> <change.json>
declare(strict_types=1);
require __DIR__ . '/../../php/store_mysql.php';
require __DIR__ . '/../../php/write_mysql.php';
[$_, $dir, $space, $file] = $argv;
$pdo = mysql_connect_ade($dir) ?? throw new RuntimeException('sin mysql.php');
$change = json_decode((string)file_get_contents($file), true);
try {
  $out = ['status' => 200, 'versions' => mysql_apply($pdo, $space, $change, ['id' => 'test', 'name' => 'Prueba'])];
} catch (AdeConflict $e) {
  $out = ['status' => 409, 'stale' => $e->rows];
} catch (AdeRule $e) {
  $out = ['status' => 422, 'error' => $e->getMessage()];
}
echo json_encode($out, JSON_UNESCAPED_UNICODE);
