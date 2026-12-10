// Writes a fictional demo space to ./demo-data so the interface can be tried with realistic records.
import { mkdirSync, writeFileSync } from 'node:fs';
import { type Activity, type Database, type Volunteering, SCHEMA_VERSION, newID } from '../src/core/domain';
import { create, execute, type Edit } from '../src/core/rules';
import { encode } from '../src/core/codec';

let db: Database = create({ schemaVersion: SCHEMA_VERSION, spaces: [] }, 'Coro (demo)', 'Demo');
const space = db.spaces[0].id;
const run = (edit: Edit, label: string) => { db = execute(db, space, edit, label, 'Demo'); };

const names = ['Ana Rivera', 'Beatriz Colón', 'Carlos Ortiz', 'Diana Morales', 'Elena Vázquez', 'Fernando Ruiz', 'Gabriela Santiago', 'Héctor Rosario', 'Isabel Torres', 'Javier Cruz', 'Karla Medina', 'Luis Figueroa', 'María Ocasio', 'Nicolás Pagán', 'Olga Reyes', 'Pedro Acevedo'];
const people = names.map((name, i) => ({ id: newID(), name, email: name.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(' ', '.') + '@ejemplo.org', active: i !== 15, notes: '' }));
people.forEach((p) => run({ kind: 'person', value: p }, `Añadir persona: ${p.name}`));
const groups = [{ id: newID(), name: 'Jóvenes' }, { id: newID(), name: 'Coro' }, { id: newID(), name: 'Equipo de servicio' }];
groups.forEach((g) => run({ kind: 'group', value: g }, `Crear grupo: ${g.name}`));
people.forEach((p, i) => run({ kind: 'membership', value: { id: newID(), personId: p.id, groupId: groups[i % 3].id, start: '2026-01-01', end: null } }, `Añadir a grupo: ${p.name}`));
run({ kind: 'period', value: { id: newID(), name: 'Primer semestre 2026', start: '2026-01-01', end: '2026-06-30' } }, 'Crear período');
run({ kind: 'period', value: { id: newID(), name: 'Segundo semestre 2026', start: '2026-07-01', end: '2026-12-31' } }, 'Crear período');
const comps = [{ id: newID(), name: 'Formación' }, { id: newID(), name: 'Servicio' }, { id: newID(), name: 'Celebración' }];
comps.forEach((c) => run({ kind: 'component', value: c }, `Crear componente: ${c.name}`));
const cats = [{ id: newID(), name: 'Talleres', componentId: comps[0].id }, { id: newID(), name: 'Retiros', componentId: comps[0].id }, { id: newID(), name: 'Comunidad', componentId: comps[1].id }];
cats.forEach((c) => run({ kind: 'category', value: c }, `Crear categoría: ${c.name}`));

const plan: [string, string, number, string | null][] = [
  ['Taller de liderazgo', '2026-09-06', 0, cats[0].id], ['Feria de salud', '2026-09-20', 1, cats[2].id],
  ['Retiro de otoño', '2026-10-04', 0, cats[1].id], ['Recogido de alimentos', '2026-10-18', 1, cats[2].id],
  ['Taller de oratoria', '2026-10-25', 0, cats[0].id], ['Concierto de otoño', '2026-11-01', 2, null],
  ['Taller de primeros auxilios', '2026-11-15', 0, cats[0].id], ['Cena de Acción de Gracias', '2026-11-26', 2, null],
];
let k = 0;
for (const [name, date, c, cat] of plan) {
  const roster = people.filter((p, i) => p.active && (i + k) % 4 !== 0).slice(0, 12).map((p) => p.id);
  const e: Activity = { id: newID(), name, date, time: c === 2 ? '19:00' : '09:00', componentId: comps[c].id, categoryId: cat, status: 'draft', capacity: 20, countsForAttendance: c !== 2, participantIds: roster, notes: '' };
  run({ kind: 'event', value: e }, `Crear evento: ${name}`);
  if (date < '2026-11-04') {
    run({ kind: 'eventStatus', id: e.id, status: 'scheduled' }, `Programar: ${name}`);
    roster.forEach((pid, i) => {
      const r = (i * 7 + k * 3) % 10;
      const status = r < 7 ? 'present' : r < 9 ? 'absent' : 'excused';
      run({ kind: 'attendance', value: { id: newID(), eventId: e.id, personId: pid, status, notes: '' } }, 'Marcar asistencia');
    });
    run({ kind: 'eventStatus', id: e.id, status: 'completed' }, `Completar: ${name}`);
  } else if (date < '2026-11-20') {
    run({ kind: 'eventStatus', id: e.id, status: 'scheduled' }, `Programar: ${name}`);
  }
  k++;
}

// Volunteering, apart from events: past ones closed with two completed volunteers each (some credited
// by hand to a category), and two open ones with more interested people than seats.
const active = people.filter((p) => p.active);
const volunteering: [string, string, string | null, number][] = [
  ['Comedor comunitario', '2026-09-13', cats[2].id, 2], ['Limpieza de playa', '2026-09-27', cats[2].id, 2],
  ['Apoyo en taller de liderazgo', '2026-10-11', cats[0].id, 2], ['Visita al hogar de ancianos', '2026-10-24', cats[2].id, 2],
  ['Montaje del concierto', '2026-11-01', null, 2],
  ['Comedor de Acción de Gracias', '2026-11-22', cats[2].id, 4], ['Apoyo en primeros auxilios', '2026-11-15', cats[0].id, 3],
];
volunteering.forEach(([name, date, cat, capacity], j) => {
  const o: Volunteering = { id: newID(), name, date, time: '08:00', categoryId: cat, capacity, status: 'open', notes: '' };
  run({ kind: 'volunteering', value: o }, `Crear voluntariado: ${name}`);
  if (date < '2026-11-04') {
    [0, 1].forEach((n) => {
      const p = active[(j * 3 + n * 5) % active.length];
      const v = { id: newID(), volunteeringId: o.id, personId: p.id, status: 'interested' as const, notes: '', creditCategoryId: null };
      run({ kind: 'volunteer', value: v }, 'Interesado');
      run({ kind: 'volunteer', value: { ...v, status: 'selected' } }, 'Seleccionado');
      run({ kind: 'volunteer', value: { ...v, status: 'completed', creditCategoryId: n === 0 ? cat : null } }, 'Completado');
    });
    run({ kind: 'volunteering', value: { ...o, status: 'closed' } }, `Cerrar: ${name}`);
  } else {
    active.slice(j, j + capacity + 3).forEach((p) => run({ kind: 'volunteer', value: { id: newID(), volunteeringId: o.id, personId: p.id, status: 'interested', notes: '', creditCategoryId: null } }, 'Interesado'));
  }
});
mkdirSync('demo-data', { recursive: true });
writeFileSync('demo-data/workspace.json', encode(db));
console.log('demo-data/workspace.json', db.spaces[0].revisions.length, 'revisions');
