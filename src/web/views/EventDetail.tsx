import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Copy, MessageSquare, Pencil, Plus, Trash2, UserPlus, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { AnimatePresence } from 'motion/react';
import {
  type Activity, type AttendanceStatus,
  canRecord, newID, nextEventStatus,
} from '../../core/domain';
import { aggregate, isMember } from '../../core/rules';
import { Page, Presence, ease, motion, rise, spring } from '../motion';
import { useAde, useRoute, useSpace } from '../state';
import {
  DotBar, Drawer, Empty, Field, Ring, ScreenLegend, ScreenPercent, SearchBox, StatusPill,
  byName, matches, metaDate, two, useConfirm, useLabels,
} from '../ui';
import { EventDrawer } from './Events';

const CODE: Record<AttendanceStatus, string> = { present: 'P', absent: 'A', excused: 'E', pending: 'X' };
const BY_KEY: Record<string, AttendanceStatus> = { p: 'present', a: 'absent', e: 'excused', x: 'pending' };
const TONE: Record<AttendanceStatus, string> = { present: 'var(--P)', absent: 'var(--A)', excused: 'var(--E)', pending: 'var(--X)' };

/** Writes one attendance mark; pressing the lit key again returns the person to pending. */
function useMark(event: Activity) {
  const { edit } = useAde();
  const space = useSpace();
  const labels = useLabels();
  return (pid: string, status: AttendanceStatus, toggle = true) => {
    const existing = space.attendance.find((a) => a.eventId === event.id && a.personId === pid);
    const next = toggle && existing?.status === status ? 'pending' : status;
    if (existing && existing.status === next) return;
    if (!existing && next === 'pending') return;
    const name = space.people.find((p) => p.id === pid)?.name ?? '';
    void edit({ kind: 'attendance', value: { id: existing?.id ?? newID(), eventId: event.id, personId: pid, status: next, notes: existing?.notes ?? '' } },
      `${labels.attendance(next)}: ${name}`, true);
  };
}

