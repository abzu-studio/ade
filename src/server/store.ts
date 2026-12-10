import { SCHEMA_VERSION } from '../core/domain';
// One JSON data file, written atomically, with the previous version kept beside it.
// Every write names the version it read (a SHA-256 token); a stale write is refused, never merged silently.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile, copyFile, access } from 'node:fs/promises';
import { join } from 'node:path';
import type { Database } from '../core/domain';
import { decode, encode } from '../core/codec';

export class StaleError extends Error {}

export class Store {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private directory: string) {}
  private get current() { return join(this.directory, 'workspace.json'); }
  private get previous() { return join(this.directory, 'workspace.previous.json'); }
  private token(text: string | null) {
    return text === null ? 'empty' : createHash('sha256').update(text).digest('hex');
  }
  async read(): Promise<{ db: Database; token: string }> {
    let text: string | null = null;
    try {
      text = await readFile(this.current, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    return { db: text === null ? { schemaVersion: SCHEMA_VERSION, spaces: [] } : decode(text), token: this.token(text) };
  }
  /** Serializes writers in this process; `change` sees the latest file and returns the next one. */
  transact(expected: string | undefined, change: (db: Database) => Database): Promise<{ db: Database; token: string }> {
    const run = async () => {
      const { db, token } = await this.read();
      if (expected !== undefined && expected !== token) throw new StaleError('stale');
      const next = change(db);
      const text = encode(next);
      await mkdir(this.directory, { recursive: true });
      try {
        await access(this.current);
        await copyFile(this.current, this.previous);
      } catch { /* first write */ }
      const temp = this.current + '.tmp';
      await writeFile(temp, text, 'utf8');
      await rename(temp, this.current);
      return { db: next, token: this.token(text) };
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }
}
