import { useMemo } from 'react';
import { Plus } from 'lucide-react';
import { type Activity, today } from '../../core/domain';
import { aggregate } from '../../core/rules';
import { Page, motion, rise } from '../motion';
import { useAde, useRoute, useSpace } from '../state';
import { DotBar, Empty, Led, Ring, ScreenLegend, ScreenPercent, StatusPill, metaDate, pct, statusColor } from '../ui';

// The space as one object: the screen reads the whole season, the next event sits beside it.
export function Overview() {
  const { t, locale } = useAde();
  const space = useSpace();
  const [, go] = useRoute();
  const now = today();
  const total = useMemo(() => aggregate(space), [space]);
  const upcoming = useMemo(
    () => space.events.filter((e) => e.date >= now && e.status !== 'cancelled').sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)),
    [space, now],
  );
  const recent = useMemo(
    () => space.events.filter((e) => e.date < now && e.status !== 'draft').sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)).slice(0, 5),
    [space, now],
  );
  const [next, ...later] = upcoming;
  const component = (e: Activity) => space.components.find((c) => c.id === e.componentId)?.name ?? '';
  const loc = locale === 'es' ? 'es-PR' : 'en-US';
  const cols = { '--cols': '120px minmax(0,1fr) minmax(0,140px) 80px', '--cols-sm': '84px minmax(0,1fr) 56px' } as React.CSSProperties;

  const rows = (list: Activity[], from: number) => (
    <div className="list">
      {list.map((e, i) => (
        <motion.div key={e.id} className="lr click" style={cols} onClick={() => go(`events/${e.id}`)} {...rise(from + i)}>
          <span className="no">{metaDate(e.date, locale).replace(/ \d{4}$/, '')}</span>
          <span className="n">{e.name}</span>
          <span className="g hide-sm"><span className="row" style={{ gap: 6 }}><Led color={statusColor[e.status]} lit={e.status === 'scheduled'} />{component(e)}</span></span>
          <span className="mono right">{e.status === 'draft' ? '—' : pct(aggregate(space, { eventId: e.id }))}</span>
        </motion.div>
      ))}
    </div>
  );

  return (
    <Page>
      <div className="crumb"><span>{new Date().toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase()}</span></div>
      <div className="title"><div><h1>{t('Hoy', 'Today')}</h1></div>
        <div className="actions"><button className="key go" onClick={() => go('events/new')}><Plus />{t('Nuevo evento', 'New event')}</button></div>
      </div>

      <div className="mods">
        <div className="mod scr" style={{ cursor: 'pointer' }} onClick={() => go('participation')} title={t('Ver participación', 'Open participation')}>
          <div className="lbl"><span>{t('Asistencia', 'Attendance')} · P/(P+A)</span><span>{total.present}/{total.present + total.absent}</span></div>
          <ScreenPercent p={total} />
          <DotBar p={total} />
          <ScreenLegend p={total} />
        </div>
        {next ? (
          <div className="mod" style={{ cursor: 'pointer', gridColumn: 'span 2' }} onClick={() => go(`events/${next.id}`)}>
            <div className="lbl"><span>{t('Lo próximo', 'Up next')}</span><StatusPill status={next.status} bare /></div>
            <div className="row" style={{ alignItems: 'flex-end', gap: 16, flex: 1 }}>
              <div className="next-day">{next.date.slice(8)}</div>
              <div style={{ minWidth: 0, paddingBottom: 4 }}>
                <div style={{ fontSize: 22, fontWeight: 500, letterSpacing: '-0.02em', lineHeight: 1.1 }}>{next.name}</div>
                <div className="meta">{metaDate(next.date, locale)} · {next.time} · {component(next)}</div>
              </div>
            </div>
            <div className="row" style={{ gap: 'var(--s3)', alignItems: 'center' }}>
              <Ring value={next.participantIds.length} total={next.capacity} label={t('en la lista', 'on roster')} />
              {(next.status === 'scheduled' || next.status === 'completed') && next.participantIds.length > 0 && (
                <button className="key go" style={{ flex: 1 }} onClick={(e) => { e.stopPropagation(); go(`events/${next.id}/roll`); }}>{t('Pasar lista', 'Roll call')}</button>
              )}
            </div>
          </div>
        ) : (
          <div className="mod" style={{ gridColumn: 'span 2' }}>
            <div className="lbl"><span>{t('Lo próximo', 'Up next')}</span></div>
            <Empty title={t('NADA', 'NOTHING')}
              action={<button className="key go sm" onClick={() => go('events/new')}><Plus />{t('Nuevo evento', 'New event')}</button>} />
          </div>
        )}
      </div>

      {later.length > 0 && <><div className="section-title" style={{ marginTop: 8 }}>{t('Después', 'Later')}</div>{rows(later.slice(0, 5), 2)}</>}
      {recent.length > 0 && <><div className="section-title" style={{ marginTop: 8 }}>{t('Recientes', 'Recent')}</div>{rows(recent, 6)}</>}
    </Page>
  );
}
