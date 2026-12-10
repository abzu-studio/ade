import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Search, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { AttendanceStatus, EventStatus, VolunteerStatus } from '../core/domain';
import { type Participation, formatPercentage } from '../core/rules';
import { useAde } from './state';
import { spring } from './motion';

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Drawer({ title, onClose, children, footer }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return createPortal(
    <>
      <motion.div className="scrim" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
      <motion.aside className="drawer" role="dialog" aria-modal="true"
        initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 28, opacity: 0 }} transition={spring}>
        <div className="drawer-head">
          <h2>{title}</h2>
          <button className="key icon ghost" onClick={onClose} aria-label="Cerrar"><X /></button>
        </div>
        <div className="drawer-body">{children}</div>
        {footer && <div className="drawer-foot">{footer}</div>}
      </motion.aside>
    </>,
    document.body,
  );
}

export function Confirm({ title, body, action, onConfirm, onCancel }: { title: string; body: string; action: string; onConfirm: () => void; onCancel: () => void }) {
  const { t } = useAde();
  return createPortal(
    <>
      <motion.div className="scrim" style={{ zIndex: 30 }} onClick={onCancel} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
      <motion.div className="dialog" role="alertdialog" style={{ x: '-50%' }}
        initial={{ opacity: 0, y: 10, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }} transition={spring}>
        <div className="lbl"><span className="row" style={{ gap: 8 }}><span className="led lit" style={{ '--c': 'var(--sig)' } as React.CSSProperties} />{t('Confirmar', 'Confirm')}</span></div>
        <h3>{title}</h3>
        <div className="soft">{body}</div>
        <div className="actions">
          <button className="key ghost" onClick={onCancel} autoFocus>{t('Cancelar', 'Cancel')}</button>
          <button className="key go" onClick={onConfirm}>{action}</button>
        </div>
      </motion.div>
    </>,
    document.body,
  );
}

/** Ask once before an action that cannot be undone from the screen. */
export function useConfirm() {
  const [ask, setAsk] = useState<null | { title: string; body: string; action: string; run: () => void }>(null);
  const element = (
    <AnimatePresence>
      {ask && <Confirm key="confirm" {...ask} onCancel={() => setAsk(null)} onConfirm={() => { ask.run(); setAsk(null); }} />}
    </AnimatePresence>
  );
  return [element, setAsk] as const;
}

