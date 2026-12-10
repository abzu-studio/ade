// The move from JSON to MySQL, end to end, with the real web (engine.ts) against php -S.
// Starts from a COPY of workspace.json in a temporary folder with mysql.pending.php and an empty database.
//   npx tsx scripts/mysql-cutover-test.ts <http://127.0.0.1:puerto> <carpeta ade-data temporal>
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { decode } from '../src/core/codec';
import { visible } from '../src/core/domain';
import * as engine from '../src/web/engine';

const [base, dir] = process.argv.slice(2);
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
const sorted = (v: unknown) => JSON.parse(JSON.stringify(v, (_k, x) => (Array.isArray(x) && x.every((y) => y && typeof y === 'object' && 'id' in y) ? [...x].sort((a, b) => (a.id < b.id ? -1 : 1)) : x)));

check('account created', (await post('api/auth/setup', { name: 'Admin', email: 'admin@example.org', password: 'una-clave-larga' })).ok);
let s = await engine.load();
check('starts on JSON', engine.storage() === 'json' && s.spaces.length > 0, engine.storage());
check('MySQL ready', await engine.cutoverReady());

// Someone saves to the JSON after this tab read it: the move is refused.
const file = `${dir}/workspace.json`;
const original = readFileSync(file, 'utf8');
writeFileSync(file, original + '\n');
let stale = false;
try { await engine.cutover(); } catch (e) { stale = e instanceof engine.Stale; }
check('JSON changed after reading it → no move', stale && existsSync(`${dir}/mysql.pending.php`) && !existsSync(`${dir}/mysql.php`));

s = await engine.load();
const json = decode(readFileSync(file, 'utf8'));
s = await engine.cutover();
check('now on MySQL', engine.storage() === 'mysql' && existsSync(`${dir}/mysql.php`) && !existsSync(`${dir}/mysql.pending.php`));
for (const b of json.spaces) {
  const mine = s.spaces.find((x) => x.id === b.id)?.space;
  check(`identical space: ${visible(b)!.data.name}`, isDeepStrictEqual(sorted(mine), sorted(visible(b)!.data)));
}
check('the JSON stays the same', readFileSync(file, 'utf8') === original + '\n');
check('the move is no longer offered', !(await engine.cutoverReady()));
const store = await (await fetch('api/store')).json() as { token: string };
check('write to the JSON → stale', (await post('api/store/put', { token: store.token, db: json })).status === 409);
check('second move → 409', (await post('api/v2/cutover', { token: store.token, spaces: [] })).status === 409);
const log = await engine.changes(json.spaces[0].id);
check('log starts with the import', log.length === 1 && log[0].label === 'Importado desde JSON');
// And editing on MySQL keeps working.
const id = json.spaces[0].id;
const p = s.spaces[0].space!.people[0];
s = await engine.run(`/api/spaces/${id}/edit`, { edit: { kind: 'person', value: { ...p, name: p.name + ' ✓' } }, label: 'after the move' }, 'Admin');
check('edit after the move', (await engine.load()).spaces.find((x) => x.id === id)!.space!.people.find((x) => x.id === p.id)!.name === p.name + ' ✓');
if (failures) process.exit(1);
