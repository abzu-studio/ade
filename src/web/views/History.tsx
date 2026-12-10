import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import type { Revision } from '../../core/domain';
import { Page, motion, rise } from '../motion';
import { useAde } from '../state';
import { useConfirm } from '../ui';
import { changes as fetchChanges, revision } from '../engine';
import { type LoggedChange, undoable } from '../../core/sync';
import { Count, Head, Meter, Screen, Stat } from '../instrument';

export function HistoryView() {
  return useAde().storage === 'mysql' ? <ChangeLog /> : <SnapshotHistory />;
}

const ENTITY: Record<string, [string, string]> = {
  space: ['Espacio', 'Space'], people: ['Persona', 'Person'], groups: ['Grupo', 'Group'], memberships: ['Membresía', 'Membership'],
  periods: ['Período', 'Period'], components: ['Componente', 'Component'], categories: ['Categoría', 'Category'],
  events: ['Evento', 'Event'], attendance: ['Asistencia', 'Attendance'], volunteering: ['Voluntariado', 'Volunteering'],
  volunteers: ['Voluntario', 'Volunteer'], templates: ['Plantilla', 'Template'],
};

/** MySQL: the change log, one entry per saved change, each one undoable while nothing touched it since. */
function ChangeLog() {
  const { t, locale, branch, space, undoLogged } = useAde();
  const [confirm, ask] = useConfirm();
  const [list, setList] = useState<LoggedChange[]>([]);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const version = branch?.heads[0];
  const reload = useCallback(async () => {
    if (!branch) return;
    const first = await fetchChanges(branch.id);
    setList(first);
    setMore(first.length === 50);
  }, [branch?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void reload().catch(() => undefined); }, [reload, version]);
  if (!branch || !space) return null;
  const older = async () => {
    const next = await fetchChanges(branch.id, list.at(-1)?.at);
    setList((l) => [...l, ...next]);
    setMore(next.length === 50);
  };
  const when = (s: string) => new Date(s.replace(' ', 'T') + 'Z').toLocaleString(locale === 'es' ? 'es-PR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const name = (r: LoggedChange['rows'][number]) => {
    const v = (r.after ?? r.before) as { name?: unknown } | null;
    return typeof v?.name === 'string' ? v.name : r.id;
  };
  const byAuthor = new Map<string, number>();
  for (const c of list) byAuthor.set(c.author, (byAuthor.get(c.author) ?? 0) + 1);
  const day = new Date().toISOString().slice(0, 10);
  const cols = { '--cols': 'minmax(0,1fr) 110px 170px 120px', '--cols-sm': 'minmax(0,1fr) 120px' } as React.CSSProperties;
  return (
    <Page>
      <Head title={t('Historial', 'History')} />
      <div className="mods">
        <Screen label={t('Cambios', 'Changes')} legend={<><span><b>{byAuthor.size}</b> {t('autores', 'authors')}</span><span><b>{list.filter((c) => c.at.slice(0, 10) === day).length}</b> {t('cambios hoy', 'changes today')}</span></>}>
          <Count value={list.length} pad={3} />{more && <small>+</small>}
        </Screen>
        <Meter label={t('Por autor', 'By author')} rows={[...byAuthor.entries()].sort((a, b) => b[1] - a[1]).map(([n, v]) => ({ key: n, name: n || '—', value: v, max: list.length }))} />
      </div>
      <div className="list">
        <div className="lh" style={cols}><span>{t('Cambio', 'Change')}</span><span className="hide-sm">{t('Autor', 'Author')}</span><span className="hide-sm">{t('Fecha', 'Date')}</span><span /></div>
        {list.map((c, i) => (
          <motion.div key={c.at} className={`lr${open === c.at ? ' sel' : ''}`} style={cols} {...rise(i)}>
            <span style={{ minWidth: 0 }}>
              <div className="n" style={{ fontWeight: 400 }}>{c.label}</div>
              {open === c.at && c.rows.map((r) => (
                <div key={r.entity + r.id} className="cell-sub">{t(...(ENTITY[r.entity] ?? [r.entity, r.entity]))} · {name(r)} · {r.before === null ? '+' : r.after === null ? '−' : '±'}</div>
              ))}
            </span>
            <span className="g hide-sm">{c.author}</span>
            <span className="when hide-sm">{when(c.at)}</span>
            <span className="row" style={{ gap: 2, justifyContent: 'flex-end' }}>
              <button className="key sm ghost" onClick={() => setOpen(open === c.at ? null : c.at)}>{c.rows.length}</button>
              {undoable(space, c) && (
                <button className="key sm ghost" title={t('Deshacer', 'Undo')} onClick={() => ask({
                  title: t('¿Deshacer este cambio?', 'Undo this change?'),
                  body: c.label,
                  action: t('Deshacer', 'Undo'),
                  run: () => void undoLogged(c),
                })}><RotateCcw size={14} /></button>
              )}
            </span>
          </motion.div>
        ))}
      </div>
      {more && <button className="key sm" onClick={() => void older()}>{t('Anteriores', 'Older')}</button>}
      {confirm}
    </Page>
  );
}

