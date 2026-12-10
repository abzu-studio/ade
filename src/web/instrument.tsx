// The pieces every section is built from: a header, a black dot-matrix screen, and quiet side modules.
import type { ReactNode } from 'react';
import { useTween } from './ui';

export function Head({ crumb, title, meta, actions }: { crumb?: ReactNode; title: string; meta?: ReactNode; actions?: ReactNode }) {
  return (
    <>
      {crumb && <div className="crumb">{crumb}</div>}
      <div className="title">
        <div><h1>{title}</h1>{meta && <div className="meta">{meta}</div>}</div>
        {actions && <div className="actions">{actions}</div>}
      </div>
    </>
  );
}

/** A number that settles like a display; whole numbers stay whole, padded to two digits. */
export function Count({ value, pad = 2 }: { value: number; pad?: number }) {
  const v = useTween(value);
  return <>{String(Math.round(v)).padStart(pad, '0')}</>;
}

/** Thirty dots; each entry is a class (P, A, E, S) or empty for an unlit dot. */
export function Dots({ lit }: { lit: string[] }) {
  return <div className="dots">{Array.from({ length: 30 }, (_, j) => <i key={j} className={lit[j] ?? ''} />)}</div>;
}

/** Spreads items over thirty dots in order, so a list of any size fills the bar. */
export function spread<T>(items: T[], tone: (item: T) => string): string[] {
  if (items.length === 0) return [];
  if (items.length >= 30) return Array.from({ length: 30 }, (_, j) => tone(items[Math.floor((j * items.length) / 30)]));
  return items.map(tone);
}

export function Screen({ label, right, children, dots, legend, wide }: {
  label: string; right?: ReactNode; children: ReactNode; dots?: string[]; legend?: ReactNode; wide?: boolean;
}) {
  return (
    <div className="mod scr" style={wide ? { gridColumn: '1 / -1' } : undefined}>
      <div className="lbl"><span>{label}</span>{right != null && <span>{right}</span>}</div>
      <div className="big">{children}</div>
      {dots && <Dots lit={dots} />}
      {legend && <div className="legend">{legend}</div>}
    </div>
  );
}

/** A side module: a label, then rows of led · name · count, each with a ten-dot meter. */
export function Meter({ label, rows, empty }: { label: string; rows: { key: string; name: string; value: number; max: number; tone?: string }[]; empty?: string }) {
  return (
    <div className="mod">
      <div className="lbl"><span>{label}</span></div>
      {rows.length === 0 && <div className="rs">{empty}</div>}
      <div className="meter">
        {rows.map((r) => (
          <div key={r.key} className="meter-row">
            <span className="led" style={{ '--c': r.tone ?? 'var(--sig)' } as React.CSSProperties} />
            <span className="meter-name">{r.name}</span>
            <span className="meter-n">{r.value}</span>
            <span className="meter-dots">
              {Array.from({ length: 16 }, (_, j) => <i key={j} style={j < Math.round((r.max ? r.value / r.max : 0) * 16) ? { background: r.tone ?? 'var(--sig)' } : undefined} />)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A side module with one dotted figure and a caption. */
export function Stat({ label, value, unit, caption }: { label: string; value: ReactNode; unit?: string; caption?: ReactNode }) {
  return (
    <div className="mod">
      <div className="lbl"><span>{label}</span></div>
      <div className="stat-v">{value}{unit && <small>{unit}</small>}</div>
      {caption && <div className="rs">{caption}</div>}
    </div>
  );
}

export function Keys({ label, children }: { label: string; children: ReactNode }) {
  return <div className="mod acts"><div className="lbl"><span>{label}</span></div>{children}</div>;
}
