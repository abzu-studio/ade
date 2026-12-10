import { useMemo, useState } from 'react';
import { CalendarDays, Plus } from 'lucide-react';
import { Count, Head, Keys, Meter, Screen, spread } from '../instrument';
import { type Activity, type EventStatus, canonicalClock, newID, today } from '../../core/domain';
import { aggregate } from '../../core/rules';
import { Page, Presence, motion, rise } from '../motion';
import { useAde, useRoute, useSpace } from '../state';
import { Drawer, Empty, Field, Led, SearchBox, StatusPill, byName, matches, metaDate, pct, statusColor, two, useLabels } from '../ui';

export function Events() {
  const { t, locale } = useAde();
  const space = useSpace();
  const [route, go] = useRoute();
  const labels = useLabels();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<EventStatus | ''>('');
  const [component, setComponent] = useState('');
  const creating = route[1] === 'new';
  const now = today();

  const all = useMemo(() => [...space.events].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)), [space]);
  const rows = all
    .filter((e) => (!status || e.status === status) && (!component || e.componentId === component) && matches(e.name, query))
    .reverse();
  const upcoming = rows.filter((e) => e.date >= now).reverse();
  const past = rows.filter((e) => e.date < now);
  const count = (s: EventStatus) => space.events.filter((e) => e.status === s).length;
  const ahead = space.events.filter((e) => e.date >= now && e.status !== 'cancelled').length;
  const names = (e: Activity) => [space.components.find((c) => c.id === e.componentId)?.name, space.categories.find((c) => c.id === e.categoryId)?.name].filter(Boolean).join(' · ');
  const cols = { '--cols': '72px minmax(0,1fr) 70px 120px 64px', '--cols-sm': '60px minmax(0,1fr) 56px' } as React.CSSProperties;

  const loc = locale === 'es' ? 'es-PR' : 'en-US';
  const dotOf: Record<EventStatus, string> = { completed: 'var(--P)', scheduled: 'var(--sig)', cancelled: 'var(--A)', draft: 'var(--soft)' };
  // Rows sit under a month rail; each rail carries a tape of its events' states.
  const list = (items: Activity[], from: number) => {
    const months: [string, Activity[]][] = [];
    for (const e of items) {
      const key = e.date.slice(0, 7);
      const last = months.at(-1);
      if (last && last[0] === key) last[1].push(e);
      else months.push([key, [e]]);
    }
    let i = from;
    return (
      <div className="list">
        <div className="lh" style={cols}><span>{t('Día', 'Day')}</span><span>{t('Evento', 'Event')}</span><span className="hide-sm">{t('Lista', 'Roster')}</span><span className="hide-sm">{t('Estado', 'Status')}</span><span className="right">%</span></div>
        {months.map(([key, group]) => (
          <div key={key}>
            <div className="lgroup">
              <span className="m">{new Date(key + '-15T12:00:00Z').toLocaleDateString(loc, { month: 'short', timeZone: 'UTC' }).replace('.', '')}</span>
              <span className="y">{key.slice(0, 4)}</span>
              <span className="tape">{group.map((e) => <i key={e.id} style={{ background: dotOf[e.status] }} />)}</span>
              <span className="c">{group.length} {group.length === 1 ? t('evento', 'event') : t('eventos', 'events')}</span>
            </div>
            {group.map((e) => (
              <motion.div key={e.id} className={`lr click${e.status === 'scheduled' ? ' lit' : ''}`} style={{ ...cols, '--strip': dotOf[e.status] } as React.CSSProperties} onClick={() => go(`events/${e.id}`)} {...rise(i++)}>
                <span className="when">{metaDate(e.date, locale).split(' ').slice(0, 2).join(' ')}</span>
                <span style={{ minWidth: 0 }}><div className="n">{e.name}</div><div className="g">{e.time} · {names(e)}</div></span>
                <span className="mono soft hide-sm">{two(e.participantIds.length)}/{two(e.capacity)}</span>
                <span className="hide-sm"><StatusPill status={e.status} bare /></span>
                <span className="mono right">{e.status === 'draft' ? '—' : pct(aggregate(space, { eventId: e.id }))}</span>
              </motion.div>
            ))}
          </div>
        ))}
      </div>
    );
  };

  return (
    <Page>
      <Head title={t('Eventos', 'Events')}
        actions={<button className="key go" onClick={() => go('events/new')}><Plus />{t('Nuevo evento', 'New event')}</button>} />

      <div className="mods">
        <Screen label={t('Temporada · por fecha', 'Season · by date')} right={`${count('completed')}/${space.events.length}`}
          dots={spread(all, (e) => ({ completed: 'P', scheduled: 'S', cancelled: 'A', draft: '' })[e.status])}
          legend={<><span><b>{count('completed')}</b> {t('completados', 'completed')}</span><span><b>{count('scheduled')}</b> {t('programados', 'scheduled')}</span><span><b>{count('draft')}</b> {t('borradores', 'drafts')}</span><span><b>{count('cancelled')}</b> {t('cancelados', 'cancelled')}</span></>}>
          <Count value={ahead} /><small> {t('por delante', 'ahead')}</small>
        </Screen>
        <Meter label={t('Por componente', 'By component')} empty={t('Sin componentes', 'No components')}
          rows={[...space.components].sort(byName).map((c) => ({ key: c.id, name: c.name, value: space.events.filter((e) => e.componentId === c.id).length, max: Math.max(1, space.events.length) }))} />
        <Keys label={t('Filtro', 'Filter')}>
          {(['', 'scheduled', 'completed', 'draft', 'cancelled'] as const).map((s) => (
            <button key={s || 'all'} className={`key sm${status === s ? '' : ' ghost'}`} onClick={() => setStatus(s)}>
              <span className="row" style={{ gap: 8 }}>{s && <Led color={statusColor[s]} lit={status === s} />}{s ? labels.event(s) : t('Todos', 'All')}</span>
              <kbd>{s ? count(s) : space.events.length}</kbd>
            </button>
          ))}
        </Keys>
      </div>

      <div className="toolbar">
        <SearchBox value={query} onChange={setQuery} placeholder={t('Buscar eventos', 'Search events')} />
        <select className="select chip" value={component} onChange={(e) => setComponent(e.target.value)}>
          <option value="">{t('Todos los componentes', 'All components')}</option>
          {[...space.components].sort(byName).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      {rows.length === 0 ? (
        <div className="list"><Empty title={query || status || component ? t('SIN RESULTADOS', 'NO RESULTS') : t('SIN EVENTOS', 'NO EVENTS')}
          action={!query && <button className="key sm" onClick={() => go('events/new')}><Plus />{t('Nuevo evento', 'New event')}</button>} /></div>
      ) : (
        <>
          {upcoming.length > 0 && <><div className="section-title">{t('Próximos', 'Upcoming')}</div>{list(upcoming, 0)}</>}
          {past.length > 0 && <><div className="section-title">{t('Pasados', 'Past')}</div>{list(past, upcoming.length)}</>}
        </>
      )}
      <Presence>{creating && <EventDrawer key="EventDrawer" onClose={() => go('events')} onSaved={(id) => go(`events/${id}`)} />}</Presence>
    </Page>
  );
}

