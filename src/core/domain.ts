// Entities and JSON shapes. Data format v2: volunteering is its own entity, apart from events.

export const newID = (): string => crypto.randomUUID().toLowerCase();

export class RuleError extends Error {}
export function require(condition: unknown, message: string): asserts condition {
  if (!condition) throw new RuleError(message);
}

export interface Person { id: string; name: string; email: string; active: boolean; notes: string }
export interface Named { id: string; name: string }
export interface Membership { id: string; personId: string; groupId: string; start: string; end: string | null }
export interface Period { id: string; name: string; start: string; end: string }
export interface Category { id: string; name: string; componentId: string }

export type EventStatus = 'draft' | 'scheduled' | 'completed' | 'cancelled';
export const nextEventStatus: Record<EventStatus, EventStatus[]> = {
  draft: ['scheduled', 'cancelled'],
  scheduled: ['completed', 'cancelled', 'draft'],
  completed: ['scheduled', 'cancelled'],
  cancelled: ['scheduled'],
};

export type AttendanceStatus = 'present' | 'absent' | 'excused' | 'pending';

export type VolunteerStatus = 'interested' | 'selected' | 'completed' | 'declined' | 'absent';
export const VOLUNTEER_STATUSES: VolunteerStatus[] = ['interested', 'selected', 'completed', 'declined', 'absent'];
export const occupiesSeat = (s: VolunteerStatus) => s === 'selected' || s === 'completed' || s === 'absent';
export const nextVolunteerStatus: Record<VolunteerStatus, VolunteerStatus[]> = {
  interested: ['selected', 'declined'],
  selected: ['completed', 'declined', 'absent'],
  declined: ['interested'],
  completed: [],
  absent: [],
};

export interface Activity {
  id: string;
  name: string;
  date: string;
  time: string;
  componentId: string;
  categoryId: string | null;
  status: EventStatus;
  capacity: number;
  countsForAttendance: boolean;
  participantIds: string[];
  notes: string;
}
export const canRecord = (e: Activity) => e.status === 'scheduled' || e.status === 'completed';
export const SCHEMA_VERSION = 2;

export interface Attendance { id: string; eventId: string; personId: string; status: AttendanceStatus; notes: string }
export type VolunteeringStatus = 'open' | 'closed' | 'cancelled';
export const VOLUNTEERING_STATUSES: VolunteeringStatus[] = ['open', 'closed', 'cancelled'];
export const nextVolunteeringStatus: Record<VolunteeringStatus, VolunteeringStatus[]> = {
  open: ['closed', 'cancelled'],
  closed: ['open'],
  cancelled: ['open'],
};

/** A volunteering opportunity: its own date, seats and people, separate from events.
 * `categoryId` is the category its draw counts by; it does not make anyone's attendance count. */
export interface Volunteering {
  id: string;
  name: string;
  date: string;
  time: string;
  categoryId: string | null;
  capacity: number;
  status: VolunteeringStatus;
  notes: string;
}

/** `creditCategoryId` is chosen by hand on completed volunteering: it then counts as one
 * "present" in that category, its component and overall. Null counts for nothing. */
export interface Volunteer {
  id: string;
  volunteeringId: string;
  personId: string;
  status: VolunteerStatus;
  notes: string;
  creditCategoryId: string | null;
}

export type BlockKind = 'text' | 'columns' | 'image' | 'participants' | 'pageBreak';
export type TemplateBlock =
  | { id: string; type: 'text'; text: string; size: number }
  | { id: string; type: 'columns'; left: string; right: string }
  | { id: string; type: 'image'; data: string; width: number }
  | { id: string; type: 'participants' }
  | { id: string; type: 'pageBreak' };

export function makeBlock(kind: BlockKind): TemplateBlock {
  const id = newID();
  switch (kind) {
    case 'text': return { id, type: 'text', text: '{{event.name}}', size: 18 };
    case 'columns': return { id, type: 'columns', left: '{{space.name}}', right: '{{event.date}}' };
    case 'image': return { id, type: 'image', data: '', width: 240 };
    default: return { id, type: kind };
  }
}

export interface DocumentTemplate {
  id: string;
  name: string;
  marginTop: number;
  marginBottom: number;
  backgroundPDF: string | null;
  blocks: TemplateBlock[];
}

export interface Space {
  id: string;
  name: string;
  timeZone: string;
  people: Person[];
  groups: Named[];
  memberships: Membership[];
  periods: Period[];
  components: Named[];
  categories: Category[];
  events: Activity[];
  attendance: Attendance[];
  volunteering: Volunteering[];
  volunteers: Volunteer[];
  templates: DocumentTemplate[];
}

export interface Revision { id: string; parents: string[]; timestamp: string; author: string; label: string; data: Space }
export interface Branch { id: string; revisions: Revision[]; heads: string[] }
export interface Database { schemaVersion: number; spaces: Branch[] }

/** The zone of the device or server running this, so a new space starts in its own time zone. */
export const localZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export const emptySpace = (name: string, timeZone = localZone()): Space => ({
  id: newID(), name, timeZone,
  people: [], groups: [], memberships: [], periods: [], components: [], categories: [],
  events: [], attendance: [], volunteering: [], volunteers: [], templates: [],
});

export const visible = (b: Branch) => b.revisions.find((r) => r.id === b.heads[0]);
export const conflicted = (b: Branch) => b.heads.length !== 1;
export function current(b: Branch): Space {
  require(!conflicted(b), 'Resuelve el conflicto en Historial antes de editar.');
  const data = visible(b)?.data;
  require(data, 'Espacio sin revisión');
  return data;
}

// Civil dates are compared as strings, inclusive.
export function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(text + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}
export function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/** Accepts `9:00`, `09:00`, and `9:5`. Stored events stay `HH:mm`. */
export function canonicalClock(raw: string): string | null {
  const m = raw.trim().match(/^(\d{1,2}):(\d{1,2})$/);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}
export const timestamp = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
