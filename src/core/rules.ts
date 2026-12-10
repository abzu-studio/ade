// Domain rules. Error messages are Spanish; the interface translates the known sentences (copy.ts).
import {
  localZone,   type Activity, type Attendance, type AttendanceStatus, type Branch, type Category, type Database,
  type DocumentTemplate, type EventStatus, type Membership, type Named, type Period, type Person,
  type Revision, type Space, type Volunteer, type Volunteering,
  RuleError, SCHEMA_VERSION, VOLUNTEERING_STATUSES, VOLUNTEER_STATUSES, canRecord, canonicalClock, current, emptySpace, isDay, newID,
  nextEventStatus, nextVolunteerStatus, nextVolunteeringStatus, occupiesSeat, require, timestamp,
} from './domain';

export type Collection =
  | 'people' | 'groups' | 'memberships' | 'periods' | 'components' | 'categories' | 'templates' | 'events' | 'volunteering';

export type Edit =
  | { kind: 'settings'; name: string; timeZone: string }
  | { kind: 'person'; value: Person }
  | { kind: 'group'; value: Named }
  | { kind: 'membership'; value: Membership }
  | { kind: 'period'; value: Period }
  | { kind: 'component'; value: Named }
  | { kind: 'category'; value: Category }
  | { kind: 'template'; value: DocumentTemplate }
  | { kind: 'event'; value: Activity }
  | { kind: 'duplicate'; eventId: string; id: string; date: string }
  | { kind: 'eventStatus'; id: string; status: EventStatus }
  | { kind: 'attendance'; value: Attendance }
  | { kind: 'volunteering'; value: Volunteering }
  | { kind: 'volunteer'; value: Volunteer }
  | { kind: 'delete'; collection: Collection; id: string };

export interface ReportFilter {
  periodId?: string;
  groupId?: string;
  componentId?: string;
  categoryId?: string;
  eventId?: string;
  uncategorized?: boolean;
}

export interface Participation { present: number; absent: number; excused: number; pending: number; excluded: number }
export const emptyParticipation = (): Participation => ({ present: 0, absent: 0, excused: 0, pending: 0, excluded: 0 });
export const denominator = (p: Participation) => p.present + p.absent;
export const percentage = (p: Participation) => (denominator(p) === 0 ? null : (p.present / denominator(p)) * 100);
export const formatPercentage = (p: Participation) => {
  const v = percentage(p);
  return v === null ? '—' : `${v.toFixed(1)}%`;
};

export interface ParticipationSlice {
  id: string;
  name: string;
  kind: 'overall' | 'component' | 'category' | 'uncategorized';
  componentId: string;
  result: Participation;
}

const unique = (values: string[], message: string) => require(new Set(values).size === values.length, message);
const identifier = (s: string) => require(s.length <= 120 && /^[a-zA-Z0-9_-]+$/.test(s), 'Identificador inválido');
const title = (s: string) =>
  require(typeof s === 'string' && s.trim() !== '' && [...s].length <= 240, 'El nombre es obligatorio (máximo 240 caracteres).');
const note = (s: string) => require([...s].length <= 20000, 'El texto supera 20 000 caracteres.');
const day = (s: string) => require(isDay(s), `Fecha inválida: ${s}`);

export function validTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone.length > 0;
  } catch {
    return false;
  }
}

function base64(text: string): boolean {
  return /^[A-Za-z0-9+/]*={0,2}$/.test(text) && text.length % 4 === 0;
}
export function isPDFBase64(text: string): boolean {
  return text.length <= 14_000_000 && base64(text) && text.startsWith('JVBERi0'); // "%PDF-"
}

const person = (s: Space, id: string) => s.people.find((p) => p.id === id);
const event = (s: Space, id: string) => s.events.find((e) => e.id === id);
const volunteeringOf = (s: Space, id: string) => s.volunteering.find((v) => v.id === id);
const record = (s: Space, eventId: string, personId: string) =>
  s.attendance.find((a) => a.eventId === eventId && a.personId === personId);

