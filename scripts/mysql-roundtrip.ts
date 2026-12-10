// Compares what the read API (php/store_mysql.php) returns with the original workspace.json.
//   npx tsx scripts/mysql-roundtrip.ts <workspace.json> <editor.json> <viewer.json>
// editor: each space must come out identical to its head in the JSON (list order does not count).
// viewer: identical except emails and notes, which must arrive empty.
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { decode } from '../src/core/codec';
import type { Space } from '../src/core/domain';
import { heads } from './mysql-import';

type Dump = Record<string, { space: Space; versions: Record<string, unknown> }>;

/** Sorted lists, and optional template fields made explicit, so only real differences remain. */
function normal(s: Space): unknown {
  const byId = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    ...s,
    people: byId(s.people), groups: byId(s.groups), memberships: byId(s.memberships), periods: byId(s.periods),
    components: byId(s.components), categories: byId(s.categories), events: byId(s.events), attendance: byId(s.attendance),
    volunteering: byId(s.volunteering), volunteers: byId(s.volunteers),
    templates: byId(s.templates).map((t) => ({ ...t, backgroundPDF: t.backgroundPDF ?? null })),
  };
}

function redact(s: Space): Space {
  return {
    ...s,
    people: s.people.map((p) => ({ ...p, email: '', notes: '' })),
    events: s.events.map((e) => ({ ...e, notes: '' })),
    attendance: s.attendance.map((a) => ({ ...a, notes: '' })),
    volunteering: s.volunteering.map((o) => ({ ...o, notes: '' })),
    volunteers: s.volunteers.map((v) => ({ ...v, notes: '' })),
  };
}

function firstDifference(a: unknown, b: unknown, path = ''): string | null {
  if (isDeepStrictEqual(a, b)) return null;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = firstDifference((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
      if (d) return d;
    }
  }
  return `${path}: expected ${JSON.stringify(a)?.slice(0, 120)}, got ${JSON.stringify(b)?.slice(0, 120)}`;
}

const [file, editorFile, viewerFile] = process.argv.slice(2);
const spaces = heads(decode(readFileSync(file, 'utf8')));
const editor = JSON.parse(readFileSync(editorFile, 'utf8')) as Dump;
const viewer = JSON.parse(readFileSync(viewerFile, 'utf8')) as Dump;
let bad = 0;
for (const s of spaces) {
  for (const [role, dump, expected] of [['editor', editor, s], ['viewer', viewer, redact(s)]] as const) {
    const got = dump[s.id]?.space;
    const d = got ? firstDifference(normal(expected), normal(got)) : 'space missing';
    if (d) { bad++; console.error(`${s.name} (${role}): ${d}`); }
  }
}
if (Object.keys(editor).length !== spaces.length) { bad++; console.error('Different number of spaces'); }
if (bad) process.exit(1);
console.log(`OK: ${spaces.length} space(s) identical to the JSON as editor, and without emails or notes as viewer.`);
