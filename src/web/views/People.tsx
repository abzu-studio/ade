import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { type Membership, type Person, newID, today } from '../../core/domain';
import { isMember, participationBreakdown, percentage, report } from '../../core/rules';
import { Count, Head, Keys, Meter, Screen, spread } from '../instrument';
import { Page, Presence, motion, rise } from '../motion';
import { useAde, useSpace } from '../state';
import { DotBar, Drawer, Empty, Field, Led, ScreenLegend, ScreenPercent, SearchBox, byName, formatDate, matches, pct, two, useConfirm } from '../ui';

export function People() {
  const { t } = useAde();
  const space = useSpace();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'inactive'>('active');
  const [open, setOpen] = useState<Person | null>(null);
  const totals = useMemo(() => report(space), [space]);

  useEffect(() => {
    const id = sessionStorage.getItem('ade-open-person');
    if (id) {
      sessionStorage.removeItem('ade-open-person');
      const p = space.people.find((x) => x.id === id);
      if (p) setOpen(p);
    }
  }, [space]);

  const rows = space.people
    .filter((p) => filter === 'all' || p.active === (filter === 'active'))
    .filter((p) => matches(p.name + ' ' + p.email, query))
    .sort(byName);
  const d = today();
  const groupsOf = (id: string) =>
    space.memberships.filter((m) => m.personId === id && m.start <= d && (m.end === null || m.end >= d))
      .map((m) => space.groups.find((g) => g.id === m.groupId)?.name).filter(Boolean).join(', ');
  const blank = (): Person => ({ id: newID(), name: '', email: '', active: true, notes: '' });
  const band = (id: string) => {
    const v = percentage(totals.get(id)!);
    return v === null ? '' : v >= 80 ? 'P' : v >= 50 ? 'E' : 'A';
  };
  const active = space.people.filter((p) => p.active);
  const ranked = [...active].sort((a, b) => (percentage(totals.get(b.id)!) ?? -1) - (percentage(totals.get(a.id)!) ?? -1));
  const bands = { P: 0, E: 0, A: 0, '': 0 } as Record<string, number>;
  active.forEach((p) => { bands[band(p.id)] += 1; });
  // The last six marks each person has, oldest first, drawn as dots.
  const history = useMemo(() => {
    const out = new Map<string, string[]>();
    const events = [...space.events].filter((e) => e.status === 'scheduled' || e.status === 'completed').sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    for (const p of space.people) {
      out.set(p.id, events.filter((e) => e.participantIds.includes(p.id)).slice(-6)
        .map((e) => space.attendance.find((a) => a.eventId === e.id && a.personId === p.id)?.status ?? 'pending'));
    }
    return out;
  }, [space]);
  const tone: Record<string, string> = { present: 'var(--P)', absent: 'var(--A)', excused: 'var(--E)', pending: 'var(--line)' };
  const cols = { '--cols': '34px minmax(0,1fr) minmax(0,160px) 64px 64px', '--cols-sm': '28px minmax(0,1fr) 60px' } as React.CSSProperties;

  return (
    <Page>
      <Head title={t('Personas', 'People')}
        actions={<button className="key go" onClick={() => setOpen(blank())}><Plus />{t('Nueva persona', 'New person')}</button>} />

      <div className="mods">
        <Screen label={t('Activas · por asistencia', 'Active · by attendance')} right={`${active.length}/${space.people.length}`}
          dots={spread(ranked, (p) => band(p.id))}
          legend={<><span><b>{bands.P}</b> ≥80%</span><span><b>{bands.E}</b> 50–79%</span><span><b>{bands.A}</b> &lt;50%</span><span><b>{bands['']}</b> {t('sin datos', 'no data')}</span></>}>
          <Count value={active.length} /><small> {t('activas', 'active')}</small>
        </Screen>
        <Meter label={t('Grupos hoy', 'Groups today')} empty={t('Sin grupos', 'No groups')}
          rows={[...space.groups].sort(byName).map((g) => ({ key: g.id, name: g.name, value: space.people.filter((p) => isMember(space, p.id, g.id, d)).length, max: Math.max(1, space.people.length) }))} />
        <Keys label={t('Mostrar', 'Show')}>
          {([['active', t('Activas', 'Active'), active.length], ['inactive', t('Inactivas', 'Inactive'), space.people.length - active.length], ['all', t('Todas', 'All'), space.people.length]] as const).map(([v, label, n]) => (
            <button key={v} className={`key sm${filter === v ? '' : ' ghost'}`} onClick={() => setFilter(v)}>
              <span className="row" style={{ gap: 8 }}><Led color={v === 'inactive' ? 'var(--soft)' : 'var(--sig)'} lit={filter === v} />{label}</span><kbd>{n}</kbd>
            </button>
          ))}
        </Keys>
      </div>

      <div className="toolbar"><SearchBox value={query} onChange={setQuery} placeholder={t('Buscar por nombre o correo', 'Search by name or email')} /></div>
      {rows.length ? (
        <div className="list">
          <div className="lh" style={cols}><span>N.º</span><span>{t('Persona', 'Person')}</span><span className="hide-sm">{t('Grupos hoy', 'Groups today')}</span><span className="hide-sm">{t('Últimas', 'Recent')}</span><span className="right">%</span></div>
          {rows.map((p, i) => {
            const r = totals.get(p.id)!;
            return (
              <motion.div key={p.id} className="lr click" style={{ ...cols, '--strip': ({ P: 'var(--P)', E: 'var(--E)', A: 'var(--A)', '': 'var(--sig)' } as Record<string, string>)[band(p.id)] } as React.CSSProperties} onClick={() => setOpen(p)} {...rise(i)}>
                <span className="no">{two(i + 1)}</span>
                <span style={{ minWidth: 0 }}><div className="n">{p.name}{!p.active && <span className="mono soft"> · {t('INACTIVA', 'INACTIVE')}</span>}</div>{p.email && <div className="g">{p.email}</div>}</span>
                <span className="g hide-sm">{groupsOf(p.id) || '—'}</span>
                <span className="hist hide-sm">{(history.get(p.id) ?? []).map((s, j) => <i key={j} style={{ background: tone[s] }} />)}</span>
                <span className="mono right">{pct(r)}</span>
              </motion.div>
            );
          })}
        </div>
      ) : (
        <div className="list"><Empty title={query ? t('SIN RESULTADOS', 'NO RESULTS') : t('SIN PERSONAS', 'NO PEOPLE')}
          action={!query && <button className="key sm" onClick={() => setOpen(blank())}><Plus />{t('Nueva persona', 'New person')}</button>} /></div>
      )}
      <Presence>{open && <PersonDrawer key={open.id} initial={open} onClose={() => setOpen(null)} />}</Presence>
    </Page>
  );
}

