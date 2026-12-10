// Voluntariado: its own section, apart from events. Each volunteering has seats, people who sign up,
// a draw that fills the free seats giving priority to whoever has volunteered least (src/core/draw.ts),
// and, for completed volunteers, an optional manual credit toward a category's attendance %.
import { useMemo, useState } from 'react';
import { Dices, HandHeart, Pencil, Plus, Trash2, UserPlus } from 'lucide-react';
import { type DrawScope, drawVolunteers, seeded } from '../../core/draw';
import {
  type Volunteer, type VolunteerStatus, type Volunteering as Opportunity, type VolunteeringStatus,
  canonicalClock, newID, nextVolunteerStatus, nextVolunteeringStatus, occupiesSeat, today,
} from '../../core/domain';
import { Count, Head, Keys, Screen, spread } from '../instrument';
import { Page, Presence, motion, rise } from '../motion';
import { useAde, useRoute, useSpace } from '../state';
import { isMember } from '../../core/rules';
import { Drawer, Empty, Field, Led, SearchBox, Segmented, byName, matches, metaDate, two, useConfirm, useLabels } from '../ui';

const newSeed = () => Math.floor(Math.random() * 2 ** 32);
const tone: Record<VolunteeringStatus, string> = { open: 'var(--sig)', closed: 'var(--P)', cancelled: 'var(--A)' };
const volunteerTone: Record<VolunteerStatus, string> = { interested: 'var(--soft)', selected: 'var(--sig)', completed: 'var(--P)', declined: 'var(--A)', absent: 'var(--A)' };

function useStatusLabels() {
  const { t } = useAde();
  return {
    status: (s: VolunteeringStatus) => ({ open: t('Abierto', 'Open'), closed: t('Cerrado', 'Closed'), cancelled: t('Cancelado', 'Cancelled') })[s],
    action: (s: VolunteeringStatus) => ({ open: t('Reabrir', 'Reopen'), closed: t('Cerrar', 'Close'), cancelled: t('Cancelar', 'Cancel') })[s],
  };
}

export function Volunteering() {
  const [route] = useRoute();
  if (route[1] && route[1] !== 'new') return <Detail id={route[1]} />;
  return <List />;
}

