// Accounts on the server: who is signed in, the first administrator, and the people with access.
export type Role = 'admin' | 'editor' | 'viewer';
export interface User { id: string; name: string; email: string; role: Role; created?: string | null }

export class AuthError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function call<T>(path: string, body?: object): Promise<T> {
  const res = await fetch(`api/auth/${path}`, body === undefined
    ? { cache: 'no-store', credentials: 'same-origin' }
    : { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'X-Ade': '1' }, body: JSON.stringify(body) });
  const value = await res.json().catch(() => ({}));
  if (!res.ok) throw new AuthError(value.error ?? `HTTP ${res.status}`, res.status);
  return value as T;
}

export const me = () => call<{ user: User | null; setup: boolean }>('me');
export const setup = (name: string, email: string, password: string, code: string) => call<{ user: User }>('setup', { name, email, password, code });
export const login = (email: string, password: string) => call<{ user: User }>('login', { email, password });
export const logout = () => call<{ ok: true }>('logout', {});
export const changePassword = (current: string, next: string) => call<{ ok: true }>('password', { current, next });
export const users = () => call<{ users: User[] }>('users');
export const addUser = (u: { name: string; email: string; role: Role; password: string }) => call<{ users: User[] }>('users', u);
export const updateUser = (id: string, patch: { role?: Role; password?: string }) => call<{ users: User[] }>('users/update', { id, ...patch });
export const removeUser = (id: string) => call<{ users: User[] }>('users/delete', { id });

/** Uniform random integer in [0, n), from the browser's CSPRNG with rejection sampling (no modulo bias). */
function randomBelow(n: number): number {
  const limit = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % n;
}

// Letters and digits without look-alikes (0/O, 1/l/I), so a password read aloud or copied by hand survives.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** A random temporary password: 18 characters from 57 (about 105 bits), in three groups of six. */
export function temporaryPassword(): string {
  const chars = Array.from({ length: 18 }, () => ALPHABET[randomBelow(ALPHABET.length)]).join('');
  return chars.match(/.{6}/g)!.join('-');
}
