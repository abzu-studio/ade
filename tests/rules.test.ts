// Core rules: participation, attendance, volunteering, history and the data file.
import { describe, expect, it } from 'vitest';
import type { Activity, Attendance, Person, Space, Volunteer, Volunteering } from '../src/core/domain';
import { canonicalClock, isDay, visible } from '../src/core/domain';
import {
  apply, create, execute, merge, participationBreakdown, ParticipationIndex, percentage, restore,
  validateDatabase, validateSpace, isMember,
} from '../src/core/rules';
import { decode, encode } from '../src/core/codec';

const person = (id: string, name: string): Person => ({ id, name, email: '', active: true, notes: '' });
const activity = (over: Partial<Activity>): Activity => ({
  id: 'x', name: 'Evento', date: '2026-01-01', time: '09:00', componentId: 'service', categoryId: null,
  status: 'draft', capacity: 30, countsForAttendance: true, participantIds: [], notes: '',
  ...over,
});
const mark = (eventId: string, personId: string, status: Attendance['status'], id = `${eventId}-${personId}`): Attendance =>
  ({ id, eventId, personId, status, notes: '' });

function fixture(): Space {
  const s: Space = {
    id: 'space', name: 'Prueba Adê', timeZone: 'America/Puerto_Rico',
    people: [person('ana', 'Ana Pérez'), person('bea', 'Beatriz'), person('car', 'Carla')],
    components: [{ id: 'service', name: 'Servicio' }],
    categories: [{ id: 'health', name: 'Salud', componentId: 'service' }],
    groups: [{ id: 'group', name: 'Equipo' }],
    memberships: [{ id: 'member', personId: 'ana', groupId: 'group', start: '2026-01-01', end: '2026-06-30' }],
    periods: [{ id: 'period', name: 'Semestre', start: '2026-01-01', end: '2026-12-31' }],
    events: [activity({ id: 'event', name: 'Feria de salud', date: '2026-03-10', categoryId: 'health', capacity: 3, participantIds: ['ana', 'bea'] })],
    attendance: [], volunteering: [], volunteers: [], templates: [],
  };
  validateSpace(s);
  return s;
}
const pct = (s: Space, p: string, f = {}) => percentage(new ParticipationIndex(s).participation(p, f));

describe('individual breakdown', () => {
  const s = fixture();
  s.components.push({ id: 'learning', name: 'Formación' }, { id: 'empty-component', name: 'Sin eventos' });
  s.categories.push({ id: 'education', name: 'Educación', componentId: 'service' }, { id: 'empty-category', name: 'Sin registros', componentId: 'service' });
  s.periods.push({ id: 'spring', name: 'Primera mitad', start: '2026-01-01', end: '2026-06-30' });
  s.events = [];
  for (let i = 0; i < 10; i++) {
    const e = activity({
      id: `breakdown-${i}`, name: `Evento ${i}`, date: i < 2 ? '2026-03-10' : '2026-08-10',
      componentId: i < 3 || i > 4 ? 'service' : 'learning',
      categoryId: i === 0 ? 'health' : i === 1 ? 'education' : null,
      status: i === 7 ? 'cancelled' : i === 8 ? 'draft' : 'completed',
      countsForAttendance: i !== 9, participantIds: ['ana'],
    });
    s.events.push(e);
    if (i !== 8) s.attendance.push(mark(e.id, 'ana', i === 1 || i === 2 ? 'absent' : i === 5 ? 'excused' : i === 6 ? 'pending' : 'present'));
  }
  s.events.push({ ...s.events[0], id: 'not-listed', participantIds: [] });
  validateSpace(s);
  const rows = participationBreakdown(s, 'ana');
  const r = (id: string) => rows.find((x) => x.id === id)!.result;

  it('weights records, not component averages', () => expect(percentage(r('overall'))).toBe(60));
  it('keeps independent numerators', () => {
    expect(r('component-service').present).toBe(1);
    expect(r('component-service').absent).toBe(2);
    expect(percentage(r('component-learning'))).toBe(100);
    expect(percentage(r('category-health'))).toBe(100);
    expect(percentage(r('category-education'))).toBe(0);
    expect(r('uncategorized-service').absent).toBe(1);
  });
  it('shows no denominator as empty, not zero', () => {
    expect(percentage(r('category-empty-category'))).toBeNull();
    expect(percentage(r('component-empty-component'))).toBeNull();
  });
  it('excludes excused, pending, cancelled, draft and noncounting', () => {
    expect(r('overall').excused).toBe(1);
    expect(r('overall').pending).toBe(1);
    expect(r('overall').excluded).toBe(3);
  });
  it('partitions match the overall denominator', () => {
    const d = (k: string[]) => rows.filter((x) => k.includes(x.kind)).reduce((n, x) => n + x.result.present + x.result.absent, 0);
    expect(d(['component'])).toBe(5);
    expect(d(['category', 'uncategorized'])).toBe(5);
  });
  it('respects period and historical membership', () => {
    expect(percentage(participationBreakdown(s, 'ana', 'spring')[0].result)).toBe(50);
    expect(percentage(participationBreakdown(s, 'ana', '', 'group')[0].result)).toBe(50);
  });
  it('never gives an unlisted person an absence', () => {
    expect(participationBreakdown(s, 'car')[0].result.present + participationBreakdown(s, 'car')[0].result.absent).toBe(0);
  });
});

