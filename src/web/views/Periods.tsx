import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { type Period, newID, today } from '../../core/domain';
import { Page, Presence, motion, rise } from '../motion';
import { Count, Head, Screen, Stat } from '../instrument';
import { useAde, useSpace } from '../state';
import { Drawer, Empty, Field, formatDate, two, useConfirm } from '../ui';

const dayNum = (d: string) => Date.parse(d + 'T00:00:00Z') / 864e5;

export function Periods() {
  const { t, locale } = useAde();
  const space = useSpace();
  const [open, setOpen] = useState<Period | null>(null);
  const blank = (): Period => ({ id: newID(), name: '', start: today(), end: today() });
  const now = today();
  const rows = [...space.periods].sort((a, b) => b.start.localeCompare(a.start));
  const current = rows.find((p) => p.start <= now && p.end >= now);
  const next = [...rows].reverse().find((p) => p.start > now);
  const progress = (p: Period) => Math.min(1, Math.max(0, (dayNum(now) - dayNum(p.start) + 1) / (dayNum(p.end) - dayNum(p.start) + 1)));
  const left = current ? dayNum(current.end) - dayNum(now) : 0;
  const events = (p: Period) => space.events.filter((e) => e.date >= p.start && e.date <= p.end);
  const cols = { '--cols': '34px minmax(0,1fr) 200px 100px 50px', '--cols-sm': '28px minmax(0,1fr) 40px' } as React.CSSProperties;
  return (
    <Page>
      <Head title={t('Períodos', 'Periods')}
        actions={<button className="key go" onClick={() => setOpen(blank())}><Plus />{t('Nuevo período', 'New period')}</button>} />
      <div className="mods">
        <Screen label={current ? `${t('En curso', 'Now')} · ${current.name}` : t('Ningún período en curso', 'No period running')}
          right={current ? `${Math.round(progress(current) * 100)}%` : undefined}
          dots={current ? Array.from({ length: 30 }, (_, j) => (j < Math.round(progress(current) * 30) ? 'S' : '')) : []}
          legend={current ? <><span><b>{formatDate(current.start, locale)}</b> → <b>{formatDate(current.end, locale)}</b></span></> : undefined}>
          {current ? <><Count value={left} pad={3} /><small> {t('días', 'days')}</small></> : '—'}
        </Screen>
        <Stat label={t('Eventos en el período', 'Events in the period')} value={<Count value={current ? events(current).length : 0} />}
          caption={current ? `${events(current).filter((e) => e.status === 'completed').length} ${t('completados', 'completed')}` : t('sin período en curso', 'no period running')} />
        <Stat label={t('Siguiente', 'Next')} value={next ? two(Math.max(0, dayNum(next.start) - dayNum(now))) : '—'} unit={next ? t('días', 'days') : undefined}
          caption={next ? next.name : t('nada programado', 'nothing planned')} />
      </div>
      {rows.length ? (
        <div className="list">
          <div className="lh" style={cols}><span>N.º</span><span>{t('Período', 'Period')}</span><span className="hide-sm">{t('Fechas', 'Dates')}</span><span className="hide-sm">{t('Avance', 'Progress')}</span><span className="right">{t('Ev.', 'Ev.')}</span></div>
          {rows.map((p, i) => (
            <motion.div key={p.id} className="lr click" style={cols} onClick={() => setOpen(p)} {...rise(i)}>
              <span className="no">{two(i + 1)}</span>
              <span className="n">{p.name}{p === current && <span className="mono" style={{ color: 'var(--sig-line)' }}> · {t('EN CURSO', 'NOW')}</span>}</span>
              <span className="when hide-sm">{formatDate(p.start, locale)} – {formatDate(p.end, locale)}</span>
              <span className="meter-dots hide-sm">{Array.from({ length: 10 }, (_, j) => <i key={j} style={j < Math.round(progress(p) * 10) ? { background: p === current ? 'var(--sig)' : 'var(--soft)' } : undefined} />)}</span>
              <span className="mono right">{events(p).length}</span>
            </motion.div>
          ))}
        </div>
      ) : <div className="list"><Empty title={t('SIN PERÍODOS', 'NO PERIODS')} action={<button className="key sm" onClick={() => setOpen(blank())}><Plus />{t('Nuevo período', 'New period')}</button>} /></div>}
      <Presence>{open && <PeriodDrawer key={open.id} initial={open} onClose={() => setOpen(null)} />}</Presence>
    </Page>
  );
}

function PeriodDrawer({ initial, onClose }: { initial: Period; onClose: () => void }) {
  const { t, edit } = useAde();
  const space = useSpace();
  const exists = space.periods.some((p) => p.id === initial.id);
  const [p, setP] = useState(initial);
  const [confirm, ask] = useConfirm();
  return (
    <Drawer
      title={exists ? p.name : t('Nuevo período', 'New period')}
      onClose={onClose}
      footer={<>
        {exists && <button className="key ghost danger" onClick={() => ask({
          title: t('¿Eliminar el período?', 'Delete the period?'), body: t('Los eventos no cambian.', 'Events are not changed.'), action: t('Eliminar', 'Delete'),
          run: async () => { if (await edit({ kind: 'delete', collection: 'periods', id: p.id }, t(`Eliminar período: ${p.name}`, `Delete period: ${p.name}`))) onClose(); },
        })}><Trash2 />{t('Eliminar', 'Delete')}</button>}
        <span className="spacer" />
        <button className="key ghost" onClick={onClose}>{t('Cancelar', 'Cancel')}</button>
        <button className="key go" onClick={async () => {
          if (await edit({ kind: 'period', value: { ...p, name: p.name.trim() } }, exists ? t(`Editar período: ${p.name}`, `Edit period: ${p.name}`) : t(`Crear período: ${p.name}`, `Create period: ${p.name}`))) onClose();
        }}>{t('Guardar', 'Save')}</button>
      </>}
    >
      <Field label={t('Nombre', 'Name')}><input className="input" autoFocus value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></Field>
      <div className="grid2">
        <Field label={t('Inicio', 'Start')}><input className="input" type="date" value={p.start} onChange={(e) => setP({ ...p, start: e.target.value })} /></Field>
        <Field label={t('Fin (incluido)', 'End (inclusive)')}><input className="input" type="date" value={p.end} onChange={(e) => setP({ ...p, end: e.target.value })} /></Field>
      </div>
      {confirm}
    </Drawer>
  );
}
