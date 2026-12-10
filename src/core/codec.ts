// JSON reader and writer: required fields must be present, unknown fields are rejected, and nullable
// fields are written as null. Reads v1 (volunteers hung from events) and v2 (volunteering on its own);
// v1 spaces are converted on read, revision by revision, so a file that mixes both still loads.
import type { Database, Space } from './domain';
import { RuleError, SCHEMA_VERSION, require } from './domain';
import { validateDatabase } from './rules';

type Kind = 'string' | 'number' | 'boolean' | 'string?' | 'number?' | 'strings' | Shape | [Shape];
interface Shape { [key: string]: Kind }

const person: Shape = { id: 'string', name: 'string', email: 'string', active: 'boolean', notes: 'string' };
const named: Shape = { id: 'string', name: 'string' };
const membership: Shape = { id: 'string', personId: 'string', groupId: 'string', start: 'string', end: 'string?' };
const period: Shape = { id: 'string', name: 'string', start: 'string', end: 'string' };
const category: Shape = { id: 'string', name: 'string', componentId: 'string' };
const activity: Shape = {
  id: 'string', name: 'string', date: 'string', time: 'string', componentId: 'string', categoryId: 'string?',
  status: 'string', capacity: 'number', countsForAttendance: 'boolean', participantIds: 'strings', notes: 'string',
};
const activityV1: Shape = { ...activity, volunteerCapacity: 'number' };
const mark: Shape = { id: 'string', eventId: 'string', personId: 'string', status: 'string', notes: 'string' };
const volunteering: Shape = {
  id: 'string', name: 'string', date: 'string', time: 'string', categoryId: 'string?', capacity: 'number', status: 'string', notes: 'string',
};
const volunteer: Shape = { id: 'string', volunteeringId: 'string', personId: 'string', status: 'string', notes: 'string', creditCategoryId: 'string?' };
const block: Shape = { id: 'string', type: 'string', text: 'string?', size: 'number?', left: 'string?', right: 'string?', data: 'string?', width: 'number?' };
const template: Shape = { id: 'string', name: 'string', marginTop: 'number?', marginBottom: 'number?', backgroundPDF: 'string?', blocks: [block] };
const shared: Shape = {
  id: 'string', name: 'string', timeZone: 'string', people: [person], groups: [named], memberships: [membership],
  periods: [period], components: [named], categories: [category], attendance: [mark], templates: [template],
};
const space: Shape = { ...shared, events: [activity], volunteering: [volunteering], volunteers: [volunteer] };
const spaceV1: Shape = { ...shared, events: [activityV1], volunteers: [mark] };
const revisionMeta: Shape = { id: 'string', parents: 'strings', timestamp: 'string', author: 'string', label: 'string' };

const optionalKeys = new Set(['creditCategoryId', 'categoryId', 'end', 'backgroundPDF', 'marginTop', 'marginBottom', 'text', 'size', 'left', 'right', 'data', 'width']);

function check(value: unknown, kind: Kind, key: string): unknown {
  const fail = () => { throw new RuleError('El archivo no es una copia válida de Adê'); };
  if (Array.isArray(kind)) {
    if (!Array.isArray(value)) fail();
    return (value as unknown[]).map((v) => check(v, kind[0], key));
  }
  if (typeof kind === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail();
    const obj = value as Record<string, unknown>;
    require(Object.keys(obj).every((k) => k in kind), 'El archivo contiene campos desconocidos; se conserva sin modificar.');
    const out: Record<string, unknown> = {};
    for (const [k, sub] of Object.entries(kind)) {
      if (!(k in obj) || obj[k] === null) {
        if (typeof sub === 'string' && sub.endsWith('?')) {
          if (kind === block) continue; // block fields are absent rather than null
          out[k] = k === 'marginTop' || k === 'marginBottom' ? 48 : null;
          continue;
        }
        if (!optionalKeys.has(k)) fail();
      }
      out[k] = check(obj[k], sub, k);
    }
    return out;
  }
  const base = kind.replace('?', '');
  if (base === 'strings') {
    if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) fail();
    return value;
  }
  if (typeof value !== base) fail();
  return value;
}

