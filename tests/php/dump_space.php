<?php
// Prints {spaceId: mysql_space(...)} for every space, as a given role. Used by scripts/mysql-roundtrip.sh.
//   php tests/php/dump_space.php <ade-data dir> <role>
declare(strict_types=1);
require __DIR__ . '/../../php/store_mysql.php';
[$_, $dir, $role] = $argv;
$pdo = mysql_connect_ade($dir) ?? throw new RuntimeException('sin mysql.php');
$out = [];
foreach (mysql_spaces($pdo) as $s) $out[$s['id']] = mysql_space($pdo, $s['id'], $role);
echo json_encode($out, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION);