export function isMember(s: Space, personId: string, groupId: string, on: string): boolean {
  return s.memberships.some(
    (m) => m.personId === personId && m.groupId === groupId && m.start <= on && (m.end === null || m.end >= on),
  );
}

export function validateSpace(s: Space): void {
  identifier(s.id);
  title(s.name);
  require(validTimeZone(s.timeZone), 'Zona horaria inválida');
  const ids = [
    ...s.people, ...s.groups, ...s.memberships, ...s.periods, ...s.components, ...s.categories,
    ...s.events, ...s.attendance, ...s.volunteering, ...s.volunteers, ...s.templates,
  ].map((x) => x.id);
  unique(ids, 'Identificadores duplicados en el espacio');
  ids.forEach(identifier);
  for (const p of s.people) {
    title(p.name);
    note(p.notes);
    require(p.email === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email), 'Correo electrónico inválido');
  }
  for (const n of [...s.groups, ...s.components]) title(n.name);
  for (const c of s.categories) {
    title(c.name);
    require(s.components.some((x) => x.id === c.componentId), 'Componente de categoría inexistente');
  }
  for (const p of s.periods) {
    title(p.name);
    day(p.start);
    day(p.end);
    require(p.start <= p.end, 'El período termina antes de comenzar');
  }
  s.memberships.forEach((m, i) => {
    day(m.start);
    if (m.end !== null) {
      day(m.end);
      require(m.start <= m.end, 'Fechas de membresía inválidas');
    }
    require(person(s, m.personId) && s.groups.some((g) => g.id === m.groupId), 'Miembro o grupo inexistente');
    require(
      !s.memberships.slice(i + 1).some(
        (n) => n.personId === m.personId && n.groupId === m.groupId
          && m.start <= (n.end ?? '9999-12-31') && n.start <= (m.end ?? '9999-12-31'),
      ),
      'Las membresías de una persona en el mismo grupo no pueden solaparse',
    );
  });
  for (const e of s.events) {
    title(e.name);
    note(e.notes);
    day(e.date);
    require(/^([01]\d|2[0-3]):[0-5]\d$/.test(e.time), 'Hora inválida');
    require(s.components.some((c) => c.id === e.componentId), 'Todo evento necesita un componente válido');
    require(
      e.categoryId === null || s.categories.some((c) => c.id === e.categoryId && c.componentId === e.componentId),
      'La categoría no pertenece al componente',
    );
    unique(e.participantIds, 'Participante duplicado');
    require(e.participantIds.every((id) => person(s, id)), 'Participante inexistente o de otro espacio');
    const capacityOK = (n: number) => Number.isInteger(n) && n >= 0 && n <= 100000;
    require(capacityOK(e.capacity), 'Capacidad inválida');
    require(e.participantIds.length <= e.capacity, 'Se excedió la capacidad del evento');
  }
  unique(s.attendance.map((a) => a.eventId + '/' + a.personId), 'Asistencia duplicada');
  for (const a of s.attendance) {
    note(a.notes);
    require(
      event(s, a.eventId)?.participantIds.includes(a.personId),
      'Solo se registra asistencia para personas en la lista del evento',
    );
  }
  for (const o of s.volunteering) {
    title(o.name);
    note(o.notes);
    day(o.date);
    require(o.time.length === 5 && canonicalClock(o.time) === o.time, 'Hora inválida');
    require(VOLUNTEERING_STATUSES.includes(o.status), 'Estado de voluntariado inválido');
    require(o.categoryId === null || s.categories.some((c) => c.id === o.categoryId), 'Categoría inexistente');
    require(Number.isInteger(o.capacity) && o.capacity >= 0 && o.capacity <= 100000, 'Capacidad inválida');
    require(
      s.volunteers.filter((v) => v.volunteeringId === o.id && occupiesSeat(v.status)).length <= o.capacity,
      'Se excedió la capacidad de voluntarios',
    );
  }
  unique(s.volunteers.map((v) => v.volunteeringId + '/' + v.personId), 'Voluntariado duplicado');
  for (const v of s.volunteers) {
    note(v.notes);
    require(volunteeringOf(s, v.volunteeringId) && person(s, v.personId), 'Voluntario o voluntariado inexistente');
    require(VOLUNTEER_STATUSES.includes(v.status), 'Estado de voluntario inválido');
    if (v.creditCategoryId !== null) {
      require(s.categories.some((c) => c.id === v.creditCategoryId), 'Categoría inexistente');
      require(v.status === 'completed', 'Solo cuenta para el % un voluntariado completado');
    }
  }
  for (const t of s.templates) {
    title(t.name);
    require(t.marginTop >= 24 && t.marginTop <= 240 && t.marginBottom >= 40 && t.marginBottom <= 240, 'Márgenes inválidos');
    require(t.blocks.length >= 1 && t.blocks.length <= 200, 'La plantilla necesita entre 1 y 200 bloques');
    unique(t.blocks.map((b) => b.id), 'Bloque duplicado');
    if (t.backgroundPDF !== null) require(isPDFBase64(t.backgroundPDF), 'PDF de fondo inválido');
    for (const b of t.blocks) {
      identifier(b.id);
      let allowed: string[];
      switch (b.type) {
        case 'text':
          require(typeof b.text === 'string' && typeof b.size === 'number' && b.size >= 8 && b.size <= 36, 'Bloque de texto inválido');
          note(b.text);
          allowed = ['id', 'type', 'text', 'size'];
          break;
        case 'columns':
          require(typeof b.left === 'string' && typeof b.right === 'string', 'Columnas incompletas');
          note(b.left);
          note(b.right);
          allowed = ['id', 'type', 'left', 'right'];
          break;
        case 'image': {
          require(typeof b.width === 'number' && b.width >= 20 && b.width <= 500, 'Ancho de imagen inválido');
          const comma = typeof b.data === 'string' ? b.data.indexOf(',') : -1;
          if (comma < 0) throw new RuleError('Imagen incompleta');
          require(
            b.data.length <= 14_000_000
              && (b.data.startsWith('data:image/png;base64,') || b.data.startsWith('data:image/jpeg;base64,'))
              && base64(b.data.slice(comma + 1)),
            'Imagen inválida',
          );
          allowed = ['id', 'type', 'data', 'width'];
          break;
        }
        case 'participants':
        case 'pageBreak':
          allowed = ['id', 'type'];
          break;
        default:
          throw new RuleError('Campos de bloque inválidos');
      }
      const keys = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
      require(keys.length === allowed.length && keys.every((k) => allowed.includes(k)), 'Campos de bloque inválidos');
    }
  }
}

