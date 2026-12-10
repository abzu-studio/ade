// What the browser sends when saving. The rules keep running here (apply + validateSpace); instead of
// sending a snapshot of the whole space, it sends only what changed, row by row, with the version it
// read for each one. The server (php/write_mysql.php) applies the change in one transaction, refuses
// with 409 if someone touched those rows first and re-checks the rules that protect the data.
import { RuleError, type Space } from './domain';
import { canonical } from './rules';

const require = (ok: boolean, message: string) => { if (!ok) throw new RuleError(message); };

export const COLLECTIONS = [
  'people', 'groups', 'memberships', 'periods', 'components', 'categories',
  'events', 'attendance', 'volunteering', 'volunteers', 'templates',
] as const;
export type CollectionName = (typeof COLLECTIONS)[number];

/** Row versions as the read API returns them: `space` for the settings, then one map per collection. */
export type Versions = { space?: number } & Partial<Record<CollectionName, Record<string, number>>>;

export interface ChangeSet {
  label: string;
  /** Name and time zone, when they changed. */
  settings?: { name: string; timeZone: string; version: number };
  upserts: Partial<Record<CollectionName, Record<string, unknown>[]>>;
  deletes: Partial<Record<CollectionName, string[]>>;
  /** The version read for every row touched; 0 for a row that must not exist yet. */
  expected: Partial<Record<CollectionName, Record<string, number>>>;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function diffSpace(before: Space, after: Space, versions: Versions, label: string): ChangeSet {
  const out: ChangeSet = { label, upserts: {}, deletes: {}, expected: {} };
  if (before.name !== after.name || before.timeZone !== after.timeZone) {
    out.settings = { name: after.name, timeZone: after.timeZone, version: versions.space ?? 0 };
  }
  for (const c of COLLECTIONS) {
    const old = new Map((before[c] as { id: string }[]).map((x) => [x.id, x]));
    const now = new Map((after[c] as { id: string }[]).map((x) => [x.id, x]));
    const seen = versions[c] ?? {};
    for (const [id, row] of now) {
      if (old.has(id) && same(old.get(id), row)) continue;
      (out.upserts[c] ??= []).push(row as unknown as Record<string, unknown>);
      (out.expected[c] ??= {})[id] = old.has(id) ? seen[id] ?? 0 : 0;
    }
    for (const id of old.keys()) {
      if (now.has(id)) continue;
      (out.deletes[c] ??= []).push(id);
      (out.expected[c] ??= {})[id] = seen[id] ?? 0;
    }
  }
  return out;
}

export const isEmpty = (c: ChangeSet) =>
  !c.settings && Object.keys(c.upserts).length === 0 && Object.keys(c.deletes).length === 0;

/** One saved change as the log returns it (GET /api/v2/spaces/<id>/changes): every row it touched,
 * before and after, in the shape `Space` uses. `entity` is a collection name or `space` (settings). */
export interface LoggedChange {
  at: string;
  author: string;
  label: string;
  rows: { entity: CollectionName | 'space'; id: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null }[];
}

/** Whether `undo` can take this change back on `current`: every row must still be as the change left it. */
export function undoable(current: Space, change: LoggedChange): boolean {
  try { undo(current, change); return true; } catch { return false; }
}

/** `current` with one logged change taken back. Fails when a row changed again afterwards (the
 * newer change would be lost) or the change touched a template (the log keeps only a summary). */
export function undo(current: Space, change: LoggedChange): Space {
  const out = structuredClone(current) as Space;
  for (const r of change.rows) {
    if (r.entity === 'space') {
      require(r.after !== null && out.name === r.after.name && out.timeZone === r.after.timeZone, 'Cambió después; no se puede deshacer');
      if (r.before) { out.name = String(r.before.name); out.timeZone = String(r.before.timeZone); }
      continue;
    }
    require(r.entity !== 'templates', 'Los cambios de plantillas no se pueden deshacer');
    require((COLLECTIONS as readonly string[]).includes(r.entity), 'Colección desconocida');
    const list = out[r.entity] as unknown as { id: string }[];
    const i = list.findIndex((x) => x.id === r.id);
    require(r.after === null ? i < 0 : i >= 0 && canonical(list[i]) === canonical(r.after), 'Cambió después; no se puede deshacer');
    if (r.before === null) list.splice(i, 1);
    else if (i >= 0) list[i] = r.before as unknown as { id: string };
    else list.push(r.before as unknown as { id: string });
  }
  return out;
}