export function EventDrawer({ initial, onClose, onSaved }: { initial?: Activity; onClose: () => void; onSaved?: (id: string) => void }) {
  const { t, edit, notify, explain } = useAde();
  const space = useSpace();
  const [, go] = useRoute();
  const [e, setE] = useState<Activity>(initial ?? {
    id: newID(), name: '', date: today(), time: '09:00', componentId: space.components[0]?.id ?? '', categoryId: null,
    status: 'draft', capacity: 30, countsForAttendance: true, participantIds: [], notes: '',
  });
  const [time, setTime] = useState(e.time);
  const categories = space.categories.filter((c) => c.componentId === e.componentId).sort(byName);

  if (space.components.length === 0) {
    return (
      <Drawer title={t('Nuevo evento', 'New event')} onClose={onClose}>
        <Empty icon={<CalendarDays />} title={t('Primero crea un componente', 'Create a component first')} body={t('Todo evento pertenece a un componente.', 'Every event belongs to a component.')}
          action={<button className="key sm" onClick={() => go('components')}>{t('Ir a Componentes', 'Go to Components')}</button>} />
      </Drawer>
    );
  }
  const save = async () => {
    const clock = canonicalClock(time);
    if (!clock) return notify(explain(new Error('Hora inválida')), 'error');
    const value = { ...e, name: e.name.trim(), time: clock };
    if (await edit({ kind: 'event', value }, initial ? t(`Editar evento: ${value.name}`, `Edit event: ${value.name}`) : t(`Crear evento: ${value.name}`, `Create event: ${value.name}`))) {
      onSaved?.(value.id);
      onClose();
    }
  };
  const num = (v: string) => (v === '' ? 0 : Math.max(0, Math.floor(Number(v))));
  return (
    <Drawer
      title={initial ? t('Editar evento', 'Edit event') : t('Nuevo evento', 'New event')}
      onClose={onClose}
      footer={<><span className="spacer" /><button className="key ghost" onClick={onClose}>{t('Cancelar', 'Cancel')}</button><button className="key go" onClick={save}>{t('Guardar', 'Save')}</button></>}
    >
      <div className="mod">
      <div className="lbl"><span>{t('Qué y cuándo', 'What and when')}</span></div>
      <Field label={t('Nombre', 'Name')}><input className="input" autoFocus value={e.name} onChange={(x) => setE({ ...e, name: x.target.value })} /></Field>
      <div className="grid2">
        <Field label={t('Fecha', 'Date')}><input className="input" type="date" value={e.date} onChange={(x) => setE({ ...e, date: x.target.value })} /></Field>
        <Field label={t('Hora', 'Time')} hint="HH:mm"><input className="input" value={time} onChange={(x) => setTime(x.target.value)} /></Field>
      </div>
      </div>
      <div className="mod">
      <div className="lbl"><span>{t('Clasificación', 'Classification')}</span></div>
      <div className="grid2">
        <Field label={t('Componente', 'Component')}>
          <select className="select" value={e.componentId} onChange={(x) => setE({ ...e, componentId: x.target.value, categoryId: null })}>
            {[...space.components].sort(byName).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label={t('Categoría', 'Category')}>
          <select className="select" value={e.categoryId ?? ''} onChange={(x) => setE({ ...e, categoryId: x.target.value || null })}>
            <option value="">{t('Sin categoría', 'No category')}</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
      </div>
      </div>
      <div className="mod">
      <div className="lbl"><span>{t('Plazas', 'Seats')}</span></div>
      <div className="grid2">
        <Field label={t('Capacidad', 'Capacity')}><input className="input" type="number" min={0} value={e.capacity} onChange={(x) => setE({ ...e, capacity: num(x.target.value) })} /></Field>
      </div>
      <label className="check"><input type="checkbox" checked={e.countsForAttendance} onChange={(x) => setE({ ...e, countsForAttendance: x.target.checked })} />{t('Cuenta para la asistencia', 'Counts for attendance')}</label>
      </div>
      <div className="mod">
      <Field label={t('Notas', 'Notes')}><textarea className="textarea" value={e.notes} onChange={(x) => setE({ ...e, notes: x.target.value })} /></Field>
      </div>
    </Drawer>
  );
}
