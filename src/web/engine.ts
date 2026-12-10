// The rules run here, in the browser. The server either stores the whole JSON file (api/store) or,
// once MySQL is set up on it, keeps one row per thing (api/v2). Both refuse a stale write with 409.
// With MySQL only the rows that changed travel, each with the version that was read.
import { type Database, RuleError, SCHEMA_VERSION, type Space, conflicted, current, localZone, newID, visible } from '../core/domain';
import { append, create, execute, merge, restore, type Edit } from '../core/rules';
import { decode, encode } from '../core/codec';
import { COLLECTIONS, diffSpace, isEmpty, type LoggedChange, type Versions, undo } from '../core/sync';

const STORE = 'api/store';
const V2 = 'api/v2';

let db: Database = { schemaVersion: SCHEMA_VERSION, spaces: [] };
let token = 'empty';
let mode: 'json' | 'mysql' = 'json';
const versions = new Map<string, Versions>();

export const storage = () => mode;

export class Stale extends Error {}
export class Unauthorized extends Error {}

export function summary() {
  return {
    token,
    spaces: db.spaces.map((b) => ({
      id: b.id,
      name: visible(b)?.data.name ?? '',
      conflicted: conflicted(b),
      heads: b.heads,
      revisions: b.revisions.map(({ data: _data, ...meta }) => meta),
      space: visible(b)?.data ?? null,
    })),
  };
}

