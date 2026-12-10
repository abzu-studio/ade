import { describe, expect, it } from 'vitest';
import { SCHEMA_VERSION, type Space, newID } from '../src/core/domain';
import { apply, create } from '../src/core/rules';
import { diffSpace, isEmpty, undo, undoable } from '../src/core/sync';

const base = (): Space => create({ schemaVersion: SCHEMA_VERSION, spaces: [] }, 'Prueba', 'Test').spaces[0].revisions[0].data;

describe('ChangeSet', () => {
  it('sends nothing without changes', () => {
    const s = base();
    expect(isEmpty(diffSpace(s, s, {}, 'nada'))).toBe(true);
  });

  it('a new row expects version 0 and an edited one the version read', () => {
    const s = base();
    const p = { id: newID(), name: 'Ana', email: '', active: true, notes: '' };
    const one = apply({ kind: 'person', value: p }, s);
    const add = diffSpace(s, one, {}, 'añadir');
    expect(add.upserts.people).toEqual([p]);
    expect(add.expected.people).toEqual({ [p.id]: 0 });
    const two = apply({ kind: 'person', value: { ...p, name: 'Ana María' } }, one);
    const change = diffSpace(one, two, { people: { [p.id]: 3 } }, 'renombrar');
    expect(change.expected.people).toEqual({ [p.id]: 3 });
    expect(change.deletes).toEqual({});
  });

  it('a delete carries the version read and settings go separately', () => {
    const s = base();
    const g = { id: newID(), name: 'Coro' };
    const one = apply({ kind: 'group', value: g }, s);
    const gone = apply({ kind: 'delete', collection: 'groups', id: g.id }, one);
    expect(diffSpace(one, gone, { groups: { [g.id]: 2 } }, 'borrar')).toMatchObject({ deletes: { groups: [g.id] }, expected: { groups: { [g.id]: 2 } } });
    const renamed = apply({ kind: 'settings', name: 'Otro', timeZone: s.timeZone }, s);
    expect(diffSpace(s, renamed, { space: 5 }, 'ajustes').settings).toEqual({ name: 'Otro', timeZone: s.timeZone, version: 5 });
  });
});

describe('undoing a change from the log', () => {
  const p = { id: newID(), name: 'Ana', email: '', active: true, notes: '' };
  it('removes what was added and restores what was deleted', () => {
    const s = apply({ kind: 'person', value: p }, base());
    const added = { at: '1', author: 'x', label: 'añadir', rows: [{ entity: 'people' as const, id: p.id, before: null, after: p }] };
    expect(undo(s, added).people).toEqual([]);
    const gone = { at: '2', author: 'x', label: 'borrar', rows: [{ entity: 'people' as const, id: p.id, before: p, after: null }] };
    expect(undo(base(), gone).people).toEqual([p]);
  });
  it('does not undo if the row changed later, nor templates', () => {
    const s = apply({ kind: 'person', value: { ...p, name: 'Otra' } }, base());
    const added = { at: '1', author: 'x', label: 'añadir', rows: [{ entity: 'people' as const, id: p.id, before: null, after: p }] };
    expect(undoable(s, added)).toBe(false);
    const tpl = { at: '3', author: 'x', label: 'plantilla', rows: [{ entity: 'templates' as const, id: 't', before: null, after: { id: 't' } }] };
    expect(() => undo(s, tpl)).toThrow('plantillas');
  });
});
