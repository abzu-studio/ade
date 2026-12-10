import { useMemo, useState } from 'react';
import { type ReportFilter, aggregate, denominator, percentage, report } from '../../core/rules';
import { Page } from '../motion';
import { useAde, useSpace } from '../state';
import { DotBar, Empty, ScreenLegend, ScreenPercent, Segmented, SearchBox, byName, matches, pct, two } from '../ui';
import { Head } from '../instrument';
import { motion, rise } from '../motion';

export function ParticipationView() {
  const { t } = useAde();
  const space = useSpace();
  const [f, setF] = useState<ReportFilter>({});
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'name' | 'pct'>('name');
  const set = (patch: ReportFilter) => setF((x) => ({ ...x, ...patch }));

  // With a group, only people whose membership matches the scope appear (docs/RULES.md, "Who appears").
  const people = useMemo(() => {
    const period = space.periods.find((p) => p.id === f.periodId);
    const event = space.events.find((e) => e.id === f.eventId);
    return space.people.filter((p) => {
      if (!f.groupId) return true;
      const ms = space.memberships.filter((m) => m.personId === p.id && m.groupId === f.groupId);
      if (period) return ms.some((m) => m.start <= period.end && (m.end === null || m.end >= period.start));
      if (event) return ms.some((m) => m.start <= event.date && (m.end === null || m.end >= event.date));
      return ms.length > 0;
    });
  }, [space, f]);
  const results = useMemo(() => report(space, f), [space, f]);
  const total = useMemo(() => aggregate(space, f), [space, f]);
  const rows = people.filter((p) => matches(p.name, query)).sort((a, b) => {
    if (sort === 'pct') return (percentage(results.get(b.id)!) ?? -1) - (percentage(results.get(a.id)!) ?? -1) || byName(a, b);
    return byName(a, b);
  });
  const cols = { '--cols': '34px minmax(0,1fr) 36px 36px 36px 36px 96px 64px', '--cols-sm': '28px minmax(0,1fr) 28px 28px 60px' } as React.CSSProperties;
  const categories = space.categories.filter((c) => !f.componentId || c.componentId === f.componentId);

  return (
    <Page>
      <Head title={t('Participación', 'Participation')} />
      <div className="filters">
        <select className="select chip" value={f.periodId ?? ''} onChange={(e) => set({ periodId: e.target.value })}>
          <option value="">{t('Todos los períodos', 'All periods')}</option>
          {space.periods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className="select chip" value={f.groupId ?? ''} onChange={(e) => set({ groupId: e.target.value })}>
          <option value="">{t('Todos los grupos', 'All groups')}</option>
          {[...space.groups].sort(byName).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
        <select className="select chip" value={f.componentId ?? ''} onChange={(e) => set({ componentId: e.target.value, categoryId: '', uncategorized: false })}>
          <option value="">{t('Todos los componentes', 'All components')}</option>
          {[...space.components].sort(byName).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select className="select chip" value={f.uncategorized ? '__none' : f.categoryId ?? ''} onChange={(e) => set(e.target.value === '__none' ? { categoryId: '', uncategorized: true } : { categoryId: e.target.value, uncategorized: false })}>
          <option value="">{t('Todas las categorías', 'All categories')}</option>
          <option value="__none">{t('Sin categoría', 'No category')}</option>
          {categories.sort(byName).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select className="select chip" style={{ maxWidth: 240 }} value={f.eventId ?? ''} onChange={(e) => set({ eventId: e.target.value })}>
          <option value="">{t('Todos los eventos', 'All events')}</option>
          {[...space.events].sort((a, b) => b.date.localeCompare(a.date)).map((e) => <option key={e.id} value={e.id}>{e.date} · {e.name}</option>)}
        </select>
      </div>

      <div className="mods two">
        <div className="mod scr">
          <div className="lbl"><span>{t('Asistencia filtrada', 'Filtered attendance')} · P/(P+A)</span><span>{total.present}/{denominator(total)}</span></div>
          <ScreenPercent p={total} />
          <DotBar p={total} />
          <ScreenLegend p={total} />
        </div>
        <div className="mod">
          <div className="lbl"><span>{t('Fuera del cálculo', 'Left out')}</span></div>
          <div className="rv" style={{ fontSize: 40 }}>{total.excluded}</div>
          <div className="rs">{t('cancelados · borradores · no cuentan', 'cancelled · drafts · not counted')}</div>
        </div>
      </div>

      <div className="toolbar">
        <SearchBox value={query} onChange={setQuery} placeholder={t('Buscar personas', 'Search people')} />
        <Segmented id="part-sort" value={sort} onChange={(v) => setSort(v as typeof sort)} options={[['name', t('Nombre', 'Name')], ['pct', '%']]} />
      </div>
      {rows.length ? (
        <div className="list">
          <div className="lh" style={cols}><span>N.º</span><span>{t('Persona', 'Person')}</span><span className="right">P</span><span className="right">A</span><span className="right hide-sm">E</span><span className="right hide-sm">X</span><span className="hide-sm" /><span className="right">%</span></div>
          {rows.map((p, i) => {
            const r = results.get(p.id)!;
            const v = percentage(r);
            const tone = v === null ? 'var(--line)' : v >= 80 ? 'var(--P)' : v >= 50 ? 'var(--E)' : 'var(--A)';
            return (
              <motion.div key={p.id} className="lr" style={cols} {...rise(i)}>
                <span className="no">{two(i + 1)}</span>
                <span className="n">{p.name}</span>
                <span className="mono right">{r.present}</span><span className="mono right">{r.absent}</span>
                <span className="mono soft right hide-sm">{r.excused}</span><span className="mono soft right hide-sm">{r.pending}</span>
                <span className="meter-dots hide-sm">{Array.from({ length: 10 }, (_, j) => <i key={j} style={v !== null && j < Math.round((v / 100) * 10) ? { background: tone } : undefined} />)}</span>
                <span className="mono right" style={{ color: v === null ? 'var(--soft)' : undefined }}>{pct(r)}</span>
              </motion.div>
            );
          })}
        </div>
      ) : <div className="list"><Empty title={t('NADIE', 'NO ONE')} /></div>}
    </Page>
  );
}