function List() {
  const { t, locale } = useAde();
  const space = useSpace();
  const [route, go] = useRoute();
  const labels = useStatusLabels();
  const all = useMemo(() => [...space.volunteering].sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)), [space]);
  const count = (s: VolunteeringStatus) => all.filter((o) => o.status === s).length;
  const taken = (id: string) => space.volunteers.filter((v) => v.volunteeringId === id && occupiesSeat(v.status)).length;
  const interested = (id: string) => space.volunteers.filter((v) => v.volunteeringId === id && v.status === 'interested').length;
  const cat = (id: string | null) => space.categories.find((c) => c.id === id)?.name;
  const credited = space.volunteers.filter((v) => v.creditCategoryId).length;
  const cols = { '--cols': '72px minmax(0,1fr) 80px 80px 110px', '--cols-sm': '60px minmax(0,1fr) 90px' } as React.CSSProperties;

  return (
    <Page>
      <Head title={t('Voluntariado', 'Volunteering')}
        actions={<button className="key go" onClick={() => go('volunteering/new')}><Plus />{t('Nuevo voluntariado', 'New volunteering')}</button>} />
      <div className="mods">
        <Screen label={t('Voluntariados · por fecha', 'Volunteering · by date')} right={`${count('closed')}/${all.length}`}
          dots={spread([...all].reverse(), (o) => ({ open: 'S', closed: 'P', cancelled: 'A' })[o.status])}
          legend={<><span><b>{count('open')}</b> {t('abiertos', 'open')}</span><span><b>{count('closed')}</b> {t('cerrados', 'closed')}</span><span><b>{credited}</b> {t('acreditados al %', 'credited to %')}</span></>}>
          <Count value={count('open')} /><small> {t('abiertos', 'open')}</small>
        </Screen>
      </div>
      {all.length === 0 ? (
        <div className="list"><Empty title={t('SIN VOLUNTARIADOS', 'NO VOLUNTEERING')} action={<button className="key sm" onClick={() => go('volunteering/new')}><Plus />{t('Nuevo voluntariado', 'New volunteering')}</button>} /></div>
      ) : (
        <div className="list">
          <div className="lh" style={cols}><span>{t('Día', 'Day')}</span><span>{t('Voluntariado', 'Volunteering')}</span><span className="hide-sm">{t('Cupos', 'Seats')}</span><span className="hide-sm">{t('Interes.', 'Interest.')}</span><span className="right">{t('Estado', 'Status')}</span></div>
          {all.map((o, i) => (
            <motion.div key={o.id} className={`lr click${o.status === 'open' ? ' lit' : ''}`} style={{ ...cols, '--strip': tone[o.status] } as React.CSSProperties} onClick={() => go(`volunteering/${o.id}`)} {...rise(i)}>
              <span className="when">{metaDate(o.date, locale).split(' ').slice(0, 2).join(' ')}</span>
              <span style={{ minWidth: 0 }}><div className="n">{o.name}</div><div className="g">{o.time}{cat(o.categoryId) ? ` · ${cat(o.categoryId)}` : ''}</div></span>
              <span className="mono soft hide-sm">{two(taken(o.id))}/{two(o.capacity)}</span>
              <span className="mono soft hide-sm">{two(interested(o.id))}</span>
              <span className="pill bare right"><Led color={tone[o.status]} lit={o.status === 'open'} />{labels.status(o.status)}</span>
            </motion.div>
          ))}
        </div>
      )}
      <Presence>{route[1] === 'new' && <VolunteeringDrawer key="new" onClose={() => go('volunteering')} onSaved={(id) => go(`volunteering/${id}`)} />}</Presence>
    </Page>
  );
}

