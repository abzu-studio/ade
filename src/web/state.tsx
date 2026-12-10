import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Revision, Space } from '../core/domain';
import type { Edit } from '../core/rules';
import type { LoggedChange } from '../core/sync';
import { explainRule } from './copy';
import * as engine from './engine';

export interface SpaceSummary {
  id: string;
  name: string;
  conflicted: boolean;
  heads: string[];
  revisions: Omit<Revision, 'data'>[];
  space: Space | null;
}
interface Snapshot { token: string; spaces: SpaceSummary[] }
interface Step { before: string; after: string; label: string }
export interface Toast { id: number; text: string; tone: 'info' | 'error'; undo?: boolean }

const read = (key: string, fallback: string) => {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
};
const write = (key: string, value: string) => {
  try { localStorage.setItem(key, value); } catch { /* private mode */ }
};

function useAdeState() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [failure, setFailure] = useState('');
  const [spaceId, setSpaceId] = useState(() => read('ade-space', ''));
  const [author, setAuthorState] = useState(() => read('ade-author', 'Local'));
  const [locale, setLocaleState] = useState<'es' | 'en'>(() => (read('ade-locale', 'es') === 'en' ? 'en' : 'es'));
  const [toasts, setToasts] = useState<Toast[]>([]);
  // Two editions of the same object; the first visit follows the system appearance.
  const [edition, setEditionState] = useState<'blanca' | 'negra'>(() => {
    const saved = read('ade-edition', '');
    if (saved === 'blanca' || saved === 'negra') return saved;
    return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'negra' : 'blanca';
  });
  useEffect(() => { document.documentElement.dataset.ed = edition; }, [edition]);
  const setEdition = (v: 'blanca' | 'negra') => { setEditionState(v); write('ade-edition', v); };
  const [busy, setBusy] = useState(false);
  const undo = useRef(new Map<string, Step[]>());
  const redo = useRef(new Map<string, Step[]>());
  const [, bump] = useState(0);

  // Writes run one at a time, each naming the version the previous one produced,
  // so quick keyboard marking never races itself into a stale write.
  const latest = useRef<Snapshot | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const serial = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const run = queue.current.then(task, task);
    queue.current = run.catch(() => undefined);
    return run;
  }, []);

  const t = useCallback((es: string, en: string) => (locale === 'es' ? es : en), [locale]);
  const setAuthor = (v: string) => { setAuthorState(v); write('ade-author', v); };
  const setLocale = (v: 'es' | 'en') => { setLocaleState(v); write('ade-locale', v); document.documentElement.lang = v; };
  const openSpace = (id: string) => { setSpaceId(id); write('ade-space', id); };

  const notify = useCallback((text: string, tone: Toast['tone'] = 'info', withUndo = false) => {
    const id = Date.now() + Math.random();
    setToasts((list) => [...list.slice(-2), { id, text, tone, undo: withUndo }]);
    setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), tone === 'error' ? 6000 : 4000);
  }, []);

  const load = useCallback(async () => {
    try {
      const value = await engine.load();
      latest.current = value;
      setSnapshot(value);
      setFailure('');
    } catch (e) {
      setFailure(String((e as Error).message));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const spaces = snapshot?.spaces ?? [];
  const branch = spaces.find((s) => s.id === spaceId) ?? spaces[0];
  useEffect(() => {
    if (snapshot && branch && branch.id !== spaceId) openSpace(branch.id);
  }, [snapshot, branch, spaceId]);

  const post = useCallback(async (path: string, payload: Record<string, unknown>): Promise<Snapshot | null> => {
    if (!latest.current) return null;
    setBusy(true);
    try {
      const value = await engine.run(path, payload, author);
      latest.current = value;
      setSnapshot(value);
      return value;
    } catch (e) {
      if (e instanceof engine.Unauthorized) { window.location.reload(); return null; }
      if (e instanceof engine.Stale) await load();
      notify(explainRule((e as Error).message, locale === 'en'), 'error');
      return null;
    } finally {
      setBusy(false);
    }
  }, [author, locale, load, notify]);

  const edit = useCallback((change: Edit, label: string, quiet = false): Promise<boolean> => serial(async () => {
    const id = branch?.id;
    const now = latest.current?.spaces.find((s) => s.id === id);
    if (!id || !now || now.conflicted) {
      notify(explainRule('Resuelve el conflicto en Historial antes de editar.', locale === 'en'), 'error');
      return false;
    }
    const before = now.heads[0];
    const next = await post(`/api/spaces/${id}/edit`, { edit: change, label });
    if (!next) return false;
    const after = next.spaces.find((s) => s.id === id)!.heads[0];
    undo.current.set(id, [...(undo.current.get(id) ?? []), { before, after, label }]);
    redo.current.set(id, []);
    bump((n) => n + 1);
    if (!quiet) notify(label, 'info', true);
    return true;
  }), [branch, post, notify, locale, serial]);

  const travel = useCallback((backward: boolean) => serial(async () => {
    if (!branch) return;
    const from = backward ? undo.current : redo.current;
    const to = backward ? redo.current : undo.current;
    const steps = from.get(branch.id) ?? [];
    const step = steps.at(-1);
    if (!step) return;
    const label = (backward ? t('Deshacer: ', 'Undo: ') : t('Rehacer: ', 'Redo: ')) + step.label.slice(0, 225);
    const next = await post(`/api/spaces/${branch.id}/restore`, { revision: backward ? step.before : step.after, label });
    if (!next) return;
    from.set(branch.id, steps.slice(0, -1));
    to.set(branch.id, [...(to.get(branch.id) ?? []), step]);
    bump((n) => n + 1);
    notify(label);
  }), [branch, post, t, notify, serial]);

  const restoreRevision = useCallback((revision: string, label?: string) => serial(async () => {
    if (!branch) return false;
    const ok = await post(`/api/spaces/${branch.id}/restore`, { revision, label });
    undo.current.set(branch.id, []);
    redo.current.set(branch.id, []);
    bump((n) => n + 1);
    return Boolean(ok);
  }), [branch, post, serial]);

  /** MySQL: takes back one saved change from the log. */
  const undoLogged = useCallback((change: LoggedChange) => serial(async () => {
    if (!branch) return false;
    setBusy(true);
    try {
      const value = await engine.undoChange(branch.id, change, t('Deshacer: ', 'Undo: ') + change.label.slice(0, 225), author);
      latest.current = value;
      setSnapshot(value);
      undo.current.set(branch.id, []);
      redo.current.set(branch.id, []);
      return true;
    } catch (e) {
      if (e instanceof engine.Stale) await load();
      notify(explainRule((e as Error).message, locale === 'en'), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  }), [branch, author, t, locale, notify, load, serial]);

  const cutover = useCallback(() => serial(async () => {
    setBusy(true);
    try {
      const value = await engine.cutover();
      latest.current = value;
      setSnapshot(value);
      undo.current.clear();
      redo.current.clear();
      return true;
    } catch (e) {
      if (e instanceof engine.Stale) await load();
      notify(explainRule((e as Error).message, locale === 'en'), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  }), [locale, notify, load, serial]);

  const createSpace = useCallback((name: string, timeZone: string) => serial(async () => {
    const before = new Set((latest.current?.spaces ?? []).map((s) => s.id));
    const next = await post('/api/spaces', { name, timeZone, label: t('Crear espacio', 'Create space') });
    const added = next?.spaces.find((s) => !before.has(s.id));
    if (added) openSpace(added.id);
    return Boolean(added);
  }), [post, t, serial]);

  const importFile = useCallback((text: string) => serial(async () => {
    try {
      const value = await engine.importText(text);
      latest.current = value;
      setSnapshot(value);
      undo.current.clear();
      redo.current.clear();
      return true;
    } catch (e) {
      if (e instanceof engine.Stale) await load();
      notify(explainRule((e as Error).message, locale === 'en'), 'error');
      return false;
    }
  }), [locale, notify, load, serial]);

  return {
    loaded: snapshot !== null, failure, spaces, branch, space: branch?.space ?? null, busy,
    author, setAuthor, locale, setLocale, edition, setEdition, t, openSpace, edit, createSpace, importFile, restoreRevision, undoLogged, cutover, storage: engine.storage(),
    undo: () => travel(true), redo: () => travel(false),
    canUndo: Boolean(branch && (undo.current.get(branch.id) ?? []).length),
    canRedo: Boolean(branch && (redo.current.get(branch.id) ?? []).length),
    toasts, notify, dismiss: (id: number) => setToasts((l) => l.filter((x) => x.id !== id)),
    explain: (e: unknown) => explainRule(e instanceof Error ? e.message : String(e), locale === 'en'),
  };
}

export type Ade = ReturnType<typeof useAdeState>;
const Context = createContext<Ade | null>(null);
export function AdeProvider({ children }: { children: ReactNode }) {
  const value = useAdeState();
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useAde(): Ade {
  const v = useContext(Context);
  if (!v) throw new Error('AdeProvider missing');
  return v;
}
/** The current space, for views that only render once one exists. */
export function useSpace(): Space {
  const { space } = useAde();
  if (!space) throw new Error('no space');
  return space;
}

// Hash routes: #/people, #/events/<id>/attendance
export function useRoute(): [string[], (path: string) => void] {
  const parse = () => window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const [parts, setParts] = useState(parse);
  useEffect(() => {
    const on = () => setParts(parse());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  // Navigation is announced first; a transition may take it over and change the hash itself.
  const go = useCallback((path: string) => {
    const announced = window.dispatchEvent(new CustomEvent('ade:go', { detail: path, cancelable: true }));
    if (announced) window.location.hash = '/' + path;
  }, []);
  return useMemo(() => [parts, go], [parts, go]);
}
