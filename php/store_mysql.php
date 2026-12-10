<?php
// Adê on MySQL, reading. Rebuilds a space from the tables in db/schema.sql in the same shape as
// `Space` in src/core/domain.ts, so the interface does not change. What a role may not see is removed
// here, on the server, before it leaves: a `viewer` never receives emails or notes. Each row's
// version goes separately, in `versions`, so writes can detect simultaneous edits without changing
// the shape of the space.

declare(strict_types=1);

/** Connection settings live outside the web root: <ade-data>/mysql.php returns
 * ['dsn' => 'mysql:host=127.0.0.1;dbname=...;charset=utf8mb4', 'user' => '...', 'password' => '...']. */
function mysql_connect_ade(string $dir, string $name = 'mysql.php'): ?PDO {
  $f = $dir . '/' . $name;
  if (!is_file($f)) return null;
  $c = require $f;
  if (!is_array($c) || !isset($c['dsn'], $c['user'], $c['password'])) return null;
  $pdo = new PDO($c['dsn'], $c['user'], $c['password'], [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES => false,
    PDO::ATTR_STRINGIFY_FETCHES => false,
  ]);
  $pdo->exec("SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci, time_zone = '+00:00'");
  return $pdo;
}

/** What each role may read. Everything not listed here is visible to every signed-in role. */
function can_see_private(string $role): bool { return $role === 'admin' || $role === 'editor'; }

function mysql_spaces(PDO $pdo): array {
  return array_map(
    fn($r) => ['id' => $r['id'], 'name' => $r['name'], 'timeZone' => $r['time_zone'], 'version' => (int)$r['version']],
    $pdo->query('SELECT id, name, time_zone, version FROM spaces ORDER BY name, id')->fetchAll(),
  );
}

/** Rows of one table for one space, in a stable order (the order the import wrote them in). */
function mysql_rows(PDO $pdo, string $table, string $space, string $order = 'id'): array {
  static $allowed = ['people', 'person_groups', 'memberships', 'periods', 'components', 'categories', 'events',
    'event_participants', 'attendance', 'volunteering', 'volunteers', 'templates'];
  if (!in_array($table, $allowed, true)) throw new InvalidArgumentException('tabla');
  $st = $pdo->prepare("SELECT * FROM $table WHERE space_id = ? ORDER BY $order");
  $st->execute([$space]);
  return $st->fetchAll();
}

/** Collection → table, as `Space` names them. */
function ade_collection_tables(): array {
  return ['people' => 'people', 'groups' => 'person_groups', 'memberships' => 'memberships', 'periods' => 'periods',
    'components' => 'components', 'categories' => 'categories', 'events' => 'events', 'attendance' => 'attendance',
    'volunteering' => 'volunteering', 'volunteers' => 'volunteers', 'templates' => 'templates'];
}

/** One table row in the shape `Space` uses. Events need their list (`$participants`); a viewer gets
 * emails and notes blanked. */
function ade_client_row(string $c, array $r, array $participants, bool $private): array {
  $note = fn($v) => $private ? (string)$v : '';
  // MySQL hands DATE columns back as 'YYYY-MM-DD', which is the app's own day format.
  $day = fn($v) => $v === null ? null : substr((string)$v, 0, 10);
  switch ($c) {
    case 'people': return ['id' => $r['id'], 'name' => $r['name'], 'email' => $private ? $r['email'] : '', 'active' => (bool)$r['active'], 'notes' => $note($r['notes'])];
    case 'groups': case 'components': return ['id' => $r['id'], 'name' => $r['name']];
    case 'memberships': return ['id' => $r['id'], 'personId' => $r['person_id'], 'groupId' => $r['group_id'], 'start' => $day($r['start_date']), 'end' => $day($r['end_date'])];
    case 'periods': return ['id' => $r['id'], 'name' => $r['name'], 'start' => $day($r['start_date']), 'end' => $day($r['end_date'])];
    case 'categories': return ['id' => $r['id'], 'name' => $r['name'], 'componentId' => $r['component_id']];
    case 'events': return [
      'id' => $r['id'], 'name' => $r['name'], 'date' => $day($r['date']), 'time' => $r['time'], 'componentId' => $r['component_id'],
      'categoryId' => $r['category_id'], 'status' => $r['status'], 'capacity' => (int)$r['capacity'],
      'countsForAttendance' => (bool)$r['counts_for_attendance'], 'participantIds' => $participants, 'notes' => $note($r['notes']),
    ];
    case 'attendance': return ['id' => $r['id'], 'eventId' => $r['event_id'], 'personId' => $r['person_id'], 'status' => $r['status'], 'notes' => $note($r['notes'])];
    case 'volunteering': return [
      'id' => $r['id'], 'name' => $r['name'], 'date' => $day($r['date']), 'time' => $r['time'], 'categoryId' => $r['category_id'],
      'capacity' => (int)$r['capacity'], 'status' => $r['status'], 'notes' => $note($r['notes']),
    ];
    case 'volunteers': return [
      'id' => $r['id'], 'volunteeringId' => $r['volunteering_id'], 'personId' => $r['person_id'], 'status' => $r['status'],
      'notes' => $note($r['notes']), 'creditCategoryId' => $r['credit_category_id'],
    ];
    case 'templates':
      $t = ['id' => $r['id'], 'name' => $r['name']];
      if ($r['margin_top'] !== null) $t['marginTop'] = 0 + $r['margin_top'];
      if ($r['margin_bottom'] !== null) $t['marginBottom'] = 0 + $r['margin_bottom'];
      $t['backgroundPDF'] = $r['background_pdf'];
      $t['blocks'] = json_decode($r['blocks'], true, 64, JSON_THROW_ON_ERROR);
      return $t;
  }
  throw new InvalidArgumentException('colección');
}

