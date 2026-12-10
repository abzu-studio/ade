<?php
// Adê storage for PHP hosts. The rules run in the browser; this file only keeps the JSON
// database: read it, append one revision on top of the heads the client read, or replace it.
// Writes carry the SHA-256 of the file they read; a different one means someone saved first (409).

declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

// Data lives outside the public folder so it is never served as a file.
// On a typical shared host that is /home/<user>/ade-data, beside (not inside) the websites.
$dir = getenv('ADE_DATA') ?: (preg_match('#^(/home/[^/]+)/#', __DIR__, $m) ? $m[1] . '/ade-data' : dirname(__DIR__, 2) . '/ade-data');
$file = $dir . '/workspace.json';
$previous = $dir . '/workspace.previous.json';
$lockFile = $dir . '/workspace.lock';

function reply(int $status, array $value): void {
  http_response_code($status);
  echo json_encode($value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
  exit;
}
function token(?string $text): string { return $text === null ? 'empty' : hash('sha256', $text); }

if (!is_dir($dir) && !mkdir($dir, 0700, true)) reply(500, ['error' => 'No se pudo crear la carpeta de datos']);
if (!is_file($dir . '/.htaccess')) @file_put_contents($dir . '/.htaccess', "Require all denied\n");

$op = trim((string)($_GET['op'] ?? ''), '/');
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

require __DIR__ . '/auth.php';
start_session($dir);
// Writes must carry a custom header: a browser cannot send it cross-site without a CORS preflight.
if ($method === 'POST' && ($_SERVER['HTTP_X_ADE'] ?? '') !== '1') reply(403, ['error' => 'Solicitud no permitida']);
if (isset($_GET['auth'])) auth_route($dir, trim((string)$_GET['auth'], '/'), $method);

$me = current_user($dir);
if (!$me) reply(401, ['error' => 'Inicia sesión']);
if ($method === 'POST' && $me['role'] === 'viewer') reply(403, ['error' => 'Tu cuenta es de solo lectura']);

if ($method === 'GET' && $op === '') {
  $text = is_file($file) ? file_get_contents($file) : null;
  $db = $text === null ? null : json_decode($text, true);
  $out = json_encode(['token' => token($text), 'db' => ($db && !empty($db['spaces'])) ? $db : null], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION);
  echo $out;
  exit;
}

if ($method !== 'POST' || !in_array($op, ['append', 'put'], true)) reply(404, ['error' => 'not found']);


$raw = file_get_contents('php://input');
if ($raw === false || strlen($raw) > 100 * 1024 * 1024) reply(413, ['error' => 'El archivo supera 100 MB.']);
$input = json_decode($raw, true);
if (!is_array($input)) reply(400, ['error' => 'JSON inválido']);

$lock = fopen($lockFile, 'c');
if (!$lock || !flock($lock, LOCK_EX)) reply(500, ['error' => 'No se pudo bloquear el archivo']);
// Once MySQL is active (v2.php switches it under this same lock) the JSON file is a read-only
// archive: a tab still in JSON mode gets "stale", reloads and moves to MySQL.
if (is_file($dir . '/mysql.php')) { flock($lock, LOCK_UN); reply(409, ['error' => 'stale']); }

$text = is_file($file) ? file_get_contents($file) : null;
if (($input['token'] ?? '') !== token($text)) { flock($lock, LOCK_UN); reply(409, ['error' => 'stale']); }

if ($op === 'put') {
  $next = $input['db'] ?? null;
  if (!is_array($next) || !in_array($next['schemaVersion'] ?? null, [1, 2], true) || !is_array($next['spaces'] ?? null)) {
    flock($lock, LOCK_UN); reply(400, ['error' => 'Versión de datos no compatible']);
  }
} else {
  $db = $text === null ? null : json_decode($text, true);
  $rev = $input['revision'] ?? null;
  if (!is_array($db) || !is_array($rev)) { flock($lock, LOCK_UN); reply(400, ['error' => 'Espacio inexistente']); }
  $found = false;
  foreach ($db['spaces'] as &$branch) {
    if ($branch['id'] !== ($input['spaceId'] ?? null)) continue;
    $heads = $branch['heads']; sort($heads);
    $parents = $rev['parents'] ?? []; sort($parents);
    if ($heads !== $parents) { flock($lock, LOCK_UN); reply(409, ['error' => 'stale']); }
    $branch['revisions'][] = $rev;
    $branch['heads'] = [$rev['id']];
    $found = true;
  }
  unset($branch);
  if (!$found) { flock($lock, LOCK_UN); reply(400, ['error' => 'Espacio inexistente']); }
  $next = $db;
}

$out = json_encode($next, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION | JSON_PRETTY_PRINT);
if ($text !== null) @copy($file, $previous);
$tmp = $file . '.tmp';
if (file_put_contents($tmp, $out, LOCK_EX) === false || !rename($tmp, $file)) { flock($lock, LOCK_UN); reply(500, ['error' => 'No se pudo guardar']); }
flock($lock, LOCK_UN);
reply(200, ['token' => token($out)]);
