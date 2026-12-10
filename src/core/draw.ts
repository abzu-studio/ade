// Volunteer draw. It fills a volunteering's free seats from the people marked interested, giving
// priority to whoever has volunteered the fewest times. "Times" are completed volunteer records on
// other volunteering: overall, in one category, or both (category first, overall to break ties).
// People with the same count are ordered by lot. It only proposes; the selection is applied
// through the usual 'volunteer' edits.
import { type Space, type Volunteering, occupiesSeat } from './domain';

export type DrawScope = 'general' | 'category' | 'both';

export interface DrawCandidate {
  volunteerId: string;
  personId: string;
  name: string;
  /** Completed volunteering on other events, in any category. */
  general: number;
  /** Completed volunteering on other events of the chosen category (0 without a category). */
  category: number;
  /** People with the same tier tie on every count that applies. Tier 0 has the highest priority. */
  tier: number;
  chosen: boolean;
  /** The seat was decided by lot: this person's tier had more people than the seats left for it. */
  byLot: boolean;
}

export interface Draw {
  free: number;
  candidates: DrawCandidate[];
}

/** A small seeded generator (mulberry32), so a draw can be shown, kept and re-run on purpose. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function drawVolunteers(
  s: Space, target: Volunteering, scope: DrawScope, categoryId: string | null, random: () => number = Math.random,
): Draw {
  const seats = s.volunteers.filter((v) => v.volunteeringId === target.id && occupiesSeat(v.status)).length;
  const free = Math.max(0, target.capacity - seats);
  const category = new Map(s.volunteering.map((o) => [o.id, o.categoryId]));
  const general = new Map<string, number>();
  const inCategory = new Map<string, number>();
  for (const v of s.volunteers) {
    if (v.status !== 'completed' || v.volunteeringId === target.id) continue;
    general.set(v.personId, (general.get(v.personId) ?? 0) + 1);
    if (categoryId && category.get(v.volunteeringId) === categoryId) inCategory.set(v.personId, (inCategory.get(v.personId) ?? 0) + 1);
  }

  const people = new Map(s.people.map((p) => [p.id, p]));
  const pool = s.volunteers
    .filter((v) => v.volunteeringId === target.id && v.status === 'interested' && people.get(v.personId)?.active)
    .map((v) => ({
      volunteerId: v.id, personId: v.personId, name: people.get(v.personId)!.name,
      general: general.get(v.personId) ?? 0, category: inCategory.get(v.personId) ?? 0,
    }))
    // A stable starting order, so the same seed always gives the same draw.
    .sort((a, b) => (a.personId < b.personId ? -1 : a.personId > b.personId ? 1 : 0));

  // Fisher–Yates, then a stable sort by the counts: ties keep their shuffled order.
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const key = (c: { general: number; category: number }): number[] =>
    scope === 'general' ? [c.general] : scope === 'category' ? [c.category] : [c.category, c.general];
  const compare = (a: number[], b: number[]) => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
    return 0;
  };
  pool.sort((a, b) => compare(key(a), key(b)));

  const candidates: DrawCandidate[] = [];
  let tier = -1;
  let previous: number[] | null = null;
  pool.forEach((c, i) => {
    const k = key(c);
    if (!previous || compare(previous, k) !== 0) tier += 1;
    previous = k;
    candidates.push({ ...c, tier, chosen: i < free, byLot: false });
  });
  // The tier that straddles the last free seat is the only one where the lot decided who got in.
  if (free > 0 && free < candidates.length) {
    const edge = candidates[free - 1].tier;
    if (candidates[free].tier === edge) for (const c of candidates) if (c.tier === edge) c.byLot = true;
  }
  return { free, candidates };
}
