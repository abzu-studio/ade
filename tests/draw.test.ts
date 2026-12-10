import { describe, expect, it } from 'vitest';
import type { Person, Space, Volunteer, VolunteerStatus, Volunteering } from '../src/core/domain';
import { drawVolunteers, seeded } from '../src/core/draw';

const person = (id: string): Person => ({ id, name: id.toUpperCase(), email: '', active: true, notes: '' });
const event = (id: string, categoryId: string | null, capacity = 3): Volunteering => ({
  id, name: id, date: '2026-01-01', time: '09:00', categoryId, status: 'open', capacity, notes: '',
});
let n = 0;
const vol = (volunteeringId: string, personId: string, status: VolunteerStatus): Volunteer => ({ id: `v${n++}`, volunteeringId, personId, status, notes: '', creditCategoryId: null });

function space(): Space {
  // History: ana 3 overall (2 in health), bea 1 (1 in health), car 1 (0 in health), dan 0, eva 0.
  return {
    id: 's', name: 's', timeZone: 'America/Puerto_Rico',
    people: ['ana', 'bea', 'car', 'dan', 'eva'].map(person),
    groups: [], memberships: [], periods: [], components: [{ id: 'c', name: 'C' }],
    categories: [{ id: 'health', name: 'Salud', componentId: 'c' }, { id: 'food', name: 'Comida', componentId: 'c' }],
    events: [], attendance: [], templates: [],
    volunteering: [event('h1', 'health'), event('h2', 'health'), event('f1', 'food'), event('target', 'health', 3)],
    volunteers: [
      vol('h1', 'ana', 'completed'), vol('h2', 'ana', 'completed'), vol('f1', 'ana', 'completed'),
      vol('h1', 'bea', 'completed'), vol('f1', 'car', 'completed'), vol('h2', 'dan', 'declined'),
      ...['ana', 'bea', 'car', 'dan', 'eva'].map((p) => vol('target', p, 'interested')),
    ],
  };
}
const target = (s: Space) => s.volunteering.find((e) => e.id === 'target')!;

describe('volunteer draw', () => {
  it('gives the seats to whoever volunteered least overall, by lot among ties', () => {
    const s = space();
    const d = drawVolunteers(s, target(s), 'general', null, seeded(1));
    expect(d.free).toBe(3);
    const chosen = d.candidates.filter((c) => c.chosen).map((c) => c.personId);
    expect(chosen.slice(0, 2).sort()).toEqual(['dan', 'eva']);
    expect(['bea', 'car']).toContain(chosen[2]);
    expect(d.candidates.filter((c) => c.byLot).map((c) => c.personId).sort()).toEqual(['bea', 'car']);
    expect(d.candidates.at(-1)!.personId).toBe('ana');
  });

  it('counts only the category, or category then overall', () => {
    const s = space();
    const cat = drawVolunteers(s, target(s), 'category', 'health', seeded(2));
    // car, dan, eva have 0 in health: exactly the three seats, no lot needed.
    expect(cat.candidates.filter((c) => c.chosen).map((c) => c.personId).sort()).toEqual(['car', 'dan', 'eva']);
    expect(cat.candidates.some((c) => c.byLot)).toBe(false);
    const both = drawVolunteers(s, { ...target(s), capacity: 2 }, 'both', 'health', seeded(3));
    // Among the 0-in-health, car has 1 overall, so dan and eva go first.
    expect(both.candidates.filter((c) => c.chosen).map((c) => c.personId).sort()).toEqual(['dan', 'eva']);
  });

  it('counts taken seats and skips inactive people', () => {
    const s = space();
    s.volunteers.push(vol('target', 'zed', 'selected'));
    s.people.push(person('zed'));
    s.people.find((p) => p.id === 'eva')!.active = false;
    const d = drawVolunteers(s, target(s), 'general', null, seeded(4));
    expect(d.free).toBe(2);
    expect(d.candidates.map((c) => c.personId)).not.toContain('eva');
    expect(d.candidates.filter((c) => c.chosen).map((c) => c.personId)[0]).toBe('dan');
  });

  it('is repeatable with the same seed and varies the lot across seeds', () => {
    const s = space();
    const pick = (seed: number) => drawVolunteers(s, target(s), 'general', null, seeded(seed)).candidates.filter((c) => c.chosen).map((c) => c.personId)[2];
    expect(pick(7)).toBe(pick(7));
    const seen = new Set(Array.from({ length: 40 }, (_, i) => pick(i)));
    expect(seen).toEqual(new Set(['bea', 'car']));
  });
});
