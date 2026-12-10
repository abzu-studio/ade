<?php
// Adê on MySQL, writing. Applies a ChangeSet (src/core/sync.ts) in a single transaction:
//   1. locks the rows it touches and compares their versions with the ones the browser read (409 if not),
//   2. checks every row with the same field rules as src/core/rules.ts,
//   3. deletes (children first), writes (parents first) and bumps each row's version,
//   4. re-checks the cross-row rules (capacities, overlaps, categories, credits),
//   5. records each change in `changes` (who, when, before and after).
// If anything fails, nothing is left half done. The foreign keys in db/schema.sql cover the rest.

declare(strict_types=1);

final class AdeConflict extends RuntimeException {
  public function __construct(public array $rows) { parent::__construct('stale'); }
}
final class AdeRule extends RuntimeException {}

/** Now in UTC with milliseconds, the format of `changes.at` (connections run in +00:00). */
function ade_now(): string { return (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d H:i:s.v'); }

function rule(bool $ok, string $message): void { if (!$ok) throw new AdeRule($message); }
function chars(string $s): int { return mb_strlen($s, 'UTF-8'); }
function v_id($s): string { rule(is_string($s) && strlen($s) <= 120 && preg_match('/^[a-zA-Z0-9_-]+$/', $s) === 1, 'Identificador inválido'); return $s; }
function v_title($s): string { rule(is_string($s) && trim($s) !== '' && chars($s) <= 240, 'El nombre es obligatorio (máximo 240 caracteres).'); return $s; }
function v_note($s): string { rule(is_string($s) && chars($s) <= 20000, 'El texto supera 20 000 caracteres.'); return $s; }
function v_day($s): string {
  rule(is_string($s) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $s) === 1 && checkdate((int)substr($s, 5, 2), (int)substr($s, 8, 2), (int)substr($s, 0, 4)), "Fecha inválida: " . (is_string($s) ? $s : ''));
  return $s;
}
function v_time($s): string { rule(is_string($s) && preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $s) === 1, 'Hora inválida'); return $s; }
function v_capacity($n): int { rule(is_int($n) && $n >= 0 && $n <= 100000, 'Capacidad inválida'); return $n; }
function v_bool($b): bool { rule(is_bool($b), 'Valor inválido'); return $b; }
function v_in($s, array $allowed, string $message): string { rule(is_string($s) && in_array($s, $allowed, true), $message); return $s; }
function v_opt_id($s): ?string { return $s === null ? null : v_id($s); }
/** Exactly these keys, nothing more (the JSON reader in codec.ts rejects unknown fields too). */
function v_keys(array $row, array $keys): void {
  $got = array_keys($row); sort($got); $want = $keys; sort($want);
  rule($got === $want, 'Campos inválidos');
}