/** One space as `Space`, plus the version of every row. Null when it does not exist. */
function mysql_space(PDO $pdo, string $id, string $role): ?array {
  $st = $pdo->prepare('SELECT id, name, time_zone, version FROM spaces WHERE id = ?');
  $st->execute([$id]);
  $s = $st->fetch();
  if (!$s) return null;
  $private = can_see_private($role);
  $versions = ['space' => (int)$s['version']];
  $participants = [];
  foreach (mysql_rows($pdo, 'event_participants', $id, 'event_id, position') as $p) $participants[$p['event_id']][] = $p['person_id'];
  $space = ['id' => $s['id'], 'name' => $s['name'], 'timeZone' => $s['time_zone']];
  foreach (ade_collection_tables() as $c => $table) {
    $space[$c] = [];
    foreach (mysql_rows($pdo, $table, $id) as $r) {
      $versions[$c][$r['id']] = (int)$r['version'];
      $space[$c][] = ade_client_row($c, $r, $participants[$r['id']] ?? [], $private);
    }
  }
  return ['space' => $space, 'versions' => $versions];
}

/** The change log, newest first, one entry per saved change (rows written together share `at`).
 * `$before` pages back: only changes older than that time. A viewer gets emails and notes blanked. */
function mysql_changes(PDO $pdo, string $space, string $role, ?string $before, int $limit): array {
  $limit = max(1, min(200, $limit));
  $q = 'SELECT DISTINCT at FROM changes WHERE space_id = ?' . ($before !== null ? ' AND at < ?' : '') . " ORDER BY at DESC LIMIT $limit";
  $st = $pdo->prepare($q);
  $st->execute($before !== null ? [$space, $before] : [$space]);
  $times = $st->fetchAll(PDO::FETCH_COLUMN);
  if (!$times) return [];
  $marks = implode(',', array_fill(0, count($times), '?'));
  $st = $pdo->prepare("SELECT at, author, label, entity, entity_id, before_json, after_json FROM changes WHERE space_id = ? AND at IN ($marks) ORDER BY id");
  $st->execute([$space, ...$times]);
  $private = can_see_private($role);
  $hide = function ($v) use ($private) {
    if (!is_array($v) || $private) return $v;
    foreach (['email', 'notes'] as $k) if (array_key_exists($k, $v)) $v[$k] = '';
    return $v;
  };
  $out = [];
  foreach ($st->fetchAll() as $r) {
    $at = (string)$r['at'];
    $out[$at] ??= ['at' => $at, 'author' => $r['author'], 'label' => $r['label'], 'rows' => []];
    $out[$at]['rows'][] = [
      'entity' => $r['entity'], 'id' => $r['entity_id'],
      'before' => $hide($r['before_json'] === null ? null : json_decode($r['before_json'], true)),
      'after' => $hide($r['after_json'] === null ? null : json_decode($r['after_json'], true)),
    ];
  }
  krsort($out, SORT_STRING);
  return array_values($out);
}