function PersonDrawer({ initial, onClose }: { initial: Person; onClose: () => void }) {
  const { t, edit, locale } = useAde();
  const space = useSpace();
  const exists = space.people.some((p) => p.id === initial.id);
  const [p, setP] = useState(initial);
  const [confirm, ask] = useConfirm();
  const [period, setPeriod] = useState('');
  const [group, setGroup] = useState('');
  const memberships = space.memberships.filter((m) => m.personId === p.id);
  const breakdown = useMemo(() => (exists ? participationBreakdown(space, p.id, period, group) : []), [space, p.id, period, group, exists]);
  const overall = breakdown[0]?.result;
  const [newGroup, setNewGroup] = useState(space.groups[0]?.id ?? '');
  const [start, setStart] = useState(today());

  const save = async () => {
    if (await edit({ kind: 'person', value: { ...p, name: p.name.trim(), email: p.email.trim() } }, exists ? t(`Editar persona: ${p.name}`, `Edit person: ${p.name}`) : t(`Añadir persona: ${p.name}`, `Add person: ${p.name}`))) onClose();
  };
  const addMembership = () => {
    const m: Membership = { id: newID(), personId: p.id, groupId: newGroup, start, end: null };
    const g = space.groups.find((x) => x.id === newGroup)?.name ?? '';
    void edit({ kind: 'membership', value: m }, t(`Añadir a ${g}: ${p.name}`, `Add to ${g}: ${p.name}`));
  };

  return (
    <Drawer
      title={exists ? p.name || t('Persona', 'Person') : t('Nueva persona', 'New person')}
      onClose={onClose}
      footer={<>
        {exists && <button className="key ghost danger" onClick={() => ask({
          title: t('¿Eliminar a esta persona?', 'Delete this person?'),
          body: t('Solo se puede eliminar si no tiene membresías, eventos ni registros.', 'Only possible when they have no memberships, events, or records.'),
          action: t('Eliminar', 'Delete'),
          run: async () => { if (await edit({ kind: 'delete', collection: 'people', id: p.id }, t(`Eliminar persona: ${p.name}`, `Delete person: ${p.name}`))) onClose(); },
        })}><Trash2 />{t('Eliminar', 'Delete')}</button>}
        <span className="spacer" />
        <button className="key ghost" onClick={onClose}>{t('Cancelar', 'Cancel')}</button>
        <button className="key go" onClick={save}>{t('Guardar', 'Save')}</button>
      </>}
    >
      {exists && overall && (
        <>
          <div className="mod scr">
            <div className="lbl"><span>{t('Asistencia', 'Attendance')} · P/(P+A)</span><span>{overall.present}/{overall.present + overall.absent}</span></div>
            <ScreenPercent p={overall} />
            <DotBar p={overall} />
            <ScreenLegend p={overall} />
          </div>
          <div className="row">
            <select className="select chip" value={period} onChange={(e) => setPeriod(e.target.value)}>
              <option value="">{t('Todos los períodos', 'All periods')}</option>
              {space.periods.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <select className="select chip" value={group} onChange={(e) => setGroup(e.target.value)}>
              <option value="">{t('Sin filtro de grupo', 'No group filter')}</option>
              {space.groups.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </div>
          <div className="mod">
            <div className="lbl"><span>{t('Por componente y categoría', 'By component and category')}</span><span>%</span></div>
            <div className="meter">
              {breakdown.filter((r) => r.kind !== 'overall' && r.result.present + r.result.absent + r.result.excused + r.result.pending > 0).map((r) => {
                const v = percentage(r.result);
                const tone = v === null ? 'var(--line)' : v >= 80 ? 'var(--P)' : v >= 50 ? 'var(--E)' : 'var(--A)';
                return (
                  <div key={r.id} className="meter-row" style={{ paddingLeft: r.kind === 'component' ? 0 : 16 }}>
                    <span className="led" style={{ '--c': tone } as React.CSSProperties} />
                    <span className="meter-name" style={{ fontWeight: r.kind === 'component' ? 500 : 400 }}>{r.kind === 'uncategorized' ? t('Sin categoría', 'No category') : r.name}</span>
                    <span className="meter-n" style={{ width: 'auto' }}>{r.result.present}/{r.result.present + r.result.absent} · {pct(r.result)}</span>
                    <span className="meter-dots">{Array.from({ length: 16 }, (_, j) => <i key={j} style={v !== null && j < Math.round((v / 100) * 16) ? { background: tone } : undefined} />)}</span>
                  </div>
                );
              })}
              {breakdown.length <= 1 && <div className="rs">{t('Sin eventos todavía.', 'No events yet.')}</div>}
            </div>
          </div>

          <div className="mod">
            <div className="lbl"><span>{t('Grupos', 'Groups')}</span><span>{memberships.length}</span></div>
            {memberships.map((m) => {
              const open = m.end === null || m.end >= today();
              return (
                <div className="row" key={m.id} style={{ gap: 8 }}>
                  <span className={`led${open ? ' lit' : ''}`} style={{ '--c': open ? 'var(--sig)' : 'var(--soft)' } as React.CSSProperties} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div>{space.groups.find((g) => g.id === m.groupId)?.name}</div>
                    <div className="when">{formatDate(m.start, locale)} → {m.end ? formatDate(m.end, locale) : t('sin fin', 'ongoing')}</div>
                  </div>
                  {m.end === null && <button className="key sm ghost" onClick={() => void edit({ kind: 'membership', value: { ...m, end: today() < m.start ? m.start : today() } }, t(`Terminar membresía: ${p.name}`, `End membership: ${p.name}`))}>{t('Terminar hoy', 'End today')}</button>}
                  <button className="key icon ghost" aria-label={t('Quitar', 'Remove')} onClick={() => void edit({ kind: 'delete', collection: 'memberships', id: m.id }, t(`Quitar membresía: ${p.name}`, `Remove membership: ${p.name}`))}><Trash2 /></button>
                </div>
              );
            })}
            {space.groups.length > 0 ? (
              <div className="row" style={{ gap: 6 }}>
                <select className="select" value={newGroup} onChange={(e) => setNewGroup(e.target.value)}>
                  {space.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
                <input className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} style={{ width: 150 }} />
                <button className="key icon" aria-label={t('Añadir', 'Add')} onClick={addMembership}><Plus /></button>
              </div>
            ) : <div className="rs">{t('Crea un grupo para asignar membresías.', 'Create a group to add memberships.')}</div>}
          </div>
        </>
      )}

      <div className="mod">
        {exists && <div className="lbl"><span>{t('Ficha', 'Record')}</span></div>}
        <Field label={t('Nombre', 'Name')}><input className="input" autoFocus={!exists} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></Field>
        <Field label={t('Correo', 'Email')}><input className="input" type="email" value={p.email} onChange={(e) => setP({ ...p, email: e.target.value })} /></Field>
        <div className="seg" style={{ alignSelf: 'flex-start' }}>
          {([[true, t('Activa', 'Active')], [false, t('Inactiva', 'Inactive')]] as const).map(([v, label]) => (
            <button key={String(v)} className={p.active === v ? 'on' : ''} style={{ '--k': v ? 'var(--P)' : 'var(--soft)' } as React.CSSProperties} onClick={() => setP({ ...p, active: v })}>
              {p.active === v && <motion.span layoutId={`active-${p.id}`} className="knob" />}<span className="led" /><span>{label}</span>
            </button>
          ))}
        </div>
        <Field label={t('Notas', 'Notes')}><textarea className="textarea" value={p.notes} onChange={(e) => setP({ ...p, notes: e.target.value })} /></Field>
      </div>
      {confirm}
    </Drawer>
  );
}
