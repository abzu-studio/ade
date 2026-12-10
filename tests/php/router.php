<?php
// Router for `php -S`, mirroring php/.htaccess. Used only by scripts/mysql-engine-test.sh.
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if (preg_match('#^/api/v2/(.*)$#', $path, $m)) { $_GET['path'] = $m[1]; require __DIR__ . '/../../php/v2.php'; return true; }
if (preg_match('#^/api/auth/(.+)$#', $path, $m)) { $_GET['auth'] = $m[1]; require __DIR__ . '/../../php/api.php'; return true; }
if ($path === '/api/store' || $path === '/api/store/') { require __DIR__ . '/../../php/api.php'; return true; }
if (preg_match('#^/api/store/(append|put)$#', $path, $m)) { $_GET['op'] = $m[1]; require __DIR__ . '/../../php/api.php'; return true; }
http_response_code(404);
echo '{}';
return true;