export function decode(text: string): Database {
  require(text.length <= 100_000_000, 'El archivo supera 100 MB.');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new RuleError('El archivo no es una copia válida de Adê');
  }
  const db = read(raw);
  validateDatabase(db);
  return db;
}

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

function read(raw: unknown): Database {
  const fail = () => { throw new RuleError('El archivo no es una copia válida de Adê'); };
  if (!isObject(raw) || !Array.isArray(raw.spaces)) fail();
  const root = raw as Record<string, unknown>;
  require(Object.keys(root).every((k) => k === 'schemaVersion' || k === 'spaces'), 'El archivo contiene campos desconocidos; se conserva sin modificar.');
  require(root.schemaVersion === 1 || root.schemaVersion === SCHEMA_VERSION, 'Versión de datos no compatible');
  const spaces = (root.spaces as unknown[]).map((b) => {
    if (!isObject(b)) fail();
    const branch = b as Record<string, unknown>;
    require(Object.keys(branch).every((k) => ['id', 'revisions', 'heads'].includes(k)), 'El archivo contiene campos desconocidos; se conserva sin modificar.');
    if (typeof branch.id !== 'string' || !Array.isArray(branch.revisions)) fail();
    const heads = check(branch.heads, 'strings', 'heads') as string[];
    const revisions = (branch.revisions as unknown[]).map((r) => {
      if (!isObject(r)) fail();
      const { data, ...meta } = r as Record<string, unknown>;
      const m = check(meta, revisionMeta, '') as Record<string, unknown>;
      // A space without `volunteering` is v1 and is converted; anything else must already be v2.
      const s = isObject(data) && !('volunteering' in data) ? upgrade(check(data, spaceV1, '') as V1Space) : check(data, space, '') as Space;
      return { ...m, data: s };
    });
    return { id: branch.id, revisions, heads };
  });
  return { schemaVersion: SCHEMA_VERSION, spaces } as Database;
}

type V1Event = Space['events'][number] & { volunteerCapacity: number };
type V1Mark = { id: string; eventId: string; personId: string; status: Space['volunteers'][number]['status']; notes: string };
type V1Space = Omit<Space, 'events' | 'volunteers' | 'volunteering'> & { events: V1Event[]; volunteers: V1Mark[] };

/** v1 → v2: every event that had volunteers becomes a volunteering with the same name, date, time,
 * category and seats (id `vol-<event id>`, so the same file always converts the same way). Attendance
 * already recorded stays as it was; credits start empty. Field order matches a fresh v2 space. */
export function upgrade(old: V1Space): Space {
  const used = new Set(old.volunteers.map((v) => v.eventId));
  const volunteeringOf = (eventId: string) => ('vol-' + eventId).slice(0, 120);
  const { events, volunteers, ...rest } = old;
  return {
    ...rest,
    events: events.map(({ volunteerCapacity: _v, ...e }) => e),
    volunteering: events.filter((e) => used.has(e.id)).map((e) => ({
      id: volunteeringOf(e.id), name: e.name, date: e.date, time: e.time, categoryId: e.categoryId,
      capacity: e.volunteerCapacity,
      status: e.status === 'cancelled' ? 'cancelled' : e.status === 'completed' ? 'closed' : 'open',
      notes: '',
    })),
    volunteers: volunteers.map((v) => ({
      id: v.id, volunteeringId: volunteeringOf(v.eventId), personId: v.personId, status: v.status, notes: v.notes, creditCategoryId: null,
    })),
  } as Space;
}

/** Pretty JSON with sorted keys. */
export function encode(db: Database): string {
  return JSON.stringify(db, (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]]))
      : v, 2);
}