describe('attendance, volunteering and history', () => {
  it('runs attendance end to end', () => {
    let s = fixture();
    expect(() => apply({ kind: 'attendance', value: mark('event', 'ana', 'present') }, s)).toThrow();
    s = apply({ kind: 'eventStatus', id: 'event', status: 'scheduled' }, s);
    s = apply({ kind: 'attendance', value: { ...mark('event', 'ana', 'present', 'attendance'), notes: 'Verificado' } }, s);
    expect(pct(s, 'ana')).toBe(100);
    expect(pct(s, 'bea')).toBeNull();
    expect(new ParticipationIndex(s).participation('car').pending).toBe(0);
    expect(() => apply({ kind: 'attendance', value: mark('event', 'car', 'absent') }, s)).toThrow();

    s.events.push({ ...s.events[0], id: 'second', name: 'Segundo', date: '2026-08-01' });
    s = apply({ kind: 'attendance', value: mark('second', 'ana', 'absent') }, s);
    expect(pct(s, 'ana')).toBe(50);
    expect(pct(s, 'ana', { groupId: 'group' })).toBe(100);
    const variant = (f: (x: Space) => void) => { const x = structuredClone(s); f(x); return x; };
    expect(pct(variant((x) => { x.events[1].countsForAttendance = false; }), 'ana')).toBe(100);
    expect(pct(variant((x) => { x.events[1].status = 'cancelled'; }), 'ana')).toBe(100);
    expect(pct(variant((x) => { x.attendance[1].status = 'excused'; }), 'ana')).toBe(100);
    expect(pct(variant((x) => { x.people[0].active = false; }), 'ana')).toBe(50);

    expect(() => apply({ kind: 'membership', value: { id: 'm2', personId: 'ana', groupId: 'group', start: '2026-06-30', end: null } }, s)).toThrow();
    expect(isMember(s, 'ana', 'group', '2026-06-30')).toBe(true);
    expect(isMember(s, 'ana', 'group', '2026-07-01')).toBe(false);
    expect(isDay('2025-02-29')).toBe(false);
    expect(canonicalClock('9:00')).toBe('09:00');
    expect(canonicalClock('09:5')).toBe('09:05');
    expect(canonicalClock('24:00')).toBeNull();
    expect(canonicalClock('9:00:00')).toBeNull();
    expect(() => validateSpace(variant((x) => { x.events[0].participantIds.push('other-space'); }))).toThrow();
    expect(() => validateSpace(variant((x) => { x.categories[0].componentId = 'other'; }))).toThrow();
    expect(() => apply({ kind: 'event', value: { ...s.events[0], participantIds: [] } }, s)).toThrow();
    expect(() => apply({ kind: 'eventStatus', id: 'event', status: 'draft' }, s)).toThrow();
    expect(() => apply({ kind: 'delete', collection: 'people', id: 'ana' }, s)).toThrow('La persona sigue en uso.');

    const copy = apply({ kind: 'duplicate', eventId: 'event', id: 'copy', date: '2026-10-25' }, s);
    const c = copy.events.find((e) => e.id === 'copy')!;
    expect(c.participantIds).toEqual([]);
    expect(c.status).toBe('draft');
  });

  it('keeps volunteering apart from events, with credit to the % only by hand', () => {
    let s = fixture();
    s = apply({ kind: 'attendance', value: mark('event', 'ana', 'present') }, apply({ kind: 'eventStatus', id: 'event', status: 'scheduled' }, s));
    s.events.push({ ...s.events[0], id: 'second', name: 'Segundo', date: '2026-08-01' });
    s = apply({ kind: 'attendance', value: mark('second', 'ana', 'absent') }, s);
    expect(pct(s, 'ana')).toBe(50);

    const o: Volunteering = { id: 'clinic', name: 'Clínica', date: '2026-04-01', time: '08:00', categoryId: 'health', capacity: 1, status: 'open', notes: '' };
    expect(() => apply({ kind: 'volunteering', value: { ...o, status: 'closed' } }, s)).toThrow();
    s = apply({ kind: 'volunteering', value: o }, s);
    const v: Volunteer = { id: 'vol', volunteeringId: 'clinic', personId: 'ana', status: 'interested', notes: '', creditCategoryId: null };
    expect(() => apply({ kind: 'volunteer', value: { ...v, status: 'selected' } }, s)).toThrow();
    s = apply({ kind: 'volunteer', value: v }, s);
    s = apply({ kind: 'volunteer', value: { ...v, status: 'selected' } }, s);
    const other: Volunteer = { id: 'vol2', volunteeringId: 'clinic', personId: 'car', status: 'interested', notes: '', creditCategoryId: null };
    s = apply({ kind: 'volunteer', value: other }, s);
    expect(() => apply({ kind: 'volunteer', value: { ...other, status: 'selected' } }, s)).toThrow('Se excedió la capacidad de voluntarios');
    // Selecting never touches an event roster.
    expect(s.events.every((e) => !e.participantIds.includes('car'))).toBe(true);
    expect(() => apply({ kind: 'volunteer', value: { ...v, creditCategoryId: 'health' } }, s)).toThrow();

    s = apply({ kind: 'volunteer', value: { ...v, status: 'completed' } }, s);
    // Completed volunteering adds no attendance by itself.
    expect(s.attendance.length).toBe(2);
    expect(pct(s, 'ana')).toBe(50);

    s = apply({ kind: 'volunteer', value: { ...v, status: 'completed', creditCategoryId: 'health' } }, s);
    expect(pct(s, 'ana')).toBeCloseTo(66.67, 1);
    expect(new ParticipationIndex(s).participation('ana', { categoryId: 'health' }).present).toBe(2);
    expect(new ParticipationIndex(s).participation('ana', { componentId: 'service' }).present).toBe(2);
    expect(pct(s, 'ana', { eventId: 'event' })).toBe(100);
    expect(new ParticipationIndex(s).participation('ana', { uncategorized: true }).present).toBe(0);
    expect(pct(s, 'ana', { periodId: 'period' })).toBeCloseTo(66.67, 1);
    expect(() => apply({ kind: 'delete', collection: 'categories', id: 'health' }, s)).toThrow('La categoría sigue en uso.');
    expect(() => apply({ kind: 'delete', collection: 'volunteering', id: 'clinic' }, s)).toThrow();

    // A cancelled volunteering stops counting; closing it does not.
    s = apply({ kind: 'volunteering', value: { ...o, status: 'closed' } }, s);
    expect(pct(s, 'ana')).toBeCloseTo(66.67, 1);
    expect(() => apply({ kind: 'volunteer', value: { ...other, status: 'interested', id: 'vol3', personId: 'bea' } }, s)).toThrow();
    s = apply({ kind: 'volunteering', value: { ...o, status: 'open' } }, s);
    s = apply({ kind: 'volunteering', value: { ...o, status: 'cancelled' } }, s);
    expect(pct(s, 'ana')).toBe(50);
  });

  it('converts a v1 file, with volunteers hung from events, the same way every time', () => {
    const base = fixture();
    const { volunteering: _o, volunteers: _v, ...rest } = base;
    const v1Space = {
      ...rest,
      events: base.events.map((e) => ({ ...e, volunteerCapacity: 2 })),
      volunteers: [{ id: 'old', eventId: 'event', personId: 'ana', status: 'completed', notes: 'ok' }],
    };
    const v1 = JSON.stringify({ schemaVersion: 1, spaces: [{ id: 'space', revisions: [{ id: 'r1', parents: [], timestamp: '2026-01-01T00:00:00Z', author: 'A', label: 'L', data: v1Space }], heads: ['r1'] }] });
    const db = decode(v1);
    const s = db.spaces[0].revisions[0].data;
    expect(db.schemaVersion).toBe(2);
    expect(s.volunteering).toEqual([{ id: 'vol-event', name: 'Feria de salud', date: '2026-03-10', time: '09:00', categoryId: 'health', capacity: 2, status: 'open', notes: '' }]);
    expect(s.volunteers).toEqual([{ id: 'old', volunteeringId: 'vol-event', personId: 'ana', status: 'completed', notes: 'ok', creditCategoryId: null }]);
    expect('volunteerCapacity' in s.events[0]).toBe(false);
    expect(decode(v1)).toEqual(db);
    expect(decode(encode(db))).toEqual(db);
    expect(merge(db, decode(v1))).toEqual(db);
  });

  it('keeps divergent versions until someone chooses', () => {
    let db = create({ schemaVersion: 2, spaces: [] }, 'Historial', 'Test');
    const id = db.spaces[0].id;
    const root = db.spaces[0].heads[0];
    const left = execute(db, id, { kind: 'person', value: person('l', 'Left') }, 'Left', 'A');
    const right = execute(db, id, { kind: 'person', value: person('r', 'Right') }, 'Right', 'B');
    db = merge(left, right);
    expect(db.spaces[0].heads.length).toBe(2);
    expect(() => execute(db, id, { kind: 'group', value: { id: 'g', name: 'X' } }, 'X', 'A')).toThrow();
    const resolved = restore(db, id, left.spaces[0].heads[0], 'A');
    expect(resolved.spaces[0].heads.length).toBe(1);
    expect(resolved.spaces[0].revisions.length).toBe(4);
    const restored = restore(resolved, id, root, 'A');
    expect(visible(restored.spaces[0])?.data.people).toEqual([]);
    expect(restored.spaces[0].revisions.length).toBe(5);
    expect(() => {
      const altered = structuredClone(left);
      altered.spaces[0].revisions[0].label = 'Tampered';
      merge(left, altered);
    }).toThrow();
    expect(() => {
      const altered = structuredClone(left);
      altered.spaces[0].revisions[0].parents = altered.spaces[0].heads;
      validateDatabase(altered);
    }).toThrow();
    expect(decode(encode(restored))).toEqual(restored);
    expect(() => decode(JSON.stringify({ ...JSON.parse(encode(restored)), newField: 1 }))).toThrow();
  });
});