function SnapshotHistory() {
  const { t, locale, branch, restoreRevision } = useAde();
  const [confirm, ask] = useConfirm();
  const [preview, setPreview] = useState<Revision | null>(null);
  if (!branch) return null;
  const revisions = [...branch.revisions].reverse();
  const last = revisions[0];
  const byAuthor = new Map<string, number>();
  for (const r of branch.revisions) byAuthor.set(r.author, (byAuthor.get(r.author) ?? 0) + 1);
  const authors = [...byAuthor.entries()].sort((a, b) => b[1] - a[1]);
  const day = new Date().toISOString().slice(0, 10);
  const today = branch.revisions.filter((r) => r.timestamp.slice(0, 10) === day).length;
  const cols = { '--cols': '44px minmax(0,1fr) 110px 170px 84px', '--cols-sm': '36px minmax(0,1fr) 84px' } as React.CSSProperties;
  const when = (s: string) => new Date(s).toLocaleString(locale === 'es' ? 'es-PR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const counts = (r: Revision) => `${r.data.people.length} ${t('personas', 'people')} · ${r.data.events.length} ${t('eventos', 'events')} · ${r.data.attendance.length} ${t('marcas', 'marks')}`;
  const load = (id: string) => setPreview(revision(branch.id, id));

  return (
    <Page>
      <Head title={t('Historial', 'History')} />
      <div className="mods">
        <Screen label={t('Revisiones · últimas 30', 'Revisions · last 30')} right={branch.conflicted ? t('CONFLICTO', 'CONFLICT') : t('AL DÍA', 'IN SYNC')}
          dots={branch.revisions.slice(-30).map((r) => (branch.heads.includes(r.id) ? (branch.conflicted ? 'A' : 'S') : 'P'))}
          legend={<><span><b>{authors.length}</b> {t('autores', 'authors')}</span><span><b>{today}</b> {t('cambios hoy', 'changes today')}</span></>}>
          <Count value={branch.revisions.length} pad={3} /><small> {t('cambios', 'changes')}</small>
        </Screen>
        <Meter label={t('Por autor', 'By author')} rows={authors.map(([name, n]) => ({ key: name, name, value: n, max: branch.revisions.length }))} />
        <Stat label={t('Último cambio', 'Last change')} value={<span style={{ fontSize: 30 }}>{last ? new Date(last.timestamp).toLocaleTimeString(locale === 'es' ? 'es-PR' : 'en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '—'}</span>}
          caption={last ? `${last.label} · ${last.author}` : undefined} />
      </div>

      {branch.conflicted && (
        <div className="mod" style={{ borderColor: 'var(--A)' }}>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <AlertTriangle size={18} color="var(--absent)" />
            <div style={{ flex: 1 }}>
              <div className="cell-title">{t('Hay versiones en conflicto', 'There are conflicting versions')}</div>
              <div className="muted">{t('Una importación trajo cambios hechos en paralelo. Elige la versión que se queda; la otra sigue en el historial.', 'An import brought changes made in parallel. Choose the version to keep; the other stays in the history.')}</div>
              <div className="list" style={{ marginTop: 12 }}>
                {branch.heads.map((h) => {
                  const r = branch.revisions.find((x) => x.id === h)!;
                  return (
                    <div className="list-row" key={h}>
                      <div className="grow"><div>{r.label}</div><div className="cell-sub">{r.author} · {when(r.timestamp)}</div></div>
                      <button className="key sm" onClick={() => load(h)}>{t('Ver', 'View')}</button>
                      <button className="key sm primary" onClick={() => void restoreRevision(h, t('Resolver conflicto conservando historial', 'Resolve conflict and keep history'))}>{t('Quedarme con esta', 'Keep this one')}</button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="list">
        <div className="lh" style={cols}><span>N.º</span><span>{t('Cambio', 'Change')}</span><span className="hide-sm">{t('Autor', 'Author')}</span><span className="hide-sm">{t('Fecha', 'Date')}</span><span /></div>
        {revisions.map((r, i) => (
          <motion.div key={r.id} className={`lr${preview?.id === r.id ? ' sel' : ''}`} style={cols} {...rise(i)}>
            <span className="no">{String(revisions.length - i).padStart(3, '0')}</span>
            <span style={{ minWidth: 0 }}>
              <div className="n" style={{ fontWeight: 400 }}>{branch.heads.includes(r.id) && <span className="led lit" style={{ '--c': branch.conflicted ? 'var(--A)' : 'var(--sig)', marginRight: 8, verticalAlign: 2 } as React.CSSProperties} />}{r.label}</div>
            </span>
            <span className="g hide-sm">{r.author}</span>
            <span className="when hide-sm">{when(r.timestamp)}</span>
            <span className="row" style={{ gap: 2, justifyContent: 'flex-end' }}>
              <button className="key sm ghost" onClick={() => load(r.id)}>{t('Ver', 'View')}</button>
              {(i > 0 || branch.conflicted) && !branch.heads.includes(r.id) && (
                <button className="key sm ghost" title={t('Restaurar', 'Restore')} onClick={() => ask({
                  title: t('¿Restaurar esta revisión?', 'Restore this revision?'),
                  body: t('El espacio vuelve a como estaba. El estado actual queda en el historial.', 'The space returns to how it was. The current state stays in the history.'),
                  action: t('Restaurar', 'Restore'),
                  run: () => void restoreRevision(r.id, t('Restaurar: ', 'Restore: ') + r.label.slice(0, 225)),
                })}><RotateCcw size={14} /></button>
              )}
            </span>
          </motion.div>
        ))}
      </div>
      {preview && (
        <div className="mod" style={{ position: 'sticky', bottom: 16, boxShadow: 'var(--shadow)' }}>
          <div className="lbl"><span>{t('Revisión', 'Revision')} · {preview.author} · {when(preview.timestamp)}</span><button className="link" onClick={() => setPreview(null)}>{t('Cerrar', 'Close')} ✕</button></div>
          <div className="n">{preview.label}</div>
          <div className="when">{preview.data.name} · {counts(preview)}</div>
        </div>
      )}
      {confirm}
    </Page>
  );
}
