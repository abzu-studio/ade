// Write test against an already imported database. Makes real changes with the web's rules (apply),
// sends them as a ChangeSet to php/write_mysql.php and checks the database ends up like the expected
// space. Also tests a conflict (409) and rules the server must stop even when the browser does not
// check them (422). Run by scripts/mysql-roundtrip.sh.
//   npx tsx scripts/mysql-write-test.ts <ade-data dir with mysql.php>
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { type Space, newID } from '../src/core/domain';
import { type Edit, apply } from '../src/core/rules';
import { type ChangeSet, type Versions, diffSpace } from '../src/core/sync';

const dir = process.argv[2];
const php = (script: string, ...args: string[]) => JSON.parse(execFileSync('php', [`tests/php/${script}`, dir, ...args], { encoding: 'utf8' }));
type Read = { space: Space; versions: Versions };
const read = (): Read => Object.values(php('dump_space.php', 'editor') as Record<string, Read>)[0];
const tmp = mkdtempSync(join(tmpdir(), 'ade-write-'));
let n = 0;
const send = (space: string, change: ChangeSet) => {
  const f = join(tmp, `c${n++}.json`);
  writeFileSync(f, JSON.stringify(change));
  return php('apply_change.php', space, f) as { status: number; versions?: unknown; error?: string; stale?: unknown };
};
const sortIds = (s: Space) => JSON.parse(JSON.stringify(s, (_k, v) => (Array.isArray(v) && v.every((x) => x && typeof x === 'object' && 'id' in x) ? [...v].sort((a, b) => (a.id < b.id ? -1 : 1)) : v)));
let failures = 0;
const check = (name: string, ok: boolean, detail = '') => { console.log(`${ok ? 'OK ' : 'MAL'} ${name}${ok ? '' : ' ' + detail}`); if (!ok) failures++; };

function edit(name: string, make: (s: Space) => Edit): ChangeSet {
  const { space, versions } = read();
  const after = apply(make(space), space);
  const change = diffSpace(space, after, versions, name);
  const r = send(space.id, change);
  const now = read().space;
  check(name, r.status === 200 && isDeepStrictEqual(sortIds(now), sortIds({ ...after, templates: after.templates.map((t) => ({ ...t, backgroundPDF: t.backgroundPDF ?? null })) })), JSON.stringify(r).slice(0, 200));
  return change;
}

const start = read().space;
const newPerson = { id: newID(), name: "Zoë O'Neill 🎉", email: 'zoe@ejemplo.org', active: true, notes: 'nota' };
edit('añadir persona', () => ({ kind: 'person', value: newPerson }));
const renamed = edit('renombrar persona', (s) => ({ kind: 'person', value: { ...s.people.find((p) => p.id === newPerson.id)!, name: 'Zoë Renombrada' } }));
const ev = start.events.find((e) => (e.status === 'scheduled' || e.status === 'completed') && e.participantIds.length < e.capacity)!;
edit('apuntar a un evento', (s) => ({ kind: 'event', value: { ...s.events.find((e) => e.id === ev.id)!, participantIds: [...s.events.find((e) => e.id === ev.id)!.participantIds, newPerson.id] } }));
const mark = { id: newID(), eventId: ev.id, personId: newPerson.id, status: 'present' as const, notes: '' };
edit('marcar asistencia', () => ({ kind: 'attendance', value: mark }));
edit('cambiar asistencia', () => ({ kind: 'attendance', value: { ...mark, status: 'excused' } }));
edit('cambiar nombre del espacio', (s) => ({ kind: 'settings', name: s.name + ' (MySQL)', timeZone: s.timeZone }));
const draft = { ...ev, id: newID(), name: 'Borrador de prueba', status: 'draft' as const, participantIds: [newPerson.id] };
edit('crear borrador', () => ({ kind: 'event', value: draft }));
edit('borrar borrador', () => ({ kind: 'delete', collection: 'events', id: draft.id }));
const vol = start.volunteering.find((o) => o.status === 'open');
if (vol) edit('borrar voluntariado abierto (y sus voluntarios)', () => ({ kind: 'delete', collection: 'volunteering', id: vol.id }));

// Conflict: repeat a change with the earlier versions.
check('conflict with an old version → 409', send(start.id, renamed).status === 409);

// Rules the server stops even when the browser skips them.
{
  const { space, versions } = read();
  const e = space.events.find((x) => x.id === ev.id)!;
  const over = { ...space, events: space.events.map((x) => (x.id === e.id ? { ...x, capacity: 0 } : x)) };
  const r = send(space.id, diffSpace(space, over, versions, 'capacidad 0'));
  check('capacity exceeded → 422', r.status === 422 && /capacidad/.test(r.error ?? ''), JSON.stringify(r));
  const ghost = { ...space, attendance: [...space.attendance, { id: newID(), eventId: e.id, personId: 'no-existe', status: 'present' as const, notes: '' }] };
  const g = send(space.id, diffSpace(space, ghost, versions, 'asistencia fantasma'));
  check('attendance for someone not on the list → 422', g.status === 422, JSON.stringify(g));
  const credit = space.volunteers.find((v) => v.status !== 'completed');
  if (credit) {
    const bad = { ...space, volunteers: space.volunteers.map((v) => (v.id === credit.id ? { ...v, creditCategoryId: space.categories[0].id } : v)) };
    const c = send(space.id, diffSpace(space, bad, versions, 'crédito sin completar'));
    check('credit without completing → 422', c.status === 422, JSON.stringify(c));
  }
  check('nothing changed after the refusals', isDeepStrictEqual(sortIds(read().space), sortIds(space)));
}
const log = execFileSync('mysql', ['-N', '-B', '-e', 'SELECT COUNT(*) FROM changes', process.env.ADE_TEST_DB ?? ''], { encoding: 'utf8' }).trim();
check('change log written', Number(log) > 0, log);
if (failures) process.exit(1);