export function EventDetail({ id, tab }: { id: string; tab?: string }) {
  const { t, locale, edit } = useAde();
  const space = useSpace();
  const [, go] = useRoute();
  const labels = useLabels();
  const [editing, setEditing] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [rolling, setRolling] = useState(tab === 'roll');
  const [message, setMessage] = useState<string | null>(null);
  const [flash, setFlash] = useState(0);
  const [confirm, ask] = useConfirm();
  const event = space.events.find((e) => e.id === id);
  const total = useMemo(() => (event ? aggregate(space, { eventId: event.id }) : null), [space, event]);

  const primary = event ? nextEventStatus[event.status].find((s) => s === 'completed' || s === 'scheduled') : undefined;
  const changeStatus = async (s: Activity['status']) => {
    if (!event) return;
    const ok = await edit({ kind: 'eventStatus', id: event.id, status: s }, `${labels.eventAction(s)}: ${event.name}`);
    if (ok && s === 'completed') {
      // The screen spells the result, then settles back on the figure.
      const words = [t('HECHO', 'DONE'), `${event.date.slice(8)}·${event.date.slice(5, 7)}`];
      setFlash((n) => n + 1);
      words.forEach((w, i) => window.setTimeout(() => setMessage(w), i * 700));
      window.setTimeout(() => setMessage(null), words.length * 700 + 200);
    }
  };
  const askStatus = (s: Activity['status']) => {
    if (s === 'cancelled') {
      ask({ title: t('¿Cancelar el evento?', 'Cancel the event?'), body: t('Deja de contar para la asistencia. Puedes volver a programarlo.', 'It stops counting for attendance. You can schedule it again.'), action: t('Cancelar evento', 'Cancel event'), run: () => void changeStatus(s) });
    } else void changeStatus(s);
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!event || rolling) return;
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && primary) { e.preventDefault(); askStatus(primary); }
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select')) return;
      if (!e.metaKey && !e.ctrlKey && e.key.toLowerCase() === 'l' && canRecord(event) && event.participantIds.length) { e.preventDefault(); setRolling(true); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  if (!event || !total) {
    return <Page><Empty title={t('Evento no encontrado', 'Event not found')} action={<button className="key sm" onClick={() => go('events')}>{t('Volver', 'Back')}</button>} /></Page>;
  }
  const current = tab === 'details' ? tab : 'attendance';
  const component = space.components.find((c) => c.id === event.componentId)?.name ?? '';
  const category = space.categories.find((c) => c.id === event.categoryId)?.name;
  const marked = total.present + total.absent + total.excused;
  const roster = event.participantIds.length;
  const recordable = canRecord(event);

  const tabs: [string, string, string][] = [
    ['attendance', t('Asistencia', 'Attendance'), String(roster)],
    ['details', t('Detalles', 'Details'), ''],
  ];

  return (
    <Page>
      <div className="crumb">
        <button onClick={() => go('events')}>{t('Eventos', 'Events')} / {component}</button>
        <StatusPill status={event.status} />
      </div>
      <div className="title">
        <div>
          <h1>{event.name}</h1>
          <div className="meta">{metaDate(event.date, locale)} · {event.time}{category ? ` · ${category}` : ''} · {roster} {t('en lista', 'on roster')}{!event.countsForAttendance && ` · ${t('no cuenta', 'does not count')}`}</div>
        </div>
      </div>

      <div className="mods">
        <div className="mod scr">
          <div className="lbl"><span>{t('Asistencia', 'Attendance')} · P/(P+A)</span><span>{total.present}/{total.present + total.absent}</span></div>
          <ScreenPercent p={total} message={message} />
          <DotBar p={total} flash={flash} />
          <ScreenLegend p={total} />
        </div>
        <div className="mod">
          <div className="lbl"><span>{t('Marcados', 'Marked')}</span></div>
          <Ring value={marked} total={roster} label={t('marcados en la lista', 'marked on the roster')} />
        </div>
        <div className="mod acts">
          <div className="lbl"><span>{t('Acciones', 'Actions')}</span></div>
          {primary && <button className="key go" onClick={() => askStatus(primary)}>{labels.eventAction(primary)} <kbd>⌘↵</kbd></button>}
          <button className="key" disabled={!recordable || roster === 0} onClick={() => setRolling(true)}>{t('Pasar lista', 'Roll call')} <kbd>L</kbd></button>
          {nextEventStatus[event.status].filter((s) => s !== primary).map((s) => (
            <button key={s} className="key ghost sm" onClick={() => askStatus(s)}>{labels.eventAction(s)}</button>
          ))}
        </div>
      </div>

      <div className="tabs">
        {tabs.map(([key, label, count]) => (
          <button key={key} className={current === key ? 'on' : ''} onClick={() => go(key === 'attendance' ? `events/${id}` : `events/${id}/${key}`)}>
            {current === key && <motion.span layoutId="tab-knob" className="knob" transition={spring} />}
            <span>{label}{count && <span className="count">{count}</span>}</span>
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={current} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0, transitionEnd: { transform: 'none' } }} exit={{ opacity: 0 }} transition={{ duration: 0.2, ease }}>
          {current === 'attendance' && <AttendanceTab event={event} paused={rolling} />}
          {current === 'details' && (
            <div className="stack">
              <div className="list">
                {([
                  [t('Fecha', 'Date'), `${metaDate(event.date, locale)} · ${event.time}`],
                  [t('Componente', 'Component'), [component, category].filter(Boolean).join(' · ')],
                  [t('Capacidad', 'Capacity'), `${roster} / ${event.capacity}`],
                  [t('Asistencia', 'Attendance'), event.countsForAttendance ? t('Cuenta', 'Counts') : t('No cuenta', 'Does not count')],
                  [t('Notas', 'Notes'), event.notes || '—'],
                ] as const).map(([k, v]) => (
                  <div key={k} className="lr" style={{ '--cols': '140px minmax(0,1fr)', '--cols-sm': '96px minmax(0,1fr)' } as React.CSSProperties}>
                    <span className="lbl">{k}</span><span style={{ whiteSpace: 'pre-wrap' }}>{v}</span>
                  </div>
                ))}
              </div>
              <div className="row">
                <button className="key" disabled={event.status === 'cancelled'} onClick={() => setEditing(true)}><Pencil />{t('Editar', 'Edit')}</button>
                <button className="key" onClick={() => setDuplicating(true)}><Copy />{t('Duplicar', 'Duplicate')}</button>
                {event.status === 'draft' && <button className="key ghost danger" onClick={() => ask({
                  title: t('¿Eliminar el borrador?', 'Delete the draft?'), body: t('Se borra también su lista.', 'Its roster is deleted too.'), action: t('Eliminar', 'Delete'),
                  run: async () => { if (await edit({ kind: 'delete', collection: 'events', id: event.id }, t(`Eliminar evento: ${event.name}`, `Delete event: ${event.name}`))) go('events'); },
                })}><Trash2 />{t('Eliminar', 'Delete')}</button>}
              </div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
      <Presence>{editing && <EventDrawer key="EventDrawer" initial={event} onClose={() => setEditing(false)} />}</Presence>
      <Presence>{duplicating && <DuplicateDrawer key="DuplicateDrawer" event={event} onClose={() => setDuplicating(false)} />}</Presence>
      <Presence>{rolling && <RollCall key="roll" event={event} onClose={() => { setRolling(false); if (tab === 'roll') go(`events/${id}`); }} />}</Presence>
      {confirm}
    </Page>
  );
}

function DuplicateDrawer({ event, onClose }: { event: Activity; onClose: () => void }) {
  const { t, edit } = useAde();
  const [, go] = useRoute();
  const [date, setDate] = useState(event.date);
  return (
    <Drawer title={t('Duplicar evento', 'Duplicate event')} onClose={onClose}
      footer={<><span className="spacer" /><button className="key ghost" onClick={onClose}>{t('Cancelar', 'Cancel')}</button><button className="key go" onClick={async () => {
        const id = newID();
        if (await edit({ kind: 'duplicate', eventId: event.id, id, date }, t(`Duplicar evento: ${event.name}`, `Duplicate event: ${event.name}`))) { onClose(); go(`events/${id}/details`); }
      }}>{t('Duplicar', 'Duplicate')}</button></>}>
      <div className="soft">{t('La copia es un borrador con los mismos datos, sin lista ni asistencia.', 'The copy is a draft with the same details and no roster or attendance.')}</div>
      <Field label={t('Fecha de la copia', 'Date of the copy')}><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
    </Drawer>
  );
}

const groupsOn = (space: ReturnType<typeof useSpace>, pid: string, day: string) =>
  space.groups.filter((g) => isMember(space, pid, g.id, day)).map((g) => g.name).join(', ');

function AttendanceTab({ event, paused }: { event: Activity; paused: boolean }) {
  const { t, edit } = useAde();
  const space = useSpace();
  const labels = useLabels();
  const mark = useMark(event);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [adding, setAdding] = useState(false);
  const [noting, setNoting] = useState<string | null>(null);
  const [blink, setBlink] = useState<string | null>(null);
  const recordable = canRecord(event);
  const order = useMemo(() => event.participantIds.map((id) => space.people.find((p) => p.id === id)!).filter(Boolean).sort(byName), [event, space]);
  const roster = order.filter((p) => matches(p.name, query));
  const rec = (pid: string) => space.attendance.find((a) => a.eventId === event.id && a.personId === pid);
  const rows = useRef<HTMLDivElement>(null);

  const press = (pid: string, s: AttendanceStatus) => {
    mark(pid, s);
    setBlink(null);
    requestAnimationFrame(() => setBlink(pid));
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || noting || adding || paused) return;
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select')) return;
      const k = e.key.toLowerCase();
      if (k === 'arrowdown' || k === 'j') { e.preventDefault(); setCursor((c) => Math.min(c + 1, roster.length - 1)); }
      else if (k === 'arrowup' || k === 'k') { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
      else if (BY_KEY[k] && recordable && roster[cursor]) {
        e.preventDefault();
        press(roster[cursor].id, BY_KEY[k]);
        setCursor((c) => Math.min(c + 1, roster.length - 1));
      } else if (k === 'n' && roster[cursor] && recordable) { e.preventDefault(); setNoting(roster[cursor].id); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  useEffect(() => { rows.current?.children[cursor + 1]?.scrollIntoView({ block: 'nearest' }); }, [cursor]);

  const removable = (pid: string) => {
    const r = rec(pid);
    return event.status !== 'cancelled' && (!r || (r.status === 'pending' && r.notes === ''));
  };

  return (
    <div className="stack">
      <div className="toolbar">
        <SearchBox value={query} onChange={setQuery} placeholder={t('Filtrar la lista', 'Filter the roster')} />
        <button className="key" disabled={event.status === 'cancelled'} onClick={() => setAdding(true)}><UserPlus />{t('Añadir personas', 'Add people')}</button>
      </div>
      {!recordable && event.participantIds.length > 0 && (
        <div className="mono soft">{event.status === 'draft' ? t('PROGRAMA EL EVENTO PARA MARCAR ASISTENCIA', 'SCHEDULE THE EVENT TO MARK ATTENDANCE') : t('EVENTO CANCELADO', 'EVENT CANCELLED')}</div>
      )}
      {roster.length ? (
        <div className="list" ref={rows}>
          <div className="lh att-grid"><span>N.º</span><span>{t('Persona', 'Person')}</span><span className="hide-sm">{t('Grupo', 'Group')}</span><span>{t('Estado', 'Status')}</span></div>
          {roster.map((p, i) => {
            const r = rec(p.id);
            const status = r?.status ?? 'pending';
            return (
              <motion.div key={p.id} {...rise(i)}
                className={`lr att-grid${i === cursor ? ' sel' : ''}${blink === p.id ? ' blink' : ''}${status !== 'pending' ? ' lit' : ''}`} style={{ '--c': TONE[status], '--strip': status === 'pending' ? 'var(--sig)' : TONE[status] } as React.CSSProperties}
                onClick={() => setCursor(i)}>
                <span className="no">{two(order.indexOf(p) + 1)}</span>
                <span style={{ minWidth: 0 }}><div className="n">{p.name}</div>{r?.notes && <div className="g">{r.notes}</div>}</span>
                <span className="g hide-sm">{groupsOn(space, p.id, event.date) || '—'}</span>
                <span className="row" style={{ gap: 4 }}>
                  <div className="seg">
                    {(['present', 'absent', 'excused'] as const).map((s) => (
                      <button key={s} className={status === s ? 'on' : ''} disabled={!recordable} style={{ '--k': TONE[s] } as React.CSSProperties}
                        aria-label={`${p.name}: ${labels.attendance(s)}`} aria-pressed={status === s}
                        onClick={(e) => { e.stopPropagation(); press(p.id, s); }}>
                        {status === s && <motion.span layoutId={`knob-${p.id}`} className="knob" transition={spring} />}
                        <span className="led" /><span>{CODE[s]}</span>
                      </button>
                    ))}
                  </div>
                  <button className="key icon ghost hide-sm" disabled={!recordable} title={t('Nota (N)', 'Note (N)')} onClick={(e) => { e.stopPropagation(); setNoting(p.id); }}><MessageSquare /></button>
                  <button className="key icon ghost hide-sm" disabled={!removable(p.id)} title={t('Quitar de la lista', 'Remove from roster')} onClick={(e) => {
                    e.stopPropagation();
                    void edit({ kind: 'event', value: { ...event, participantIds: event.participantIds.filter((x) => x !== p.id) } }, t(`Quitar de la lista: ${p.name}`, `Remove from roster: ${p.name}`));
                  }}><X /></button>
                </span>
              </motion.div>
            );
          })}
          <AttendanceFoot event={event} />
        </div>
      ) : (
        <div className="list"><Empty title={query ? t('SIN RESULTADOS', 'NO RESULTS') : t('LISTA VACÍA', 'EMPTY')}
          action={!query && event.status !== 'cancelled' && <button className="key sm" onClick={() => setAdding(true)}><UserPlus />{t('Añadir personas', 'Add people')}</button>} /></div>
      )}
      <Presence>{adding && <AddPeople key="AddPeople" event={event} onClose={() => setAdding(false)} />}</Presence>
      <Presence>{noting && <NoteDrawer key="NoteDrawer" event={event} personId={noting} onClose={() => setNoting(null)} />}</Presence>
    </div>
  );
}

/** Readout under the roster: how far the marking has got, in the order P · A · E · X. */
function AttendanceFoot({ event }: { event: Activity }) {
  const { t } = useAde();
  const space = useSpace();
  const p = aggregate(space, { eventId: event.id });
  const total = event.participantIds.length || 1;
  const w = (n: number) => `${(n / total) * 100}%`;
  return (
    <div className="lfoot">
      <span><b>{p.present + p.absent + p.excused}</b>/{event.participantIds.length} {t('marcados', 'marked')}</span>
      <span className="stack-bar">
        <i style={{ width: w(p.present), background: 'var(--P)' }} />
        <i style={{ width: w(p.absent), background: 'var(--A)' }} />
        <i style={{ width: w(p.excused), background: 'var(--E)' }} />
      </span>
      <span>P <b>{p.present}</b> · A <b>{p.absent}</b> · E <b>{p.excused}</b> · X <b>{p.pending}</b></span>
    </div>
  );
}

/** One person at a time, sized for a phone at the door: screen on top, name in the middle, keys under the thumb. */
function RollCall({ event, onClose }: { event: Activity; onClose: () => void }) {
  const { t } = useAde();
  const space = useSpace();
  const labels = useLabels();
  const mark = useMark(event);
  const people = useMemo(() => event.participantIds.map((id) => space.people.find((p) => p.id === id)!).filter(Boolean).sort(byName), [event, space]);
  const status = (pid: string) => space.attendance.find((a) => a.eventId === event.id && a.personId === pid)?.status ?? 'pending';
  const [cur, setCur] = useState(() => Math.max(0, people.findIndex((p) => status(p.id) === 'pending')));
  const [hit, setHit] = useState<AttendanceStatus | null>(null);
  const [dir, setDir] = useState(1);
  const total = aggregate(space, { eventId: event.id });
  const d = total.present + total.absent;
  const p = people[cur];

  // The last six marks this person has on earlier events, oldest first.
  const history = useMemo(() => {
    if (!p) return [];
    return space.events
      .filter((e) => e.id !== event.id && e.participantIds.includes(p.id) && canRecord(e) && e.date <= event.date)
      .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).slice(-6)
      .map((e) => space.attendance.find((a) => a.eventId === e.id && a.personId === p.id)?.status ?? 'pending');
  }, [space, event, p]);

  const move = (step: number) => { setDir(step); setCur((c) => Math.max(0, Math.min(people.length - 1, c + step))); };
  const press = (s: AttendanceStatus) => {
    if (!p) return;
    mark(p.id, s, false);
    setHit(s);
    window.setTimeout(() => setHit(null), 180);
    window.setTimeout(() => { if (cur < people.length - 1) move(1); }, 200);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'escape') onClose();
      else if (k === 'arrowright') move(1);
      else if (k === 'arrowleft') move(-1);
      else if (BY_KEY[k] && k !== 'x') { e.preventDefault(); press(BY_KEY[k]); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  return createPortal(
    <motion.div className="roll" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }} transition={spring}>
      <div className="roll-in">
        <div className="bar"><button className="link" onClick={onClose}>← {t('Salir', 'Exit')}</button><span>{event.name}</span></div>
        <div className="mod scr">
          <div className="lbl"><span>{t('Pasar lista', 'Roll call')}</span><span>{d ? `${((total.present / d) * 100).toFixed(1)}%` : '—'}</span></div>
          <div className="cnt">{two(cur + 1)}<small>/{two(people.length)}</small></div>
          <div className="dots">
            {Array.from({ length: 30 }, (_, j) => {
              const idx = Math.floor((j * people.length) / 30);
              const s = people[idx] ? status(people[idx].id) : 'pending';
              return <i key={j} className={s === 'pending' ? '' : CODE[s]} style={idx === cur ? { outline: '1px solid rgb(255 255 255 / 0.5)' } : undefined} />;
            })}
          </div>
        </div>
        <AnimatePresence mode="popLayout" initial={false}>
          {p && (
            <motion.div key={p.id} className="who" aria-live="polite"
              initial={{ opacity: 0, x: 24 * dir }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 * dir }} transition={{ duration: 0.22, ease }}>
              <div className="g">{groupsOn(space, p.id, event.date) || '—'} · {labels.attendance(status(p.id))}</div>
              <div className="n">{p.name}</div>
              <div className="h">{history.map((s, i) => <i key={i} style={{ background: TONE[s] }} />)}</div>
            </motion.div>
          )}
        </AnimatePresence>
        <div className="pk">
          {(['present', 'absent', 'excused'] as const).map((s) => (
            <button key={s} className={hit === s ? 'hit' : ''} style={{ '--k': TONE[s] } as React.CSSProperties} onClick={() => press(s)}>
              <span className="led" /><b>{CODE[s]}</b>{labels.attendance(s).toLowerCase()}
            </button>
          ))}
        </div>
        <div className="nav2">
          <button className="key icon" onClick={() => move(-1)} aria-label={t('Anterior', 'Previous')}><ArrowLeft /></button>
          <span>{t('Toca o usa P · A · E', 'Tap or press P · A · E')}</span>
          <button className="key icon" onClick={() => move(1)} aria-label={t('Siguiente', 'Next')}><ArrowRight /></button>
        </div>
      </div>
    </motion.div>,
    document.body,
  );
}

function NoteDrawer({ event, personId, onClose }: { event: Activity; personId: string; onClose: () => void }) {
  const { t, edit } = useAde();
  const space = useSpace();
  const existing = space.attendance.find((a) => a.eventId === event.id && a.personId === personId);
  const name = space.people.find((p) => p.id === personId)?.name ?? '';
  const [notes, setNotes] = useState(existing?.notes ?? '');
  return (
    <Drawer title={`${t('Nota', 'Note')} · ${name}`} onClose={onClose}
      footer={<><span className="spacer" /><button className="key ghost" onClick={onClose}>{t('Cancelar', 'Cancel')}</button><button className="key go" onClick={async () => {
        if (await edit({ kind: 'attendance', value: { id: existing?.id ?? newID(), eventId: event.id, personId, status: existing?.status ?? 'pending', notes } }, t(`Nota de asistencia: ${name}`, `Attendance note: ${name}`))) onClose();
      }}>{t('Guardar', 'Save')}</button></>}>
      <textarea className="textarea" autoFocus style={{ minHeight: 160 }} value={notes} onChange={(e) => setNotes(e.target.value)} />
    </Drawer>
  );
}

function AddPeople({ event, onClose }: { event: Activity; onClose: () => void }) {
  const { t, edit } = useAde();
  const space = useSpace();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const candidates = space.people.filter((p) => p.active && !event.participantIds.includes(p.id) && matches(p.name, query)).sort(byName);
  const room = event.capacity - event.participantIds.length;
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const addGroup = (gid: string) => setPicked((s) => {
    const n = new Set(s);
    for (const p of space.people) if (p.active && !event.participantIds.includes(p.id) && isMember(space, p.id, gid, event.date)) n.add(p.id);
    return n;
  });
  return (
    <Drawer title={t('Añadir a la lista', 'Add to roster')} onClose={onClose}
      footer={<>
        <span className="mono" style={{ color: picked.size > room ? 'var(--A)' : 'var(--soft)' }}>{picked.size}/{room} {t('PLAZAS', 'SEATS')}</span>
        <span className="spacer" />
        <button className="key ghost" onClick={onClose}>{t('Cancelar', 'Cancel')}</button>
        <button className="key go" disabled={picked.size === 0} onClick={async () => {
          if (await edit({ kind: 'event', value: { ...event, participantIds: [...event.participantIds, ...picked] } }, t(`Añadir ${picked.size} a la lista: ${event.name}`, `Add ${picked.size} to roster: ${event.name}`))) onClose();
        }}>{t('Añadir', 'Add')}</button>
      </>}>
      <SearchBox value={query} onChange={setQuery} placeholder={t('Buscar personas activas', 'Search active people')} />
      {space.groups.length > 0 && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
          <span className="lbl">{t('Grupo completo', 'Whole group')}</span>
          {[...space.groups].sort(byName).map((g) => <button key={g.id} className="key sm" onClick={() => addGroup(g.id)}><Plus />{g.name}</button>)}
        </div>
      )}
      <div className="mini">
        {candidates.map((p) => (
          <label key={p.id} className="mini-row check">
            <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} />
            <span className="grow">{p.name}</span>
          </label>
        ))}
        {candidates.length === 0 && <div className="mini-row soft">{t('No hay más personas activas.', 'No more active people.')}</div>}
      </div>
    </Drawer>
  );
}
