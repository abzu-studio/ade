<?php
// Accounts for Adê on a PHP host. Users live in users.json beside the data, passwords are
// stored with password_hash, and the session is an HttpOnly cookie. The first visit creates
// the administrator; after that only an administrator adds or removes people.
// Roles: admin (people + data), editor (data), viewer (read only).

declare(strict_types=1);

const ROLES = ['admin', 'editor', 'viewer'];

function https_request(): bool {
  if (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') return true;
  if (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https') return true;
  return str_contains($_SERVER['HTTP_CF_VISITOR'] ?? '', 'https');
}

function start_session(string $dir): void {
  $path = $dir . '/sessions';
  if (!is_dir($path)) mkdir($path, 0700, true);
  session_save_path($path);
  session_name('ade_sid');
  ini_set('session.gc_maxlifetime', (string)(60 * 60 * 24 * 30));
  ini_set('session.use_strict_mode', '1');
  session_set_cookie_params(['lifetime' => 60 * 60 * 24 * 30, 'path' => '/', 'secure' => https_request(), 'httponly' => true, 'samesite' => 'Lax']);
  session_start();
}

function users_load(string $dir): array {
  $f = $dir . '/users.json';
  if (!is_file($f)) return [];
  $data = json_decode((string)file_get_contents($f), true);
  return is_array($data['users'] ?? null) ? $data['users'] : [];
}

function users_save(string $dir, array $users): void {
  $f = $dir . '/users.json';
  $tmp = $f . '.tmp';
  file_put_contents($tmp, json_encode(['users' => array_values($users)], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX);
  rename($tmp, $f);
  @chmod($f, 0600);
}

function public_user(array $u): array {
  return ['id' => $u['id'], 'name' => $u['name'], 'email' => $u['email'], 'role' => $u['role'], 'created' => $u['created'] ?? null];
}

function current_user(string $dir): ?array {
  $id = $_SESSION['uid'] ?? null;
  if (!$id) return null;
  foreach (users_load($dir) as $u) {
    // A changed password invalidates sessions opened with the old one.
    if ($u['id'] === $id && hash_equals((string)($u['stamp'] ?? ''), (string)($_SESSION['stamp'] ?? ''))) return $u;
  }
  return null;
}

function client_ip(): string {
  return (string)($_SERVER['HTTP_CF_CONNECTING_IP'] ?? $_SERVER['REMOTE_ADDR'] ?? 'unknown');
}

/** Eight failed sign-ins per address in fifteen minutes, then a pause. */
function throttle(string $dir, bool $failed = false): bool {
  $f = $dir . '/attempts.json';
  $all = is_file($f) ? (json_decode((string)file_get_contents($f), true) ?: []) : [];
  $now = time();
  $key = hash('sha256', client_ip());
  $list = array_values(array_filter($all[$key] ?? [], fn($t) => $t > $now - 900));
  if ($failed) $list[] = $now;
  $all[$key] = $list;
  foreach ($all as $k => $v) if (!$v) unset($all[$k]);
  file_put_contents($f, json_encode($all), LOCK_EX);
  return count($list) < 8;
}

function valid_email(string $e): bool { return (bool)filter_var($e, FILTER_VALIDATE_EMAIL); }
function valid_password(string $p): bool { return mb_strlen($p) >= 10 && mb_strlen($p) <= 200; }
function uid(): string { return bin2hex(random_bytes(12)); }

function sign_in(array $u): void {
  session_regenerate_id(true);
  $_SESSION['uid'] = $u['id'];
  $_SESSION['stamp'] = $u['stamp'] ?? '';
}

/** Handles /api/auth/<route>. Never returns. */
function auth_route(string $dir, string $route, string $method): void {
  $users = users_load($dir);
  $me = current_user($dir);
  $input = [];
  if ($method === 'POST') {
    $input = json_decode((string)file_get_contents('php://input'), true) ?: [];
  }
  $isAdmin = $me && $me['role'] === 'admin';

  switch ("$method $route") {
    case 'GET me':
      reply(200, ['user' => $me ? public_user($me) : null, 'setup' => count($users) === 0]);

    case 'POST setup':
      if (count($users) > 0) reply(403, ['error' => 'Ya hay cuentas creadas']);
      // An optional one-time installation code beside this file keeps strangers from claiming the first account.
      $codeFile = __DIR__ . '/setup.code';
      if (is_file($codeFile)) {
        if (!throttle($dir)) reply(429, ['error' => 'Demasiados intentos. Espera unos minutos.']);
        if (!hash_equals(trim((string)file_get_contents($codeFile)), trim((string)($input['code'] ?? '')))) { throttle($dir, true); reply(403, ['error' => 'Código de instalación incorrecto']); }
      }
      $name = trim((string)($input['name'] ?? ''));
      $email = strtolower(trim((string)($input['email'] ?? '')));
      $password = (string)($input['password'] ?? '');
      if ($name === '' || mb_strlen($name) > 120) reply(400, ['error' => 'El nombre es obligatorio (máximo 240 caracteres).']);
      if (!valid_email($email)) reply(400, ['error' => 'Correo electrónico inválido']);
      if (!valid_password($password)) reply(400, ['error' => 'La contraseña necesita al menos 10 caracteres']);
      $u = ['id' => uid(), 'name' => $name, 'email' => $email, 'role' => 'admin', 'hash' => password_hash($password, PASSWORD_DEFAULT), 'stamp' => uid(), 'created' => gmdate('c')];
      users_save($dir, [$u]);
      sign_in($u);
      reply(200, ['user' => public_user($u)]);

    case 'POST login':
      if (!throttle($dir)) reply(429, ['error' => 'Demasiados intentos. Espera unos minutos.']);
      $email = strtolower(trim((string)($input['email'] ?? '')));
      $password = (string)($input['password'] ?? '');
      foreach ($users as $u) {
        if ($u['email'] === $email && password_verify($password, $u['hash'])) {
          sign_in($u);
          reply(200, ['user' => public_user($u)]);
        }
      }
      throttle($dir, true);
      reply(401, ['error' => 'Correo o contraseña incorrectos']);

    case 'POST logout':
      $_SESSION = [];
      session_destroy();
      reply(200, ['ok' => true]);

    case 'POST password':
      if (!$me) reply(401, ['error' => 'Inicia sesión']);
      if (!password_verify((string)($input['current'] ?? ''), $me['hash'])) reply(400, ['error' => 'La contraseña actual no es correcta']);
      if (!valid_password((string)($input['next'] ?? ''))) reply(400, ['error' => 'La contraseña necesita al menos 10 caracteres']);
      foreach ($users as &$u) if ($u['id'] === $me['id']) { $u['hash'] = password_hash((string)$input['next'], PASSWORD_DEFAULT); $u['stamp'] = uid(); sign_in($u); }
      unset($u);
      users_save($dir, $users);
      reply(200, ['ok' => true]);

    case 'GET users':
      if (!$isAdmin) reply(403, ['error' => 'Solo un administrador']);
      reply(200, ['users' => array_map('public_user', $users)]);

    case 'POST users':
      if (!$isAdmin) reply(403, ['error' => 'Solo un administrador']);
      $name = trim((string)($input['name'] ?? ''));
      $email = strtolower(trim((string)($input['email'] ?? '')));
      $role = (string)($input['role'] ?? 'editor');
      $password = (string)($input['password'] ?? '');
      if ($name === '' || mb_strlen($name) > 120) reply(400, ['error' => 'El nombre es obligatorio (máximo 240 caracteres).']);
      if (!valid_email($email)) reply(400, ['error' => 'Correo electrónico inválido']);
      if (!in_array($role, ROLES, true)) reply(400, ['error' => 'Rol inválido']);
      if (!valid_password($password)) reply(400, ['error' => 'La contraseña necesita al menos 10 caracteres']);
      foreach ($users as $u) if ($u['email'] === $email) reply(409, ['error' => 'Ya existe una cuenta con ese correo']);
      $users[] = ['id' => uid(), 'name' => $name, 'email' => $email, 'role' => $role, 'hash' => password_hash($password, PASSWORD_DEFAULT), 'stamp' => uid(), 'created' => gmdate('c')];
      users_save($dir, $users);
      reply(200, ['users' => array_map('public_user', $users)]);

    case 'POST users/update':
      if (!$isAdmin) reply(403, ['error' => 'Solo un administrador']);
      $id = (string)($input['id'] ?? '');
      // Your own password changes through 'password', which asks for the current one and keeps you signed in.
      if (isset($input['password']) && $id === $me['id']) reply(400, ['error' => 'Cambia tu contraseña en «Cambiar contraseña»']);
      $admins = count(array_filter($users, fn($u) => $u['role'] === 'admin'));
      foreach ($users as &$u) {
        if ($u['id'] !== $id) continue;
        if (isset($input['role'])) {
          if (!in_array($input['role'], ROLES, true)) reply(400, ['error' => 'Rol inválido']);
          if ($u['role'] === 'admin' && $input['role'] !== 'admin' && $admins <= 1) reply(400, ['error' => 'Debe quedar al menos un administrador']);
          $u['role'] = $input['role'];
        }
        if (isset($input['password'])) {
          if (!valid_password((string)$input['password'])) reply(400, ['error' => 'La contraseña necesita al menos 10 caracteres']);
          $u['hash'] = password_hash((string)$input['password'], PASSWORD_DEFAULT);
          $u['stamp'] = uid();
        }
      }
      unset($u);
      users_save($dir, $users);
      reply(200, ['users' => array_map('public_user', $users)]);

    case 'POST users/delete':
      if (!$isAdmin) reply(403, ['error' => 'Solo un administrador']);
      $id = (string)($input['id'] ?? '');
      if ($id === $me['id']) reply(400, ['error' => 'No puedes eliminar tu propia cuenta']);
      $users = array_values(array_filter($users, fn($u) => $u['id'] !== $id));
      users_save($dir, $users);
      reply(200, ['users' => array_map('public_user', $users)]);
  }
  reply(404, ['error' => 'not found']);
}