async function send(op: 'append' | 'put', body: object) {
  const res = await fetch(`${STORE}/${op}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'X-Ade': '1' }, body: JSON.stringify({ token, ...body }) });
  const value = await res.json().catch(() => ({}));
  if (res.status === 409) throw new Stale('stale');
  if (res.status === 401) throw new Unauthorized(value.error ?? 'Inicia sesión');
  if (!res.ok) throw new Error(value.error ?? `HTTP ${res.status}`);
  return value.token as string;
}

async function call(method: 'GET' | 'POST', path: string, body?: object) {
  const res = await fetch(`${V2}/${path}`, {
    method, cache: 'no-store', credentials: 'same-origin',
    headers: method === 'POST' ? { 'content-type': 'application/json', 'X-Ade': '1' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const value = await res.json().catch(() => ({}));
  if (res.status === 409) throw new Stale('stale');
  if (res.status === 401) throw new Unauthorized(value.error ?? 'Inicia sesión');
  if (!res.ok) throw new RuleError(value.error ?? `HTTP ${res.status}`);
  return value;
}

/** MySQL keeps no snapshots: each space arrives as a single revision; edits made in this session add more. */
async function loadMySQL(list: { id: string }[]) {
  const spaces = [];
  versions.clear();
  for (const { id } of list) {
    const { space, versions: v } = await call('GET', `spaces/${encodeURIComponent(id)}`) as { space: Space; versions: Versions };
    versions.set(id, v);
    const rev = newID();
    spaces.push({ id, heads: [rev], revisions: [{ id: rev, parents: [], timestamp: new Date().toISOString(), author: '', label: 'MySQL', data: space }] });
  }
  db = { schemaVersion: SCHEMA_VERSION, spaces };
  token = 'mysql';
}

/** Sends what changed between the stored heads and `next`, space by space. */
async function commitMySQL(next: Database) {
  for (const b of next.spaces) {
    require_(!conflicted(b), 'Resuelve el conflicto en Historial antes de editar.');
    const after = visible(b)!;
    const old = db.spaces.find((x) => x.id === b.id);
    let before: Space | undefined = old ? visible(old)?.data : undefined;
    if (!before) {
      await call('POST', 'spaces', { id: b.id, name: after.data.name, timeZone: after.data.timeZone });
      versions.set(b.id, { space: 1 });
      before = { ...after.data, people: [], groups: [], memberships: [], periods: [], components: [], categories: [], events: [], attendance: [], volunteering: [], volunteers: [], templates: [] };
    }
    const seen = versions.get(b.id) ?? {};
    const change = diffSpace(before, after.data, seen, after.label);
    if (isEmpty(change)) continue;
    const { versions: fresh } = await call('POST', `spaces/${encodeURIComponent(b.id)}/changes`, change) as { versions: Versions };
    const merged: Versions = { ...seen, space: fresh.space ?? seen.space };
    for (const c of COLLECTIONS) {
      const rows = { ...(seen[c] ?? {}), ...(fresh[c] ?? {}) };
      for (const id of change.deletes[c] ?? []) delete rows[id];
      merged[c] = rows;
    }
    versions.set(b.id, merged);
  }
}

function require_(ok: boolean, message: string) { if (!ok) throw new RuleError(message); }

export async function load() {
  const probe = await fetch(`${V2}/spaces`, { cache: 'no-store', credentials: 'same-origin' }).catch(() => null);
  if (probe && probe.status === 401) throw new Unauthorized('Inicia sesión');
  if (probe && probe.ok && (probe.headers.get('content-type') ?? '').includes('json')) {
    mode = 'mysql';
    await loadMySQL(((await probe.json()) as { spaces: { id: string }[] }).spaces);
    return summary();
  }
  mode = 'json';
  const res = await fetch(STORE, { cache: 'no-store', credentials: 'same-origin' });
  if (res.status === 401) throw new Unauthorized('Inicia sesión');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const value = await res.json();
  db = value.db ? decode(JSON.stringify(value.db)) : { schemaVersion: SCHEMA_VERSION, spaces: [] };
  token = value.token;
  return summary();
}

/** Same contract as the old server routes, computed locally and then stored. */
export async function run(path: string, payload: Record<string, unknown>, author: string) {
  const who = author.trim() || 'Local';
  const match = path.match(/^\/api\/spaces\/([\w-]+)\/(edit|restore)$/);
  let next: Database;
  if (path === '/api/spaces') {
    next = create(db, String(payload.name ?? ''), who, String(payload.timeZone || localZone()), String(payload.label || 'Crear espacio'));
    if (mode === 'mysql') await commitMySQL(next);
    else token = await send('put', { db: next });
  } else if (match) {
    const [, id, kind] = match;
    next = kind === 'edit'
      ? execute(db, id, payload.edit as Edit, String(payload.label ?? 'Cambio').slice(0, 240), who)
      : restore(db, id, String(payload.revision), who, payload.label ? String(payload.label).slice(0, 240) : undefined);
    const revision = next.spaces.find((b) => b.id === id)!.revisions.at(-1);
    if (mode === 'mysql') await commitMySQL({ ...next, spaces: next.spaces.filter((b) => b.id === id) });
    else token = await send('append', { spaceId: id, revision });
  } else {
    throw new RuleError('not found');
  }
  db = next;
  return summary();
}

export async function importText(text: string) {
  const next = merge(db, decode(text));
  if (mode === 'mysql') await commitMySQL(next);
  else token = await send('put', { db: next });
  db = next;
  return summary();
}

/** JSON mode, admin: whether the server has MySQL prepared and waiting for the switch. */
export async function cutoverReady(): Promise<boolean> {
  if (mode !== 'json') return false;
  const res = await fetch(`${V2}/cutover`, { cache: 'no-store', credentials: 'same-origin' }).catch(() => null);
  return Boolean(res?.ok && ((await res.json().catch(() => ({}))) as { ready?: boolean }).ready);
}

/** The switch: sends the visible version of every space plus the token of the JSON it came from.
 * The server imports, reads back, compares and only then turns MySQL on. Then this tab reloads into it. */
export async function cutover() {
  require_(mode === 'json', 'MySQL ya está activo o no está preparado');
  const spaces = db.spaces.map((b) => current(b));
  await call('POST', 'cutover', { token, spaces });
  return load();
}

/** MySQL only: the saved changes of a space, newest first; `before` pages back. */
export async function changes(spaceId: string, before?: string): Promise<LoggedChange[]> {
  const q = new URLSearchParams({ limit: '50', ...(before ? { before } : {}) });
  return ((await call('GET', `spaces/${encodeURIComponent(spaceId)}/changes?${q}`)) as { changes: LoggedChange[] }).changes;
}

/** MySQL only: takes one saved change back, as a new change of its own. */
export async function undoChange(spaceId: string, change: LoggedChange, label: string, author: string) {
  require_(mode === 'mysql', 'not found');
  const b = db.spaces.find((x) => x.id === spaceId);
  const now = b ? visible(b) : undefined;
  require_(Boolean(b && now), 'Espacio inexistente');
  const next = append(db, spaceId, undo(now!.data, change), label.slice(0, 240), author.trim() || 'Local');
  await commitMySQL({ ...next, spaces: next.spaces.filter((x) => x.id === spaceId) });
  db = next;
  return summary();
}

export const revision = (spaceId: string, id: string) =>
  db.spaces.find((b) => b.id === spaceId)?.revisions.find((r) => r.id === id) ?? null;

/** MySQL mode: the old workspace.json, kept on the server as a read-only archive of the history before the switch. */
export async function downloadArchive() {
  const res = await fetch(STORE, { cache: 'no-store', credentials: 'same-origin' });
  if (!res.ok) throw new RuleError(`HTTP ${res.status}`);
  const value = await res.json() as { db: unknown };
  const blob = new Blob([JSON.stringify(value.db, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'ade-historial-anterior.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export function download() {
  const blob = new Blob([encode(db)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `ade-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