export function heads(revisions: Revision[]): string[] {
  const parents = new Set(revisions.flatMap((r) => r.parents));
  return revisions.filter((r) => !parents.has(r.id)).map((r) => r.id).sort();
}

export function validateDatabase(db: Database): void {
  require(db.schemaVersion === SCHEMA_VERSION, 'Versión de datos no compatible');
  unique(db.spaces.map((b) => b.id), 'Espacios duplicados');
  for (const b of db.spaces) {
    identifier(b.id);
    require(b.revisions.length > 0, 'Historial vacío');
    unique(b.revisions.map((r) => r.id), 'Revisiones duplicadas');
    const lookup = new Map(b.revisions.map((r) => [r.id, r]));
    for (const r of b.revisions) {
      identifier(r.id);
      title(r.author);
      title(r.label);
      require(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/.test(r.timestamp), 'Fecha de revisión inválida');
      require(r.data.id === b.id, 'Revisión de otro espacio');
      unique(r.parents, 'Padres duplicados');
      require(r.parents.every((p) => lookup.has(p) && p !== r.id), 'Historial incompleto');
      validateSpace(r.data);
    }
    const visited = new Set<string>();
    let progress = true;
    while (progress) {
      progress = false;
      for (const r of b.revisions) {
        if (!visited.has(r.id) && r.parents.every((p) => visited.has(p))) {
          visited.add(r.id);
          progress = true;
        }
      }
    }
    require(visited.size === lookup.size, 'Ciclo en el historial');
    require(b.revisions.filter((r) => r.parents.length === 0).length === 1, 'El espacio necesita una única revisión inicial');
    const expected = heads(b.revisions);
    const actual = [...b.heads].sort();
    require(actual.length === expected.length && actual.every((h, i) => h === expected[i]), 'Cabeceras de historial inválidas');
  }
}