/** Table, columns and a row → values mapper for every collection. Order = parents first. */
function ade_tables(): array {
  return [
    'people' => ['people', ['id', 'name', 'email', 'active', 'notes'], function (array $r): array {
      v_keys($r, ['id', 'name', 'email', 'active', 'notes']);
      rule(is_string($r['email']) && ($r['email'] === '' || (preg_match('/^[^\s@]+@[^\s@]+\.[^\s@]+$/u', $r['email']) === 1 && strlen($r['email']) <= 320)), 'Correo electrónico inválido');
      return [v_id($r['id']), v_title($r['name']), $r['email'], v_bool($r['active']) ? 1 : 0, v_note($r['notes'])];
    }],
    'groups' => ['person_groups', ['id', 'name'], function (array $r): array {
      v_keys($r, ['id', 'name']);
      return [v_id($r['id']), v_title($r['name'])];
    }],
    'components' => ['components', ['id', 'name'], function (array $r): array {
      v_keys($r, ['id', 'name']);
      return [v_id($r['id']), v_title($r['name'])];
    }],
    'periods' => ['periods', ['id', 'name', 'start_date', 'end_date'], function (array $r): array {
      v_keys($r, ['id', 'name', 'start', 'end']);
      rule(v_day($r['start']) <= v_day($r['end']), 'El período termina antes de comenzar');
      return [v_id($r['id']), v_title($r['name']), $r['start'], $r['end']];
    }],
    'categories' => ['categories', ['id', 'name', 'component_id'], function (array $r): array {
      v_keys($r, ['id', 'name', 'componentId']);
      return [v_id($r['id']), v_title($r['name']), v_id($r['componentId'])];
    }],
    'memberships' => ['memberships', ['id', 'person_id', 'group_id', 'start_date', 'end_date'], function (array $r): array {
      v_keys($r, ['id', 'personId', 'groupId', 'start', 'end']);
      v_day($r['start']);
      if ($r['end'] !== null) rule(v_day($r['end']) >= $r['start'], 'Fechas de membresía inválidas');
      return [v_id($r['id']), v_id($r['personId']), v_id($r['groupId']), $r['start'], $r['end']];
    }],
    'events' => ['events', ['id', 'name', 'date', 'time', 'component_id', 'category_id', 'status', 'capacity', 'counts_for_attendance', 'notes'], function (array $r): array {
      v_keys($r, ['id', 'name', 'date', 'time', 'componentId', 'categoryId', 'status', 'capacity', 'countsForAttendance', 'participantIds', 'notes']);
      rule(is_array($r['participantIds']) && array_is_list($r['participantIds']), 'Participante inexistente o de otro espacio');
      foreach ($r['participantIds'] as $p) v_id($p);
      rule(count(array_unique($r['participantIds'])) === count($r['participantIds']), 'Participante duplicado');
      rule(count($r['participantIds']) <= v_capacity($r['capacity']), 'Se excedió la capacidad del evento');
      return [v_id($r['id']), v_title($r['name']), v_day($r['date']), v_time($r['time']), v_id($r['componentId']), v_opt_id($r['categoryId']),
        v_in($r['status'], ['draft', 'scheduled', 'completed', 'cancelled'], 'Estado de evento inválido'), $r['capacity'],
        v_bool($r['countsForAttendance']) ? 1 : 0, v_note($r['notes'])];
    }],
    'attendance' => ['attendance', ['id', 'event_id', 'person_id', 'status', 'notes'], function (array $r): array {
      v_keys($r, ['id', 'eventId', 'personId', 'status', 'notes']);
      return [v_id($r['id']), v_id($r['eventId']), v_id($r['personId']),
        v_in($r['status'], ['present', 'absent', 'excused', 'pending'], 'Estado de asistencia inválido'), v_note($r['notes'])];
    }],
    'volunteering' => ['volunteering', ['id', 'name', 'date', 'time', 'category_id', 'capacity', 'status', 'notes'], function (array $r): array {
      v_keys($r, ['id', 'name', 'date', 'time', 'categoryId', 'capacity', 'status', 'notes']);
      return [v_id($r['id']), v_title($r['name']), v_day($r['date']), v_time($r['time']), v_opt_id($r['categoryId']), v_capacity($r['capacity']),
        v_in($r['status'], ['open', 'closed', 'cancelled'], 'Estado de voluntariado inválido'), v_note($r['notes'])];
    }],
    'volunteers' => ['volunteers', ['id', 'volunteering_id', 'person_id', 'status', 'notes', 'credit_category_id'], function (array $r): array {
      v_keys($r, ['id', 'volunteeringId', 'personId', 'status', 'notes', 'creditCategoryId']);
      $status = v_in($r['status'], ['interested', 'selected', 'completed', 'declined', 'absent'], 'Estado de voluntario inválido');
      if ($r['creditCategoryId'] !== null) rule($status === 'completed', 'Solo cuenta para el % un voluntariado completado');
      return [v_id($r['id']), v_id($r['volunteeringId']), v_id($r['personId']), $status, v_note($r['notes']), v_opt_id($r['creditCategoryId'])];
    }],
    'templates' => ['templates', ['id', 'name', 'margin_top', 'margin_bottom', 'background_pdf', 'blocks'], function (array $r): array {
      foreach (array_keys($r) as $k) rule(in_array($k, ['id', 'name', 'marginTop', 'marginBottom', 'backgroundPDF', 'blocks'], true), 'Campos inválidos');
      $top = $r['marginTop'] ?? null; $bottom = $r['marginBottom'] ?? null;
      rule(is_numeric($top) && $top >= 24 && $top <= 240 && is_numeric($bottom) && $bottom >= 40 && $bottom <= 240, 'Márgenes inválidos');
      rule(is_array($r['blocks'] ?? null) && count($r['blocks']) >= 1 && count($r['blocks']) <= 200, 'La plantilla necesita entre 1 y 200 bloques');
      $pdf = $r['backgroundPDF'] ?? null;
      rule($pdf === null || (is_string($pdf) && str_starts_with((string)base64_decode(substr($pdf, 0, 8), true), '%PDF')), 'PDF de fondo inválido');
      // Block contents are checked in the browser by validateSpace; here only their shape and size.
      $blocks = json_encode($r['blocks'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION);
      rule($blocks !== false && strlen($blocks) <= 60_000_000, 'Bloques inválidos');
      return [v_id($r['id']), v_title($r['name']), 0 + $top, 0 + $bottom, $pdf, $blocks];
    }],
  ];
}

/** Applies a change set. Returns the new versions of the rows it wrote. */
function mysql_apply(PDO $pdo, string $space, array $change, array $user): array {
  $tables = ade_tables();
  $label = is_string($change['label'] ?? null) ? mb_substr(trim($change['label']), 0, 300) : '';
  rule($label !== '', 'Falta la descripción del cambio');
  $upserts = is_array($change['upserts'] ?? null) ? $change['upserts'] : [];
  $deletes = is_array($change['deletes'] ?? null) ? $change['deletes'] : [];
  $expected = is_array($change['expected'] ?? null) ? $change['expected'] : [];
  foreach ([...array_keys($upserts), ...array_keys($deletes)] as $c) rule(isset($tables[$c]), 'Colección desconocida');

  $pdo->beginTransaction();
  try {
    $st = $pdo->prepare('SELECT name, time_zone, version FROM spaces WHERE id = ? FOR UPDATE');
    $st->execute([$space]);
    $head = $st->fetch();
    if (!$head) throw new AdeRule('Espacio inexistente');
    $stale = [];
    $log = [];
    $out = [];

    // 1. Lock and compare versions of every row touched.
    $before = [];
    $lists = [];
    foreach ($tables as $c => [$table]) {
      $ids = array_unique([...array_map(fn($r) => v_id($r['id'] ?? null), $upserts[$c] ?? []), ...array_map('v_id', $deletes[$c] ?? [])]);
      if (!$ids) continue;
      $marks = implode(',', array_fill(0, count($ids), '?'));
      $q = $pdo->prepare("SELECT * FROM $table WHERE space_id = ? AND id IN ($marks) FOR UPDATE");
      $q->execute([$space, ...$ids]);
      $now = [];
      foreach ($q->fetchAll() as $row) $now[$row['id']] = $row;
      foreach ($ids as $id) {
        $want = $expected[$c][$id] ?? null;
        $have = isset($now[$id]) ? (int)$now[$id]['version'] : 0;
        if (!is_int($want) || $want !== $have) $stale[] = ['collection' => $c, 'id' => $id];
      }
      $before[$c] = $now;
      if ($c === 'events' && $now) {
        $keys = array_keys($now);
        $q = $pdo->prepare('SELECT event_id, person_id FROM event_participants WHERE space_id = ? AND event_id IN (' . implode(',', array_fill(0, count($keys), '?')) . ') ORDER BY event_id, position');
        $q->execute([$space, ...$keys]);
        foreach ($q->fetchAll() as $p) $lists[$p['event_id']][] = $p['person_id'];
      }
    }
    if (isset($change['settings'])) {
      $s = $change['settings'];
      if (($s['version'] ?? null) !== (int)$head['version']) $stale[] = ['collection' => 'space', 'id' => $space];
    }
    if ($stale) throw new AdeConflict($stale);

    // 2. Settings.
    if (isset($change['settings'])) {
      $s = $change['settings'];
      v_title($s['name'] ?? null);
      rule(is_string($s['timeZone'] ?? null) && in_array($s['timeZone'], DateTimeZone::listIdentifiers(), true), 'Zona horaria inválida');
      $pdo->prepare('UPDATE spaces SET name = ?, time_zone = ?, version = version + 1 WHERE id = ?')->execute([$s['name'], $s['timeZone'], $space]);
      $out['space'] = (int)$head['version'] + 1;
      $log[] = ['space', $space, ['name' => $head['name'], 'timeZone' => $head['time_zone']], ['name' => $s['name'], 'timeZone' => $s['timeZone']]];
    }

    // 3a. Deletes of leaf rows (they may hang from a list entry that is about to go).
    $deleteRows = function (array $only) use ($tables, $deletes, $pdo, $space, $before, &$log): void {
      foreach (array_reverse($tables, true) as $c => [$table]) {
        if (!in_array($c, $only, true)) continue;
        foreach ($deletes[$c] ?? [] as $id) {
          $pdo->prepare("DELETE FROM $table WHERE space_id = ? AND id = ?")->execute([$space, $id]);
          $log[] = [$c, $id, $before[$c][$id] ?? null, null];
        }
      }
    };
    $leaves = ['templates', 'volunteers', 'attendance', 'memberships'];
    $deleteRows($leaves);
    // 3b. People leaving an event's list, before any person is deleted.
    $leave = $pdo->prepare('DELETE FROM event_participants WHERE space_id = ? AND event_id = ? AND person_id = ?');
    $current = $pdo->prepare('SELECT person_id FROM event_participants WHERE space_id = ? AND event_id = ?');
    foreach ($upserts['events'] ?? [] as $row) {
      if (!is_array($row) || !isset($before['events'][$row['id'] ?? ''])) continue;
      rule(is_array($row['participantIds'] ?? null), 'Participante inexistente o de otro espacio');
      $current->execute([$space, $row['id']]);
      foreach (array_diff(array_column($current->fetchAll(), 'person_id'), $row['participantIds']) as $p) $leave->execute([$space, $row['id'], $p]);
    }
    // 3c. The other deletes, children first. Attendance is never removed behind the browser's back:
    // deleting an event that still has attendance fails on the foreign key.
    $deleteRows(array_values(array_diff(array_keys($tables), $leaves)));
    // 3d. Upserts, parents first.
    foreach ($tables as $c => [$table, $columns, $map]) {
      foreach ($upserts[$c] ?? [] as $row) {
        rule(is_array($row), 'Fila inválida');
        $values = $map($row);
        $id = $values[0];
        $exists = isset($before[$c][$id]);
        if ($exists) {
          $set = implode(', ', array_map(fn($col) => "$col = ?", array_slice($columns, 1)));
          $pdo->prepare("UPDATE $table SET $set, version = version + 1 WHERE space_id = ? AND id = ?")
            ->execute([...array_slice($values, 1), $space, $id]);
          $out[$c][$id] = (int)$before[$c][$id]['version'] + 1;
        } else {
          $cols = implode(', ', ['space_id', ...$columns]);
          $marks = implode(', ', array_fill(0, count($columns) + 1, '?'));
          $pdo->prepare("INSERT INTO $table ($cols) VALUES ($marks)")->execute([$space, ...$values]);
          $out[$c][$id] = 1;
        }
        if ($c === 'events') ade_set_participants($pdo, $space, $id, $row['participantIds']);
        $log[] = [$c, $id, $before[$c][$id] ?? null, $row];
      }
    }

    // 4. Rules between rows, checked on what is now in the tables.
    ade_check_space($pdo, $space);

    // 5. Change log.
    // Before and after both in the shape `Space` uses, so the browser can undo a change. Every row of
    // one change shares `at`, which is how the history groups them. Templates keep only a summary
    // (their background PDF can weigh megabytes), so a change to a template cannot be undone.
    $ins = $pdo->prepare('INSERT INTO changes (space_id, at, user_id, author, label, entity, entity_id, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    $json = fn($v) => $v === null ? null : json_encode($v, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION);
    $at = ade_now();
    foreach ($log as [$entity, $id, $old, $new]) {
      if (is_array($old) && $entity !== 'space') $old = ade_client_row($entity, $old, $lists[$id] ?? [], true);
      if ($entity === 'templates' && is_array($new)) $new = ['id' => $new['id'], 'name' => $new['name'], 'blocks' => count($new['blocks'])];
      if ($entity === 'templates' && is_array($old)) $old = ['id' => $old['id'], 'name' => $old['name'], 'blocks' => count($old['blocks'])];
      $ins->execute([$space, $at, $user['id'] ?? null, (string)($user['name'] ?? ''), $label, $entity, $id, $json($old), $json($new)]);
    }
    $pdo->commit();
    return $out;
  } catch (PDOException $e) {
    $pdo->rollBack();
    // Foreign keys and unique keys stand for rules the browser also checks.
    $code = $e->errorInfo[1] ?? 0;
    if ($code === 1452 || $code === 1451) throw new AdeRule('Un registro apunta a algo que no existe o todavía se usa');
    if ($code === 1062) throw new AdeRule('Registro duplicado');
    throw $e;
  } catch (Throwable $e) {
    $pdo->rollBack();
    throw $e;
  }
}

function ade_set_participants(PDO $pdo, string $space, string $event, array $ids): void {
  $current = $pdo->prepare('SELECT person_id FROM event_participants WHERE space_id = ? AND event_id = ?');
  $current->execute([$space, $event]);
  $gone = array_diff(array_column($current->fetchAll(), 'person_id'), $ids);
  $del = $pdo->prepare('DELETE FROM event_participants WHERE space_id = ? AND event_id = ? AND person_id = ?');
  foreach ($gone as $p) $del->execute([$space, $event, $p]);
  $put = $pdo->prepare('INSERT INTO event_participants (space_id, event_id, person_id, position) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE position = VALUES(position)');
  foreach (array_values($ids) as $i => $p) $put->execute([$space, $event, $p, $i]);
}

/** The rules that span several rows. Each query returns the rows that break a rule. */
function ade_check_space(PDO $pdo, string $space): void {
  $checks = [
    'La categoría no pertenece al componente' =>
      'SELECT e.id FROM events e JOIN categories c ON c.space_id = e.space_id AND c.id = e.category_id WHERE e.space_id = ? AND c.component_id <> e.component_id',
    'Se excedió la capacidad del evento' =>
      'SELECT e.id FROM events e JOIN event_participants p ON p.space_id = e.space_id AND p.event_id = e.id WHERE e.space_id = ? GROUP BY e.id, e.capacity HAVING COUNT(*) > e.capacity',
    'Se excedió la capacidad de voluntarios' =>
      "SELECT o.id FROM volunteering o JOIN volunteers v ON v.space_id = o.space_id AND v.volunteering_id = o.id AND v.status IN ('selected', 'completed', 'absent') WHERE o.space_id = ? GROUP BY o.id, o.capacity HAVING COUNT(*) > o.capacity",
    'Las membresías de una persona en el mismo grupo no pueden solaparse' =>
      "SELECT a.id FROM memberships a JOIN memberships b ON b.space_id = a.space_id AND b.person_id = a.person_id AND b.group_id = a.group_id AND b.id > a.id
       AND a.start_date <= COALESCE(b.end_date, '9999-12-31') AND b.start_date <= COALESCE(a.end_date, '9999-12-31') WHERE a.space_id = ?",
    'Solo cuenta para el % un voluntariado completado' =>
      "SELECT id FROM volunteers WHERE space_id = ? AND credit_category_id IS NOT NULL AND status <> 'completed'",
  ];
  foreach ($checks as $message => $sql) {
    $st = $pdo->prepare($sql . ' LIMIT 1');
    $st->execute([$space]);
    if ($st->fetch()) throw new AdeRule($message);
  }
}

/** Creates an empty space. The browser then sends its contents as a normal change set. */
function mysql_create_space(PDO $pdo, array $body, array $user): array {
  $id = v_id($body['id'] ?? null);
  $name = v_title($body['name'] ?? null);
  $tz = $body['timeZone'] ?? null;
  rule(is_string($tz) && in_array($tz, DateTimeZone::listIdentifiers(), true), 'Zona horaria inválida');
  $pdo->beginTransaction();
  try {
    $pdo->prepare('INSERT INTO spaces (id, name, time_zone) VALUES (?, ?, ?)')->execute([$id, $name, $tz]);
    $pdo->prepare('INSERT INTO changes (space_id, at, user_id, author, label, entity, entity_id, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)')
      ->execute([$id, ade_now(), $user['id'] ?? null, (string)($user['name'] ?? ''), 'Crear espacio', 'space', $id,
        json_encode(['name' => $name, 'timeZone' => $tz], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)]);
    $pdo->commit();
  } catch (PDOException $e) {
    $pdo->rollBack();
    if (($e->errorInfo[1] ?? 0) === 1062) throw new AdeRule('Ya existe un espacio con ese identificador');
    throw $e;
  }
  return ['space' => 1];
}

/** Fase 6: writes whole spaces (the visible version of each, as the browser decoded workspace.json)
 * into an empty database, with the same field rules as any change, then reads each one back and
 * requires it to be identical. Throws (and rolls back) on any difference. */
function mysql_import(PDO $pdo, array $spaces, array $user, string $sourceHash): array {
  rule(array_is_list($spaces) && count($spaces) > 0, 'No hay espacios que importar');
  $tables = ade_tables();
  $pdo->beginTransaction();
  try {
    rule((int)$pdo->query('SELECT COUNT(*) FROM spaces')->fetchColumn() === 0, 'La base no está vacía');
    $at = ade_now();
    $log = $pdo->prepare('INSERT INTO changes (space_id, at, user_id, author, label, entity, entity_id, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)');
    $totals = [];
    foreach ($spaces as $s) {
      rule(is_array($s), 'Espacio inválido');
      $id = v_id($s['id'] ?? null);
      v_title($s['name'] ?? null);
      rule(is_string($s['timeZone'] ?? null) && in_array($s['timeZone'], DateTimeZone::listIdentifiers(), true), 'Zona horaria inválida');
      $pdo->prepare('INSERT INTO spaces (id, name, time_zone) VALUES (?, ?, ?)')->execute([$id, $s['name'], $s['timeZone']]);
      foreach ($tables as $c => [$table, $columns, $map]) {
        rule(is_array($s[$c] ?? null) && array_is_list($s[$c]), 'Espacio inválido');
        $cols = implode(', ', ['space_id', ...$columns]);
        $ins = $pdo->prepare("INSERT INTO $table ($cols) VALUES (" . implode(', ', array_fill(0, count($columns) + 1, '?')) . ')');
        foreach ($s[$c] as $row) {
          rule(is_array($row), 'Fila inválida');
          $ins->execute([$id, ...$map($row)]);
          if ($c === 'events') ade_set_participants($pdo, $id, $row['id'], $row['participantIds']);
        }
      }
      ade_check_space($pdo, $id);
      $back = mysql_space($pdo, $id, 'admin')['space'];
      rule(ade_same_space($back, $s), "El espacio leído de MySQL no coincide con el JSON: {$s['name']}");
      $log->execute([$id, $at, $user['id'] ?? null, (string)($user['name'] ?? ''), 'Importado desde JSON', 'space', $id,
        json_encode(['name' => $s['name'], 'timeZone' => $s['timeZone']], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)]);
      $totals[$id] = array_map('count', array_intersect_key($s, $tables));
    }
    $meta = $pdo->prepare('REPLACE INTO ade_meta (k, v) VALUES (?, ?)');
    foreach (['format' => 'mysql-1', 'imported_at' => $at, 'source_sha256' => $sourceHash] as $k => $v) $meta->execute([$k, $v]);
    $pdo->commit();
    return $totals;
  } catch (PDOException $e) {
    $pdo->rollBack();
    throw new AdeRule('MySQL rechazó la importación: ' . $e->getMessage());
  } catch (Throwable $e) {
    $pdo->rollBack();
    throw $e;
  }
}

/** Same content, whatever the order of rows and keys. */
function ade_same_space(array $a, array $b): bool {
  $norm = function ($v) use (&$norm) {
    if (is_float($v) && $v == floor($v)) return (int)$v;
    if (!is_array($v)) return $v;
    if (array_is_list($v)) {
      $v = array_map($norm, $v);
      if ($v && is_array($v[0]) && isset($v[0]['id'])) usort($v, fn($x, $y) => strcmp((string)$x['id'], (string)$y['id']));
      return $v;
    }
    ksort($v);
    return array_map($norm, $v);
  };
  return json_encode($norm($a)) === json_encode($norm($b));
}