function Detail({ id }: { id: string }) {
  const { t, locale, edit, notify, busy } = useAde();
  const space = useSpace();
  const [, go] = useRoute();
  const labels = useLabels();
  const status = useStatusLabels();
  const [confirm, ask] = useConfirm();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [scope, setScope] = useState<DrawScope>('general');
  const [chosenCategory, setChosenCategory] = useState('');
  const [seed, setSeed] = useState(newSeed);
  const o = space.volunteering.find((x) => x.id === id);

  const categoryId = chosenCategory || o?.categoryId || '';
  const effective: DrawScope = categoryId ? scope : 'general';
  const draw = useMemo(() => (o ? drawVolunteers(space, o, effective, categoryId || null, seeded(seed)) : null), [space, o, effective, categoryId, seed]);

  if (!o || !draw) {
    return <Page><Empty title={t('Voluntariado no encontrado', 'Volunteering not found')} action={<button className="key sm" onClick={() => go('volunteering')}>{t('Volver', 'Back')}</button>} /></Page>;
  }

  const records = space.volunteers.filter((v) => v.volunteeringId === o.id)
    .map((v) => ({ v, p: space.people.find((p) => p.id === v.personId)! }))
    .sort((a, b) => byName(a.p, b.p));
  const seats = records.filter(({ v }) => occupiesSeat(v.status)).length;
  const candidates = space.people.filter((p) => p.active && !records.some(({ v }) => v.personId === p.id)).sort(byName);
  const open = o.status === 'open';
  const chosen = draw.candidates.filter((c) => c.chosen);
  const lot = draw.candidates.some((c) => c.byLot);
  const category = space.categories.find((c) => c.id === o.categoryId)?.name;
  const categoryName = space.categories.find((c) => c.id === categoryId)?.name;
  const categories = [...space.categories].sort(byName);
  const catName = (catId: string) => space.categories.find((c) => c.id === catId)?.name ?? '';
  const componentOf = (catId: string) => space.components.find((c) => c.id === space.categories.find((x) => x.id === catId)?.componentId)?.name ?? '';

  const move = (v: Volunteer, s: VolunteerStatus, name: string) =>
    void edit({ kind: 'volunteer', value: { ...v, status: s } }, `${labels.volunteer(s)}: ${name}`);
  const credit = (v: Volunteer, catId: string, name: string) => {
    const label = catId
      ? t(`Cuenta para ${catName(catId)}: ${name}`, `Counts for ${catName(catId)}: ${name}`)
      : t(`No cuenta para el %: ${name}`, `Does not count toward %: ${name}`);
    void edit({ kind: 'volunteer', value: { ...v, creditCategoryId: catId || null } }, label);
  };
  const apply = async () => {
    let done = 0;
    for (const c of chosen) {
      const v = space.volunteers.find((x) => x.id === c.volunteerId);
      if (!v) continue;
      if (!(await edit({ kind: 'volunteer', value: { ...v, status: 'selected' } }, `${t('Sorteo', 'Draw')}: ${c.name}`, true))) break;
      done += 1;
    }
    // One change per person; the toast offers undo only when that undoes the whole draw.
    if (done) notify(t(`Sorteo aplicado: ${done} seleccionados en ${o.name}`, `Draw applied: ${done} selected for ${o.name}`), 'info', done === 1);
    setSeed(newSeed());
  };
  const setStatus = (s: VolunteeringStatus) => void edit({ kind: 'volunteering', value: { ...o, status: s } }, `${status.action(s)}: ${o.name}`);
  const drawCols = { '--cols': '34px minmax(0,1fr) 64px 64px 110px', '--cols-sm': '28px minmax(0,1fr) 40px 90px' } as React.CSSProperties;
  const listCols = { '--cols': 'minmax(0,1fr) 130px minmax(0,auto)', '--cols-sm': 'minmax(0,1fr) auto' } as React.CSSProperties;
  const hideGeneral = effective === 'general' ? '' : ' hide-sm';
  const hideCategory = effective === 'general' ? ' hide-sm' : '';

  return (
    <Page>
      {confirm}
      <div className="crumb">
        <button onClick={() => go('volunteering')}>{t('Voluntariado', 'Volunteering')}</button>
        <span className="pill"><Led color={tone[o.status]} lit={open} />{status.status(o.status)}</span>
      </div>
      <div className="title">
        <div>
          <h1>{o.name}</h1>
          <div className="meta">{metaDate(o.date, locale)} · {o.time}{category ? ` · ${category}` : ''} · {records.length} {t('apuntados', 'signed up')}</div>
        </div>
      </div>

      <div className="mods">
        <div className="mod scr">
          <div className="lbl"><span>{t('Cupos', 'Seats')}</span><span>{draw.candidates.length} {t('interesados', 'interested')}</span></div>
          <div className="big">{two(seats)}<small>/{two(o.capacity)}</small></div>
          <div className="dots">{Array.from({ length: 30 }, (_, j) => <i key={j} className={o.capacity && j < Math.round((seats / o.capacity) * 30) ? 'S' : ''} />)}</div>
        </div>
        <div className="mod">
          <div className="lbl"><span>{t('Apuntar', 'Sign up')}</span><span>{candidates.length} {t('disponibles', 'available')}</span></div>
          <button className="key go" disabled={!open || candidates.length === 0} onClick={() => setAdding(true)}><UserPlus size={16} />{t('Apuntar interesados', 'Add interested people')}</button>
        </div>
        <Keys label={t('Acciones', 'Actions')}>
          {nextVolunteeringStatus[o.status].map((s, i) => (
            <button key={s} className={`key${i === 0 ? '' : ' ghost sm'}`} onClick={() => setStatus(s)}>{status.action(s)}</button>
          ))}
          <button className="key ghost sm" disabled={o.status === 'cancelled'} onClick={() => setEditing(true)}><Pencil size={14} />{t('Editar', 'Edit')}</button>
          <button className="key ghost sm" onClick={() => ask({
            title: t('Eliminar voluntariado', 'Delete volunteering'),
            body: t(`Se eliminará ${o.name} con sus ${records.length} apuntados.`, `${o.name} and its ${records.length} sign-ups will be deleted.`),
            action: t('Eliminar', 'Delete'),
            run: async () => { if (await edit({ kind: 'delete', collection: 'volunteering', id: o.id }, t(`Eliminar voluntariado: ${o.name}`, `Delete volunteering: ${o.name}`))) go('volunteering'); },
          })}><Trash2 size={14} />{t('Eliminar', 'Delete')}</button>
        </Keys>
      </div>

      {open && draw.candidates.length > 0 && (
        <>
          <div className="section-title">{t('Sorteo', 'Draw')}</div>
          <div className="filters">
            <Segmented id="draw-scope" value={effective} onChange={(v) => setScope(v as DrawScope)} options={[
              ['general', t('General', 'Overall')],
              ...(categoryId ? [['category', t('Categoría', 'Category')], ['both', t('Ambas', 'Both')]] as [string, string][] : []),
            ]} />
            {categories.length > 0 && (
              <select className="select chip" value={categoryId} onChange={(e) => setChosenCategory(e.target.value)}>
                {!o.categoryId && <option value="">{t('Sin categoría', 'No category')}</option>}
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
          </div>
          <div className="mods">
            <div className="mod acts">
              <div className="lbl"><span>{chosen.length}/{draw.free} {t('cupos libres', 'free seats')}</span></div>
              <button className="key go" disabled={busy || chosen.length === 0} onClick={() => ask({
                title: t('Aplicar sorteo', 'Apply draw'),
                body: t(`Se seleccionarán ${chosen.length} voluntarios para ${o.name}.`, `${chosen.length} volunteers will be selected for ${o.name}.`),
                action: t('Seleccionar', 'Select'),
                run: () => void apply(),
              })}>{t('Aplicar sorteo', 'Apply draw')}</button>
              <button className="key" disabled={!lot} onClick={() => setSeed(newSeed())}><Dices size={15} />{t('Sortear de nuevo', 'Draw again')}</button>
            </div>
          </div>
          <div className="list">
            <div className="lh" style={drawCols}>
              <span>N.º</span><span>{t('Interesados', 'Interested')}</span>
              <span className={`right${hideGeneral}`}>{t('Total', 'Overall')}</span>
              <span className={`right${hideCategory}`}>{categoryName ? t('Cat.', 'Cat.') : ''}</span>
              <span className="right">{t('Resultado', 'Result')}</span>
            </div>
            {draw.candidates.map((c, i) => (
              <motion.div key={c.personId} className="lr" style={drawCols} {...rise(i)}>
                <span className="no">{two(i + 1)}</span>
                <span><div className="n">{c.name}</div>{c.byLot && <div className="g">{t('al azar', 'by lot')}</div>}</span>
                <span className={`dotnum right${hideGeneral}`} style={{ fontSize: 20 }}>{c.general}</span>
                <span className={`dotnum right${hideCategory}`} style={{ fontSize: 20 }}>{categoryName ? c.category : ''}</span>
                <span className="pill bare right"><Led color={c.chosen ? 'var(--sig)' : 'var(--soft)'} lit={c.chosen} />{c.chosen ? t('Entra', 'In') : t('En espera', 'Waiting')}</span>
              </motion.div>
            ))}
          </div>
        </>
      )}

      <div className="section-title">{t('Voluntarios', 'Volunteers')}</div>
      <div className="list">
        <div className="lh" style={listCols}><span>{t('Persona', 'Person')}</span><span className="hide-sm">{t('Estado', 'Status')}</span><span /></div>
        {records.length ? records.map(({ v, p }, i) => (
          <motion.div key={v.id} className="lr" style={listCols} {...rise(i)}>
            <span style={{ minWidth: 0 }}>
              <div className="n">{p.name}</div>
              {v.status === 'completed' && <div className="g">{v.creditCategoryId
                ? t(`Cuenta como presente en ${catName(v.creditCategoryId)} · ${componentOf(v.creditCategoryId)}`, `Counts as present in ${catName(v.creditCategoryId)} · ${componentOf(v.creditCategoryId)}`)
                : t('No cuenta para el %', 'Does not count toward %')}</div>}
            </span>
            <span className="pill bare hide-sm"><Led color={volunteerTone[v.status]} lit={v.status === 'selected'} />{labels.volunteer(v.status)}</span>
            <span className="row" style={{ gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              {v.status === 'completed' && categories.length > 0 && (
                <select className="select chip" value={v.creditCategoryId ?? ''} disabled={o.status === 'cancelled'} onChange={(e) => credit(v, e.target.value, p.name)} aria-label={t('Cuenta para', 'Counts for')}>
                  <option value="">{t('No cuenta para el %', 'Does not count')}</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{t('Cuenta para', 'Counts for')} {c.name}</option>)}
                </select>
              )}
              {nextVolunteerStatus[v.status].map((s) => (
                <button key={s} className="key sm" disabled={o.status === 'cancelled' || ((s === 'selected' || s === 'interested') && !open) || (s === 'selected' && seats >= o.capacity)} onClick={() => move(v, s, p.name)}>{labels.volunteer(s)}</button>
              ))}
            </span>
          </motion.div>
        )) : <Empty title={t('SIN VOLUNTARIOS', 'NO VOLUNTEERS')} />}
      </div>
      {o.notes && <div className="mod"><div className="lbl"><span>{t('Notas', 'Notes')}</span></div><div style={{ whiteSpace: 'pre-wrap' }}>{o.notes}</div></div>}
      <Presence>{editing && <VolunteeringDrawer key="edit" initial={o} onClose={() => setEditing(false)} />}</Presence>
      <Presence>{adding && <SignUpDrawer key="add" volunteering={o} onClose={() => setAdding(false)} />}</Presence>
    </Page>
  );
}

function VolunteeringDrawer({ initial, onClose, onSaved }: { initial?: Opportunity; onClose: () => void; onSaved?: (id: string) => void }) {
  const { t, edit, notify, explain } = useAde();
  const space = useSpace();
  const [o, setO] = useState<Opportunity>(initial ?? {
    id: newID(), name: '', date: today(), time: '09:00', categoryId: null, capacity: 5, status: 'open', notes: '',
  });
  const [time, setTime] = useState(o.time);
  const num = (v: string) => (v === '' ? 0 : Math.max(0, Math.floor(Number(v))));
  const save = async () => {
    const clock = canonicalClock(time);
    if (!clock) return notify(explain(new Error('Hora inválida')), 'error');
    const value = { ...o, name: o.name.trim(), time: clock };
    const label = initial ? t(`Editar voluntariado: ${value.name}`, `Edit volunteering: ${value.name}`) : t(`Crear voluntariado: ${value.name}`, `Create volunteering: ${value.name}`);
    if (await edit({ kind: 'volunteering', value }, label)) {
      onSaved?.(value.id);
      onClose();
    }
  };
  return (
    <Drawer
      title={initial ? t('Editar voluntariado', 'Edit volunteering') : <span className="row" style={{ gap: 8 }}><HandHeart size={18} />{t('Nuevo voluntariado', 'New volunteering')}</span>}
      onClose={onClose}
      footer={<><span className="spacer" /><button className="key ghost" onClick={onClose}>{t('Cancelar', 'Cancel')}</button><button className="key go" onClick={save}>{t('Guardar', 'Save')}</button></>}
    >
      <div className="mod">
        <div className="lbl"><span>{t('Qué y cuándo', 'What and when')}</span></div>
        <Field label={t('Nombre', 'Name')}><input className="input" autoFocus value={o.name} onChange={(x) => setO({ ...o, name: x.target.value })} /></Field>
        <div className="grid2">
          <Field label={t('Fecha', 'Date')}><input className="input" type="date" value={o.date} onChange={(x) => setO({ ...o, date: x.target.value })} /></Field>
          <Field label={t('Hora', 'Time')} hint="HH:mm"><input className="input" value={time} onChange={(x) => setTime(x.target.value)} /></Field>
        </div>
      </div>
      <div className="mod">
        <div className="lbl"><span>{t('Cupos y categoría', 'Seats and category')}</span></div>
        <div className="grid2">
          <Field label={t('Cupos', 'Seats')}><input className="input" type="number" min={0} value={o.capacity} onChange={(x) => setO({ ...o, capacity: num(x.target.value) })} /></Field>
          <Field label={t('Categoría del sorteo', 'Draw category')}>
            <select className="select" value={o.categoryId ?? ''} onChange={(x) => setO({ ...o, categoryId: x.target.value || null })}>
              <option value="">{t('Sin categoría', 'No category')}</option>
              {[...space.categories].sort(byName).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        </div>
      </div>
      <div className="mod">
        <Field label={t('Notas', 'Notes')}><textarea className="textarea" value={o.notes} onChange={(x) => setO({ ...o, notes: x.target.value })} /></Field>
      </div>
    </Drawer>
  );
}

/** Picks interested people for a volunteering: search (accents and case ignored), filter by group,
 * sort by name or by who has volunteered least, and mark many at once. Built for long lists:
 * letter headers when sorted by name, counts on every filter, and full keyboard use. */
function SignUpDrawer({ volunteering: o, onClose }: { volunteering: Opportunity; onClose: () => void }) {
  const { t, edit, notify, busy } = useAde();
  const space = useSpace();
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const [sort, setSort] = useState<'name' | 'least'>('name');
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const signed = useMemo(() => new Set(space.volunteers.filter((v) => v.volunteeringId === o.id).map((v) => v.personId)), [space, o.id]);
  const done = useMemo(() => {
    const m = new Map<string, number>();
    for (const v of space.volunteers) if (v.status === 'completed') m.set(v.personId, (m.get(v.personId) ?? 0) + 1);
    return m;
  }, [space]);
  const groupsOf = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const p of space.people) m.set(p.id, space.groups.filter((g) => isMember(space, p.id, g.id, o.date)).map((g) => g.name).sort());
    return m;
  }, [space, o.date]);
  const pool = useMemo(() => space.people.filter((p) => p.active && !signed.has(p.id)), [space, signed]);
  const inGroup = (pid: string, gid: string) => isMember(space, pid, gid, o.date);
  const groups = [...space.groups].sort(byName).map((g) => ({ ...g, n: pool.filter((p) => inGroup(p.id, g.id)).length })).filter((g) => g.n > 0);
  const shown = pool
    .filter((p) => (!group || inGroup(p.id, group)) && (matches(p.name, query) || (groupsOf.get(p.id) ?? []).some((g) => matches(g, query))))
    .sort((a, b) => (sort === 'least' ? (done.get(a.id) ?? 0) - (done.get(b.id) ?? 0) : 0) || byName(a, b));

  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allShown = shown.length > 0 && shown.every((p) => picked.has(p.id));
  const toggleShown = () => setPicked((s) => {
    const n = new Set(s);
    for (const p of shown) { if (allShown) n.delete(p.id); else n.add(p.id); }
    return n;
  });
  const save = async () => {
    let count = 0;
    for (const id of picked) {
      const name = space.people.find((p) => p.id === id)?.name ?? '';
      const value: Volunteer = { id: newID(), volunteeringId: o.id, personId: id, status: 'interested', notes: '', creditCategoryId: null };
      if (!(await edit({ kind: 'volunteer', value }, t(`Interesado: ${name}`, `Interested: ${name}`), true))) break;
      count += 1;
    }
    if (count) notify(count === 1 ? t(`1 persona apuntada en ${o.name}`, `1 person added to ${o.name}`) : t(`${count} personas apuntadas en ${o.name}`, `${count} people added to ${o.name}`), 'info', count === 1);
    onClose();
  };

  let letter = '';
  return (
    <Drawer title={t('Apuntar interesados', 'Add interested people')} onClose={onClose}
      footer={<>
        <button className="key ghost sm" disabled={picked.size === 0} onClick={() => setPicked(new Set())}>{t('Limpiar', 'Clear')}</button>
        <span className="spacer" />
        <button className="key go" disabled={picked.size === 0 || busy} onClick={save} aria-live="polite">
          {picked.size === 0 ? t('Marca personas', 'Mark people') : picked.size === 1 ? t('Apuntar 1 persona', 'Add 1 person') : t(`Apuntar ${picked.size} personas`, `Add ${picked.size} people`)}
        </button>
      </>}>
      <div onKeyDown={(e) => {
        // Enter in the search box marks the only match, or the first one.
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement && e.target.type !== 'checkbox' && shown[0]) { e.preventDefault(); toggle(shown[0].id); }
      }}>
        <SearchBox value={query} onChange={setQuery} placeholder={t('Buscar por nombre o grupo', 'Search by name or group')} />
      </div>
      {groups.length > 0 && (
        <div className="chips" role="group" aria-label={t('Filtrar por grupo', 'Filter by group')}>
          <button className={`key sm${group ? ' ghost' : ''}`} aria-pressed={!group} onClick={() => setGroup('')}>{t('Todos', 'All')} <kbd>{pool.length}</kbd></button>
          {groups.map((g) => (
            <button key={g.id} className={`key sm${group === g.id ? '' : ' ghost'}`} aria-pressed={group === g.id} onClick={() => setGroup(group === g.id ? '' : g.id)}>{g.name} <kbd>{g.n}</kbd></button>
          ))}
        </div>
      )}
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <Segmented id="signup-sort" value={sort} onChange={(v) => setSort(v as 'name' | 'least')} options={[['name', t('A–Z', 'A–Z')], ['least', t('Menos voluntariados', 'Least volunteered')]]} />
        <label className="check" style={{ fontSize: 13 }}>
          <input type="checkbox" checked={allShown} disabled={shown.length === 0} onChange={toggleShown} />
          {t(`Marcar los ${shown.length} visibles`, `Mark all ${shown.length} shown`)}
        </label>
      </div>
      <div className="mini picker" role="group" aria-label={t('Personas', 'People')}>
        {shown.map((p) => {
          const first = p.name.normalize('NFD').replace(/\p{Diacritic}/gu, '').charAt(0).toUpperCase();
          const header = sort === 'name' && first !== letter ? (letter = first) : null;
          const n = done.get(p.id) ?? 0;
          const gs = groupsOf.get(p.id) ?? [];
          return (
            <div key={p.id}>
              {header && <div className="picker-letter" aria-hidden="true">{header}</div>}
              <label className={`mini-row check${picked.has(p.id) ? ' on' : ''}`}>
                <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} />
                <span className="grow">
                  <span className="n">{p.name}</span>
                  <span className="g">{[gs.join(', ') || t('Sin grupo', 'No group'), n === 1 ? t('1 voluntariado', '1 volunteering') : t(`${n} voluntariados`, `${n} volunteering`)].join(' · ')}</span>
                </span>
              </label>
            </div>
          );
        })}
        {shown.length === 0 && <div className="mini-row soft">{pool.length === 0
          ? t('Todas las personas activas ya están apuntadas.', 'Every active person is already signed up.')
          : t('Nadie coincide con la búsqueda.', 'No one matches the search.')}</div>}
      </div>
    </Drawer>
  );
}