function upsert<T extends { id: string }>(list: T[], value: T): void {
  const i = list.findIndex((x) => x.id === value.id);
  if (i >= 0) list[i] = value;
  else list.push(value);
}

const clone = <T>(v: T): T => structuredClone(v);

export function apply(edit: Edit, original: Space): Space {
  const s = clone(original);
  switch (edit.kind) {
    case 'settings':
      s.name = edit.name;
      s.timeZone = edit.timeZone;
      break;
    case 'person': upsert(s.people, clone(edit.value)); break;
    case 'group': upsert(s.groups, clone(edit.value)); break;
    case 'membership': upsert(s.memberships, clone(edit.value)); break;
    case 'period': upsert(s.periods, clone(edit.value)); break;
    case 'component': upsert(s.components, clone(edit.value)); break;
    case 'category': upsert(s.categories, clone(edit.value)); break;
    case 'template': upsert(s.templates, clone(edit.value)); break;
    case 'event': {
      const v = clone(edit.value);
      const prior = event(s, v.id);
      require(prior?.status !== 'cancelled', 'Reabre el evento antes de editarlo');
      require(prior ? prior.status === v.status : v.status === 'draft', 'Usa la acción de estado para programar, completar o cancelar');
      require(
        v.participantIds.every((id) => prior?.participantIds.includes(id) || person(s, id)?.active === true),
        'No se pueden añadir personas inactivas',
      );
      for (const a of s.attendance) {
        if (a.eventId === v.id && !v.participantIds.includes(a.personId)) {
          require(a.status === 'pending' && a.notes === '', 'No se puede quitar a una persona con asistencia o notas registradas');
        }
      }
      s.attendance = s.attendance.filter((a) => !(a.eventId === v.id && !v.participantIds.includes(a.personId)));
      upsert(s.events, v);
      break;
    }
    case 'duplicate': {
      const source = event(s, edit.eventId);
      if (!source) throw new RuleError('Evento inexistente');
      require(!event(s, edit.id), 'Identificador ya utilizado');
      const e = clone(source);
      e.id = edit.id;
      e.name = [...e.name].slice(0, 232).join('') + ' (copia)';
      e.date = edit.date;
      e.status = 'draft';
      e.participantIds = [];
      s.events.push(e);
      break;
    }
    case 'eventStatus': {
      const e = event(s, edit.id);
      if (!e) throw new RuleError('Evento inexistente');
      require(nextEventStatus[e.status].includes(edit.status), 'Cambio de estado no permitido');
      if (edit.status === 'draft') {
        require(
          !s.attendance.some((a) => a.eventId === edit.id && a.status !== 'pending'),
          'El evento tiene participación; no puede volver a borrador',
        );
      }
      e.status = edit.status;
      break;
    }
    case 'attendance': {
      const a = clone(edit.value);
      const e = event(s, a.eventId);
      if (!e) throw new RuleError('Evento inexistente');
      require(canRecord(e), 'Registra asistencia en un evento programado o completado');
      require(e.participantIds.includes(a.personId), 'La persona no está en la lista del evento');
      const existing = record(s, a.eventId, a.personId);
      require(!existing || existing.id === a.id, 'Identificador de asistencia incorrecto');
      const same = s.attendance.find((x) => x.id === a.id);
      require(!same || (same.eventId === a.eventId && same.personId === a.personId), 'No se puede reasignar una asistencia');
      upsert(s.attendance, a);
      break;
    }
    case 'volunteering': {
      const o = clone(edit.value);
      const prior = volunteeringOf(s, o.id);
      if (prior) {
        require(
          prior.status === o.status || nextVolunteeringStatus[prior.status].includes(o.status),
          'Cambio de estado no permitido',
        );
        require(prior.status !== 'cancelled' || o.status !== 'cancelled', 'Reabre el voluntariado antes de editarlo');
      } else {
        require(o.status === 'open', 'Un voluntariado nuevo empieza abierto');
      }
      upsert(s.volunteering, o);
      break;
    }
    case 'volunteer': {
      const v = clone(edit.value);
      const o = volunteeringOf(s, v.volunteeringId);
      const p = person(s, v.personId);
      if (!o || !p) throw new RuleError('Voluntariado o persona inexistente');
      require(o.status !== 'cancelled', 'Voluntariado cancelado');
      const old = s.volunteers.find((x) => x.volunteeringId === v.volunteeringId && x.personId === v.personId);
      require(!old || old.id === v.id, 'Identificador de voluntariado incorrecto');
      const same = s.volunteers.find((x) => x.id === v.id);
      require(!same || (same.personId === v.personId && same.volunteeringId === v.volunteeringId), 'No se puede reasignar un voluntariado');
      require(
        old ? old.status === v.status || nextVolunteerStatus[old.status].includes(v.status) : v.status === 'interested',
        'Transición de voluntariado no permitida',
      );
      if (!old || (old.status !== v.status && (v.status === 'interested' || v.status === 'selected'))) {
        require(p.active, 'No se pueden inscribir o seleccionar personas inactivas');
        require(o.status === 'open', 'Reabre el voluntariado antes de inscribir o seleccionar');
      }
      if (v.status !== 'completed') v.creditCategoryId = null;
      upsert(s.volunteers, v);
      break;
    }
    case 'delete': {
      const { collection, id } = edit;
      const remove = <T extends { id: string }>(list: T[]): T[] => {
        require(list.some((x) => x.id === id), 'Registro inexistente');
        return list.filter((x) => x.id !== id);
      };
      switch (collection) {
        case 'people':
          require(
            !s.memberships.some((m) => m.personId === id)
              && !s.events.some((e) => e.participantIds.includes(id))
              && !s.attendance.some((a) => a.personId === id)
              && !s.volunteers.some((v) => v.personId === id),
            'La persona sigue en uso.',
          );
          s.people = remove(s.people);
          break;
        case 'groups':
          require(!s.memberships.some((m) => m.groupId === id), 'El grupo sigue en uso.');
          s.groups = remove(s.groups);
          break;
        case 'memberships': s.memberships = remove(s.memberships); break;
        case 'periods': s.periods = remove(s.periods); break;
        case 'components':
          require(
            !s.categories.some((c) => c.componentId === id) && !s.events.some((e) => e.componentId === id),
            'El componente sigue en uso.',
          );
          s.components = remove(s.components);
          break;
        case 'categories':
          require(
            !s.events.some((e) => e.categoryId === id)
              && !s.volunteering.some((o) => o.categoryId === id)
              && !s.volunteers.some((v) => v.creditCategoryId === id),
            'La categoría sigue en uso.',
          );
          s.categories = remove(s.categories);
          break;
        case 'templates': s.templates = remove(s.templates); break;
        case 'events':
          require(event(s, id)?.status === 'draft', 'Solo se eliminan borradores; cancela los demás eventos');
          s.events = remove(s.events);
          s.attendance = s.attendance.filter((a) => a.eventId !== id);
          break;
        case 'volunteering':
          require(
            !s.volunteers.some((v) => v.volunteeringId === id && (v.status === 'completed' || v.status === 'absent')),
            'El voluntariado tiene participación registrada; ciérralo o cancélalo',
          );
          s.volunteering = remove(s.volunteering);
          s.volunteers = s.volunteers.filter((v) => v.volunteeringId !== id);
          break;
      }
      break;
    }
  }
  validateSpace(s);
  return s;
}

