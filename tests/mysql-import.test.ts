import { describe, expect, it } from 'vitest';
import { encode } from '../src/core/codec';
import { type Database, SCHEMA_VERSION, newID } from '../src/core/domain';
import { create, execute } from '../src/core/rules';
import { TABLES, heads, toSQL, totals } from '../scripts/mysql-import';

function sample(): Database {
  let db = create({ schemaVersion: SCHEMA_VERSION, spaces: [] }, 'Prueba', 'Test');
  const space = db.spaces[0].id;
  db = execute(db, space, { kind: 'person', value: { id: newID(), name: "O'Brien \\ 🎉", email: 'o@x.org', active: true, notes: "'; DROP TABLE people; --" } }, 'p', 'Test');
  return db;
}

describe('import into MySQL', () => {
  it('escapes quotes and backslashes, and leaves no loose text outside strings', () => {
    const sql = toSQL(encode(sample()));
    expect(sql).toContain("'O\\'Brien \\\\ 🎉'");
    expect(sql).toContain("'\\'; DROP TABLE people; --'");
    expect(sql.startsWith('-- Generated')).toBe(true);
    expect(sql.trimEnd().endsWith('COMMIT;')).toBe(true);
  });

  it('inserts in foreign-key order and deletes in reverse order', () => {
    const sql = toSQL(encode(sample()));
    const firstInsert = (t: string) => sql.indexOf(`INSERT INTO ${t} `);
    const present = TABLES.filter((t) => firstInsert(t) >= 0);
    expect(present.map(firstInsert)).toEqual([...present.map(firstInsert)].sort((a, b) => a - b));
    expect(sql.indexOf('DELETE FROM people ')).toBeLessThan(sql.indexOf('DELETE FROM spaces '));
  });

  it('counts characters like MySQL (an emoji is one)', () => {
    expect(totals(encode(sample()))).toMatch(/\tpeople\.chars\t42\n/);
  });

  it('refuses to import a space with an unresolved conflict', () => {
    const db = sample();
    db.spaces[0].heads = [...db.spaces[0].heads, db.spaces[0].revisions[0].id];
    expect(() => heads(db)).toThrow(/conflicto/);
  });
});
