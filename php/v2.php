<?php
// Adê API v2 (MySQL). Lives next to api.php (JSON) without touching it: while <ade-data>/mysql.php
// does not exist it answers 503 and the installation keeps running on JSON. Same accounts and session.
//   GET /api/v2/spaces          → [{id, name, timeZone, version}]
//   GET /api/v2/spaces/<id>     → {space, versions}; un viewer no recibe correos ni notas
//   GET /api/v2/spaces/<id>/changes?before=<at>&limit=50  → change log, newest first
//   POST /api/v2/spaces         → creates an empty space {id, name, timeZone}
//   POST /api/v2/spaces/<id>/changes  → applies a ChangeSet; 409 {stale} if someone saved first

declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

$dir = getenv('ADE_DATA') ?: (preg_match('#^(/home/[^/]+)/#', __DIR__, $m) ? $m[1] . '/ade-data' : dirname(__DIR__, 2) . '/ade-data');

function reply(int $status, array $value): void {
  http_response_code($status);
  echo json_encode($value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION);
  exit;
}

require __DIR__ . '/auth.php';
require __DIR__ . '/store_mysql.php';
require __DIR__ . '/write_mysql.php';

if (!is_dir($dir)) reply(503, ['error' => 'Sin carpeta de datos']);
start_session($dir);
$me = current_user($dir);
if (!$me) reply(401, ['error' => 'Inicia sesión']);
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
// Writes must carry a custom header: a browser cannot send it cross-site without a CORS preflight.
if ($method === 'POST' && ($_SERVER['HTTP_X_ADE'] ?? '') !== '1') reply(403, ['error' => 'Solicitud no permitida']);
if ($method === 'POST' && !in_array($me['role'], ['admin', 'editor'], true)) reply(403, ['error' => 'Tu cuenta es de solo lectura']);
if ($method !== 'GET' && $method !== 'POST') reply(405, ['error' => 'Método no permitido']);

$path = array_values(array_filter(explode('/', trim((string)($_GET['path'] ?? ''), '/')), 'strlen'));

// The move to MySQL: while mysql.pending.php exists (and mysql.php does not yet), an admin can move
// the JSON data to MySQL. The browser sends the visible space of each branch and the JSON token it
// read; here, under the same lock api.php uses, it checks nobody saved since, imports, reads back and
// compares, and only then does mysql.pending.php become mysql.php. From then on api.php refuses
// writes and every browser moves to MySQL on reload.
if ($path === ['cutover']) {
  if ($me['role'] !== 'admin') reply(403, ['error' => 'Solo un admin puede hacerlo']);
  $pending = "$dir/mysql.pending.php";
  $live = "$dir/mysql.php";
  $ready = is_file($pending) && !is_file($live);
  if ($method === 'GET') reply(200, ['ready' => $ready]);
  if (!$ready) reply(409, ['error' => 'MySQL ya está activo o no está preparado']);
  $raw = file_get_contents('php://input');
  if ($raw === false || strlen($raw) > 100 * 1024 * 1024) reply(413, ['error' => 'El cambio supera 100 MB.']);
  $input = json_decode($raw, true);
  if (!is_array($input) || !is_array($input['spaces'] ?? null)) reply(400, ['error' => 'JSON inválido']);
  $lock = fopen("$dir/workspace.lock", 'c');
  if (!$lock || !flock($lock, LOCK_EX)) reply(500, ['error' => 'No se pudo bloquear el archivo']);
  $text = is_file("$dir/workspace.json") ? file_get_contents("$dir/workspace.json") : null;
  $token = $text === null ? 'empty' : hash('sha256', $text);
  if (($input['token'] ?? '') !== $token) { flock($lock, LOCK_UN); reply(409, ['error' => 'stale']); }
  try {
    $pdo = mysql_connect_ade($dir, 'mysql.pending.php');
    $totals = mysql_import($pdo, $input['spaces'], $me, $token);
  } catch (AdeRule $e) {
    flock($lock, LOCK_UN);
    reply(422, ['error' => $e->getMessage()]);
  } catch (Throwable $e) {
    flock($lock, LOCK_UN);
    error_log('ade cutover: ' . $e->getMessage());
    reply(500, ['error' => 'No se pudo importar']);
  }
  $ok = rename($pending, $live);
  flock($lock, LOCK_UN);
  if (!$ok) reply(500, ['error' => 'Importado, pero no se pudo activar']);
  reply(200, ['totals' => $totals]);
}

try {
  $pdo = mysql_connect_ade($dir);
} catch (PDOException $e) {
  reply(503, ['error' => 'La base de datos no responde']);
}
if (!$pdo) reply(503, ['error' => 'MySQL no está configurado']);

try {
  if ($method === 'POST') {
    $create = $path === ['spaces'];
    if (!$create && (count($path) !== 3 || $path[0] !== 'spaces' || $path[2] !== 'changes')) reply(404, ['error' => 'not found']);
    $raw = file_get_contents('php://input');
    if ($raw === false || strlen($raw) > 100 * 1024 * 1024) reply(413, ['error' => 'El cambio supera 100 MB.']);
    $change = json_decode($raw, true);
    if (!is_array($change)) reply(400, ['error' => 'JSON inválido']);
    try {
      if ($create) reply(201, ['versions' => mysql_create_space($pdo, $change, $me)]);
      reply(200, ['versions' => (object)mysql_apply($pdo, $path[1], $change, $me)]);
    } catch (AdeConflict $e) {
      reply(409, ['error' => 'stale', 'stale' => $e->rows]);
    } catch (AdeRule $e) {
      reply(422, ['error' => $e->getMessage()]);
    }
  }
  if ($path === ['spaces']) reply(200, ['spaces' => mysql_spaces($pdo)]);
  if (count($path) === 3 && $path[0] === 'spaces' && $path[2] === 'changes') {
    $before = isset($_GET['before']) && preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?$/', (string)$_GET['before']) ? (string)$_GET['before'] : null;
    reply(200, ['changes' => mysql_changes($pdo, $path[1], (string)$me['role'], $before, (int)($_GET['limit'] ?? 50))]);
  }
  if (count($path) === 2 && $path[0] === 'spaces') {
    $out = mysql_space($pdo, $path[1], (string)$me['role']);
    if ($out === null) reply(404, ['error' => 'Espacio inexistente']);
    reply(200, $out);
  }
} catch (Throwable $e) {
  error_log('ade v2: ' . $e->getMessage());
  reply(500, ['error' => 'No se pudo leer']);
}
reply(404, ['error' => 'not found']);