export function create(db: Database, name: string, author: string, zone = localZone(), label = 'Crear espacio'): Database {
  const result = clone(db);
  const s = emptySpace(name, zone);
  validateSpace(s);
  title(author);
  title(label);
  const r: Revision = { id: newID(), parents: [], timestamp: timestamp(), author, label, data: s };
  result.spaces.push({ id: s.id, revisions: [r], heads: [r.id] });
  return result;
}

export function append(db: Database, space: string, data: Space, label: string, author: string): Database {
  const i = db.spaces.findIndex((b) => b.id === space);
  if (i < 0) throw new RuleError('Espacio inexistente');
  require(data.id === space, 'Datos de otro espacio');
  validateSpace(data);
  title(author);
  title(label);
  const result = clone(db);
  const r: Revision = { id: newID(), parents: result.spaces[i].heads, timestamp: timestamp(), author, label, data: clone(data) };
  result.spaces[i].revisions.push(r);
  result.spaces[i].heads = [r.id];
  return result;
}

export function execute(db: Database, space: string, edit: Edit, label: string, author: string): Database {
  const b = db.spaces.find((x) => x.id === space);
  if (!b) throw new RuleError('Espacio inexistente');
  return append(db, space, apply(edit, current(b)), label, author);
}

export function restore(db: Database, space: string, revision: string, author: string, label?: string): Database {
  const b = db.spaces.find((x) => x.id === space);
  const r = b?.revisions.find((x) => x.id === revision);
  if (!b || !r) throw new RuleError('Revisión inexistente');
  const text = label ?? (b.heads.length !== 1
    ? 'Resolver conflicto conservando historial'
    : 'Restaurar: ' + [...r.label].slice(0, 225).join(''));
  return append(db, space, r.data, text, author);
}

