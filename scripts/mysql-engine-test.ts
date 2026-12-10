// The web (src/web/engine.ts) against the real v2 API (php -S + a test MySQL).
// Creates an account, loads, creates a space, edits, reloads and checks that what was saved is what
// the web sees; also that a change with an old version gets Stale. Run by scripts/mysql-engine-test.sh.
//   npx tsx scripts/mysql-engine-test.ts <http://127.0.0.1:puerto>
import { isDeepStrictEqual } from 'node:util';
import { newID } from '../src/core/domain';
import * as engine from '../src/web/engine';

const base = process.argv[2];
const real = globalThis.fetch;
let cookie = '';
globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
  const res = await real(new URL(String(url), base + '/'), { ...init, headers: { ...(init.headers as Record<string, string>), cookie } });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return res;
}) as typeof fetch;

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => { console.log(`${ok ? 'OK ' : 'MAL'} ${name}${ok ? '' : ' ' + detail}`); if (!ok) failures++; };
const post = (path: string, body: object) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Ade': '1' }, body: JSON.stringify(body) });

const setup = await post('api/auth/setup', { name: 'Prueba', email: 'prueba@ejemplo.org', password: 'una-clave-larga' });
check('account created', setup.ok, String(setup.status));

let s = await engine.load();
check('MySQL mode', engine.storage() === 'mysql' && s.spaces.length === 0, engine.storage());

s = await engine.run('/api/spaces', { name: 'Coro', timeZone: 'America/Puerto_Rico' }, 'Prueba');
const id = s.spaces[0].id;
const person = { id: newID(), name: 'Ana', email: 'ana@ejemplo.org', active: true, notes: '' };
const component = { id: newID(), name: 'Ensayos' };
for (const [label, edit] of [
  ['persona', { kind: 'person', value: person }],
  ['componente', { kind: 'component', value: component }],
  ['renombrar', { kind: 'person', value: { ...person, name: 'Ana María' } }],
  ['ajustes', { kind: 'settings', name: 'Coro Abzu', timeZone: 'America/Puerto_Rico' }],
] as const) s = await engine.run(`/api/spaces/${id}/edit`, { edit, label }, 'Prueba');

const mine = s.spaces[0].space;
const again = await engine.load();
check('what was saved is what the web sees', isDeepStrictEqual(again.spaces[0].space, mine), JSON.stringify(again.spaces[0].space).slice(0, 300));
check('a single space', again.spaces.length === 1);

// Change log and undo.
{
  const log = await engine.changes(id);
  check('log: one change per save, newest first', log.map((c) => c.label).join('|') === 'ajustes|renombrar|componente|persona|Crear espacio', log.map((c) => c.label).join('|'));
  const rename = log.find((c) => c.label === 'renombrar')!;
  check('log: before and after in the web\'s shape', isDeepStrictEqual(rename.rows[0].before, person) && (rename.rows[0].after as { name: string }).name === 'Ana María', JSON.stringify(rename.rows[0]));
  const add = log.find((c) => c.label === 'persona')!;
  let blocked = false;
  try { await engine.undoChange(id, add, 'Deshacer: persona', 'Prueba'); } catch { blocked = true; }
  check('what changed later is not undone', blocked);
  const back = await engine.undoChange(id, rename, 'Deshacer: renombrar', 'Prueba');
  check('undo restores the name', back.spaces[0].space?.people[0].name === 'Ana');
  const stored = await engine.load();
  check('undo is saved', stored.spaces[0].space?.people[0].name === 'Ana' && (await engine.changes(id))[0].label === 'Deshacer: renombrar');
  const settings = (await engine.changes(id)).find((c) => c.label === 'ajustes')!;
  const s2 = await engine.undoChange(id, settings, 'Deshacer: ajustes', 'Prueba');
  check('undo settings', s2.spaces[0].space?.name === 'Coro');
}

// Another tab changes Ana; this one, with the old version, gets Stale.
const other = await (await fetch(`api/v2/spaces/${id}`)).json() as { versions: { people: Record<string, number> } };
const bump = await post(`api/v2/spaces/${id}/changes`, { label: 'otra pestaña', upserts: { people: [{ ...person, name: 'Ana B.' }] }, deletes: {}, expected: { people: { [person.id]: other.versions.people[person.id] } } });
check('another tab saves', bump.ok, String(bump.status));
let stale = false;
try { await engine.run(`/api/spaces/${id}/edit`, { edit: { kind: 'person', value: { ...person, name: 'Ana C.' } }, label: 'vieja' }, 'Prueba'); } catch (e) { stale = e instanceof engine.Stale; }
check('old version → Stale', stale);
const fresh = await engine.load();
check('after reloading, the other tab\'s change shows', fresh.spaces[0].space?.people[0].name === 'Ana B.');

const dup = await post('api/v2/spaces', { id, name: 'x', timeZone: 'America/Puerto_Rico' });
check('repeated space → 422', dup.status === 422, String(dup.status));
if (failures) process.exit(1);
