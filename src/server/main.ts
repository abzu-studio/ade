import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { RuleError, type Database, conflicted, localZone, visible } from '../core/domain';
import { decode, encode } from '../core/codec';
import { create, execute, merge, restore, type Edit } from '../core/rules';
import { StaleError, Store } from './store';

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '127.0.0.1';
const store = new Store(resolve(process.env.ADE_DATA ?? 'data'));
const staticRoot = resolve('dist');

function summary(db: Database, token: string) {
  return {
    token,
    spaces: db.spaces.map((b) => ({
      id: b.id,
      name: visible(b)?.data.name ?? '',
      conflicted: conflicted(b),
      heads: b.heads,
      revisions: b.revisions.map(({ data: _data, ...meta }) => meta),
      space: visible(b)?.data ?? null,
    })),
  };
}

async function body(req: IncomingMessage, limit = 100_000_000): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new RuleError('El archivo supera 100 MB.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function send(res: ServerResponse, status: number, value: unknown, type = 'application/json') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(typeof value === 'string' ? value : JSON.stringify(value));
}

const author = (req: IncomingMessage) => {
  const raw = req.headers['x-ade-author'];
  const name = typeof raw === 'string' ? decodeURIComponent(raw).trim() : '';
  return name || 'Local';
};

async function api(req: IncomingMessage, res: ServerResponse, path: string) {
  const method = req.method ?? 'GET';
  if (method === 'GET' && path === '/api/db') {
    const { db, token } = await store.read();
    return send(res, 200, summary(db, token));
  }
  // Local runs have no accounts: the person at this machine is the administrator.
  if (method === 'GET' && path === '/api/auth/me') {
    // ADE_GATE=login|setup previews the sign-in screens locally.
    if (process.env.ADE_GATE) return send(res, 200, { user: null, setup: process.env.ADE_GATE === 'setup' });
    return send(res, 200, { user: { id: 'local', name: 'Local', email: 'local@localhost', role: 'admin' }, setup: false, local: true });
  }
  if (path.startsWith('/api/auth/')) return send(res, 404, { error: 'Sin cuentas en local' });
  // Storage protocol used by the browser engine: read the file, append a revision, or replace it.
  if (method === 'GET' && path === '/api/store') {
    const { db, token } = await store.read();
    return send(res, 200, { token, db: db.spaces.length ? db : null });
  }
  if (method === 'POST' && (path === '/api/store/append' || path === '/api/store/put')) {
    const input = JSON.parse(await body(req) || '{}');
    const { token } = await store.transact(input.token, (db) => {
      if (path.endsWith('/put')) return decode(JSON.stringify(input.db));
      const b = db.spaces.find((x) => x.id === input.spaceId);
      if (!b) throw new RuleError('Espacio inexistente');
      const r = input.revision;
      // The new revision must sit on the heads the client read; anything else is a stale write.
      if (JSON.stringify([...r.parents].sort()) !== JSON.stringify([...b.heads].sort())) throw new StaleError('stale');
      const next = structuredClone(db);
      const nb = next.spaces.find((x) => x.id === input.spaceId)!;
      nb.revisions.push(r);
      nb.heads = [r.id];
      return decode(encode(next));
    });
    return send(res, 200, { token });
  }
  if (method === 'GET' && path === '/api/export') {
    const { db } = await store.read();
    res.writeHead(200, {
      'content-type': 'application/json',
      'content-disposition': `attachment; filename="ade-${new Date().toISOString().slice(0, 10)}.json"`,
    });
    return res.end(encode(db));
  }
  const revision = path.match(/^\/api\/spaces\/([\w-]+)\/revisions\/([\w-]+)$/);
  if (method === 'GET' && revision) {
    const { db } = await store.read();
    const r = db.spaces.find((b) => b.id === revision[1])?.revisions.find((x) => x.id === revision[2]);
    return r ? send(res, 200, r) : send(res, 404, { error: 'Revisión inexistente' });
  }
  if (method !== 'POST') return send(res, 404, { error: 'not found' });

  if (path === '/api/import') {
    const incoming = decode(await body(req));
    const { db, token } = await store.transact(undefined, (local) => merge(local, incoming));
    return send(res, 200, summary(db, token));
  }
  const input = JSON.parse(await body(req, 50_000_000) || '{}');
  const who = author(req);
  let change: ((db: Database) => Database) | undefined;
  const match = path.match(/^\/api\/spaces\/([\w-]+)\/(edit|restore)$/);
  if (path === '/api/spaces') {
    change = (db) => create(db, String(input.name ?? ''), who, input.timeZone || localZone(), input.label || 'Crear espacio');
  } else if (match?.[2] === 'edit') {
    change = (db) => execute(db, match[1], input.edit as Edit, String(input.label ?? 'Cambio').slice(0, 240), who);
  } else if (match?.[2] === 'restore') {
    change = (db) => restore(db, match[1], String(input.revision), who, input.label ? String(input.label).slice(0, 240) : undefined);
  }
  if (!change) return send(res, 404, { error: 'not found' });
  const { db, token } = await store.transact(input.token, change);
  return send(res, 200, summary(db, token));
}

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json',
};

async function file(res: ServerResponse, path: string) {
  const target = normalize(join(staticRoot, path));
  const inside = target.startsWith(staticRoot);
  try {
    if (inside && (await stat(target)).isFile()) {
      res.writeHead(200, {
        'content-type': types[extname(target)] ?? 'application/octet-stream',
        'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
      return res.end(await readFile(target));
    }
  } catch { /* fall through to the app shell */ }
  try {
    res.writeHead(200, { 'content-type': types['.html'], 'cache-control': 'no-cache' });
    res.end(await readFile(join(staticRoot, 'index.html')));
  } catch {
    send(res, 404, 'Run `npm run build` first, or use `npm run dev`.', 'text/plain');
  }
}

createServer(async (req, res) => {
  const path = new URL(req.url ?? '/', 'http://x').pathname;
  try {
    if (path.startsWith('/api/')) return await api(req, res, path);
    return await file(res, path);
  } catch (e) {
    if (e instanceof StaleError) return send(res, 409, { error: 'stale' });
    if (e instanceof RuleError || e instanceof SyntaxError) return send(res, 400, { error: e.message });
    console.error(e);
    return send(res, 500, { error: 'Error interno' });
  }
}).listen(port, host, () => console.log(`Adê web on http://${host}:${port}`));