export function merge(local: Database, remote: Database): Database {
  validateDatabase(local);
  validateDatabase(remote);
  const result = clone(local);
  for (const incoming of remote.spaces) {
    const i = result.spaces.findIndex((b) => b.id === incoming.id);
    if (i < 0) {
      result.spaces.push(clone(incoming));
      continue;
    }
    const revisions = result.spaces[i].revisions;
    for (const r of incoming.revisions) {
      const old = revisions.find((x) => x.id === r.id);
      if (old) {
        require(canonical(old) === canonical(r), 'El archivo altera una revisión existente; no se importó ningún cambio');
      } else {
        revisions.push(clone(r));
      }
    }
    result.spaces[i].heads = heads(revisions);
  }
  validateDatabase(result);
  return result;
}

export function canonical(value: unknown): string {
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]]))
      : v,
  );
}

// ---------- Participation ----------

/** Immutable read index. The roster is the source of eligibility; missing records are pending,
 * and membership is evaluated at the event date, never at today's date. */
export class ParticipationIndex {
  private people: Set<string>;
  private events = new Map<string, Activity[]>();
  private records = new Map<string, Map<string, AttendanceStatus>>();
  private memberships = new Map<string, Membership[]>();
  /** Volunteering credited by hand to a category: one present each, dated by the volunteering. */
  private credits = new Map<string, { date: string; categoryId: string; componentId: string }[]>();
  constructor(private space: Space) {
    this.people = new Set(space.people.map((p) => p.id));
    for (const e of space.events) {
      for (const p of e.participantIds) {
        const list = this.events.get(p) ?? [];
        list.push(e);
        this.events.set(p, list);
      }
    }
    for (const r of space.attendance) {
      const m = this.records.get(r.personId) ?? new Map();
      m.set(r.eventId, r.status);
      this.records.set(r.personId, m);
    }
    const categories = new Map(space.categories.map((c) => [c.id, c]));
    const opportunities = new Map(space.volunteering.map((o) => [o.id, o]));
    for (const v of space.volunteers) {
      const o = opportunities.get(v.volunteeringId);
      const c = v.creditCategoryId ? categories.get(v.creditCategoryId) : undefined;
      if (v.status !== 'completed' || !o || o.status === 'cancelled' || !c) continue;
      const list = this.credits.get(v.personId) ?? [];
      list.push({ date: o.date, categoryId: c.id, componentId: c.componentId });
      this.credits.set(v.personId, list);
    }
    for (const m of space.memberships) {
      const list = this.memberships.get(m.personId) ?? [];
      list.push(m);
      this.memberships.set(m.personId, list);
    }
  }
  participation(personId: string, f: ReportFilter = {}): Participation {
    require(this.people.has(personId), 'Persona inexistente');
    const period = this.space.periods.find((p) => p.id === f.periodId);
    require(!f.periodId || period, 'Período inexistente');
    require(!f.groupId || this.space.groups.some((g) => g.id === f.groupId), 'Grupo inexistente');
    const result = emptyParticipation();
    for (const e of this.events.get(personId) ?? []) {
      if (period && (e.date < period.start || e.date > period.end)) continue;
      if (f.groupId && !(this.memberships.get(personId) ?? []).some(
        (m) => m.groupId === f.groupId && m.start <= e.date && (m.end === null || m.end >= e.date),
      )) continue;
      if (f.componentId && e.componentId !== f.componentId) continue;
      if (f.categoryId && e.categoryId !== f.categoryId) continue;
      if (f.eventId && e.id !== f.eventId) continue;
      if (f.uncategorized && e.categoryId !== null) continue;
      if (!canRecord(e) || !e.countsForAttendance) {
        result.excluded += 1;
        continue;
      }
      result[this.records.get(personId)?.get(e.id) ?? 'pending'] += 1;
    }
    if (!f.eventId && !f.uncategorized) {
      for (const c of this.credits.get(personId) ?? []) {
        if (period && (c.date < period.start || c.date > period.end)) continue;
        if (f.groupId && !(this.memberships.get(personId) ?? []).some(
          (m) => m.groupId === f.groupId && m.start <= c.date && (m.end === null || m.end >= c.date),
        )) continue;
        if (f.componentId && c.componentId !== f.componentId) continue;
        if (f.categoryId && c.categoryId !== f.categoryId) continue;
        result.present += 1;
      }
    }
    return result;
  }
}