export function Empty({ title, body, action }: { icon?: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="title-e">{title}</div>
      {body && <div>{body}</div>}
      {action}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <div className="hint">{hint}</div>}
    </label>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="search">
      <Search />
      <input className="input" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function useLabels() {
  const { t } = useAde();
  return {
    event: (s: EventStatus) => ({ draft: t('Borrador', 'Draft'), scheduled: t('Programado', 'Scheduled'), completed: t('Completado', 'Completed'), cancelled: t('Cancelado', 'Cancelled') })[s],
    attendance: (s: AttendanceStatus) => ({ present: t('Presente', 'Present'), absent: t('Ausente', 'Absent'), excused: t('Excusado', 'Excused'), pending: t('Pendiente', 'Pending') })[s],
    volunteer: (s: VolunteerStatus) => ({ interested: t('Interesado', 'Interested'), selected: t('Seleccionado', 'Selected'), completed: t('Completado', 'Completed'), declined: t('Declinado', 'Declined'), absent: t('Ausente', 'Absent') })[s],
    eventAction: (s: EventStatus) => ({ draft: t('Volver a borrador', 'Back to draft'), scheduled: t('Programar', 'Schedule'), completed: t('Completar', 'Complete'), cancelled: t('Cancelar evento', 'Cancel event') })[s],
  };
}

export const statusColor: Record<EventStatus, string> = { draft: 'var(--soft)', scheduled: 'var(--sig)', completed: 'var(--P)', cancelled: 'var(--A)' };

export function Led({ color, lit }: { color: string; lit?: boolean }) {
  return <span className={`led${lit ? ' lit' : ''}`} style={{ '--c': color } as React.CSSProperties} />;
}

export function StatusPill({ status, bare }: { status: EventStatus; bare?: boolean }) {
  const labels = useLabels();
  return <span className={`pill${bare ? ' bare' : ''}`}><Led color={statusColor[status]} lit={status === 'scheduled'} />{labels.event(status)}</span>;
}

/** Counts toward a number with a decelerating curve (360 ms), like a display settling. */
export function useTween(target: number, ms = 360): number {
  const [value, setValue] = useState(reduced() ? target : 0);
  const from = useRef(reduced() ? target : 0);
  useEffect(() => {
    if (reduced() || from.current === target) { setValue(target); from.current = target; return; }
    const start = from.current, t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      const v = start + (target - start) * e;
      setValue(v);
      from.current = v;
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}

/** The screen's big figure: P / (P + A), or an em dash with no denominator. */
export function ScreenPercent({ p, message }: { p: Participation; message?: string | null }) {
  const d = p.present + p.absent;
  const v = useTween(d ? (p.present / d) * 100 : 0);
  if (message) return <div className="big msg">{message}</div>;
  return <div className="big">{d ? v.toFixed(1) : '—'}{d ? <small>%</small> : null}</div>;
}

/** Thirty dots, lit in proportion to each mark. Changing `flash` sweeps them orange once. */
export function DotBar({ p, flash = 0 }: { p: Participation; flash?: number }) {
  const total = p.present + p.absent + p.excused + p.pending;
  const seq: string[] = [];
  for (const [k, v] of [['P', p.present], ['A', p.absent], ['E', p.excused]] as const) {
    for (let j = 0; j < Math.round((total ? v / total : 0) * 30); j++) seq.push(k);
  }
  const [sweep, setSweep] = useState(-1);
  useEffect(() => {
    if (!flash || reduced()) return;
    const timers: number[] = [];
    for (let j = 0; j <= 50; j++) timers.push(window.setTimeout(() => setSweep(j), j * 15));
    timers.push(window.setTimeout(() => setSweep(-1), 51 * 15 + 300));
    return () => timers.forEach(clearTimeout);
  }, [flash]);
  return (
    <div className="dots">
      {Array.from({ length: 30 }, (_, j) => <i key={j} className={sweep >= j && sweep - j < 20 ? 'S' : seq[j] ?? ''} />)}
    </div>
  );
}

export function ScreenLegend({ p }: { p: Participation }) {
  const labels = useLabels();
  return (
    <div className="legend">
      {(['present', 'absent', 'excused', 'pending'] as const).map((k) => <span key={k}><b>{p[k]}</b> {labels.attendance(k).toLowerCase()}</span>)}
    </div>
  );
}

/** Forty dots on a 270° arc; they light one by one, 12 ms apart. */
const RING = Array.from({ length: 40 }, (_, i) => {
  const a = ((-135 + (i * 270) / 39) * Math.PI) / 180;
  return { x: 48 + 38 * Math.sin(a), y: 50 - 38 * Math.cos(a) };
});
export function Ring({ value, total, label }: { value: number; total: number; label: string }) {
  const target = total ? Math.round((value / total) * RING.length) : 0;
  const [lit, setLit] = useState(reduced() ? target : 0);
  useEffect(() => {
    if (reduced()) { setLit(target); return; }
    const id = window.setInterval(() => {
      setLit((n) => {
        if (n === target) { clearInterval(id); return n; }
        return n + (target > n ? 1 : -1);
      });
    }, 12);
    return () => clearInterval(id);
  }, [target]);
  return (
    <div className="ring">
      <div className="dial">
        <svg viewBox="0 0 96 96" aria-hidden="true">
          {RING.map((d, j) => <circle key={j} cx={d.x.toFixed(1)} cy={d.y.toFixed(1)} r="2.3" fill={j < lit ? 'var(--sig)' : 'var(--line)'} />)}
        </svg>
        <div className="rv">{value}<small>/{total}</small></div>
      </div>
      <div className="rs">{label}</div>
    </div>
  );
}

/** Flat switch whose pressed key slides under the choice. */
export function Segmented({ id, value, onChange, options }: { id: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div className="seg">
      {options.map(([v, label]) => (
        <button key={v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
          {value === v && <motion.span layoutId={`seg-${id}`} className="knob" transition={spring} />}
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}

export const pct = formatPercentage;

export function formatDate(day: string, locale: string, withWeekday = false): string {
  if (!day) return '';
  const d = new Date(day + 'T12:00:00Z');
  return d.toLocaleDateString(locale === 'es' ? 'es-PR' : 'en-US', {
    timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric', ...(withWeekday ? { weekday: 'short' } : {}),
  });
}
export const metaDate = (day: string, locale: string) => formatDate(day, locale, true).replace(/[.,]/g, '').toUpperCase();

export const two = (n: number) => String(n).padStart(2, '0');
export const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name, 'es');
export const matches = (text: string, query: string) =>
  text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .includes(query.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim());