export function report(s: Space, filter: ReportFilter = {}): Map<string, Participation> {
  const index = new ParticipationIndex(s);
  return new Map(s.people.map((p) => [p.id, index.participation(p.id, filter)]));
}

function eventTotal(s: Space, eventId: string): Participation {
  const e = event(s, eventId);
  const total = emptyParticipation();
  if (!e) return total;
  const known = new Set(s.people.map((p) => p.id));
  const status = new Map<string, AttendanceStatus>();
  for (const r of s.attendance) if (r.eventId === eventId) status.set(r.personId, r.status);
  const counted = canRecord(e) && e.countsForAttendance;
  for (const id of e.participantIds) {
    if (!known.has(id)) continue;
    if (!counted) {
      total.excluded += 1;
      continue;
    }
    total[status.get(id) ?? 'pending'] += 1;
  }
  return total;
}

/** Aggregate records, not an average of per-person percentages. */
export function aggregate(s: Space, filter: ReportFilter = {}): Participation {
  if (filter.eventId && !filter.periodId && !filter.groupId && !filter.componentId && !filter.categoryId && !filter.uncategorized) {
    return eventTotal(s, filter.eventId);
  }
  const total = emptyParticipation();
  for (const r of report(s, filter).values()) {
    total.present += r.present;
    total.absent += r.absent;
    total.pending += r.pending;
    total.excused += r.excused;
    total.excluded += r.excluded;
  }
  return total;
}

/** Every subtotal is evaluated from records; period and group scope match across all rows. */
export function participationBreakdown(s: Space, personId: string, periodId = '', groupId = ''): ParticipationSlice[] {
  const index = new ParticipationIndex(s);
  const scope: ReportFilter = { periodId, groupId };
  const rows: ParticipationSlice[] = [
    { id: 'overall', name: '', kind: 'overall', componentId: '', result: index.participation(personId, scope) },
  ];
  for (const c of s.components) {
    rows.push({
      id: 'component-' + c.id, name: c.name, kind: 'component', componentId: c.id,
      result: index.participation(personId, { ...scope, componentId: c.id }),
    });
    for (const cat of s.categories.filter((x) => x.componentId === c.id)) {
      rows.push({
        id: 'category-' + cat.id, name: cat.name, kind: 'category', componentId: c.id,
        result: index.participation(personId, { ...scope, componentId: c.id, categoryId: cat.id }),
      });
    }
    rows.push({
      id: 'uncategorized-' + c.id, name: '', kind: 'uncategorized', componentId: c.id,
      result: index.participation(personId, { ...scope, componentId: c.id, uncategorized: true }),
    });
  }
  return rows;
}

export type { Branch };
