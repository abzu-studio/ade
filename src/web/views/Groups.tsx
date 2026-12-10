import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { type Named, newID, today } from '../../core/domain';
import { isMember } from '../../core/rules';
import { Page, Presence, motion, rise } from '../motion';
import { Count, Dots, Head, Meter, Screen, Stat, spread } from '../instrument';
import { useAde, useSpace } from '../state';
import { Drawer, Empty, Field, byName, formatDate, two, useConfirm } from '../ui';

export function Groups() {
  const { t } = useAde();
  const space = useSpace();
  const [open, setOpen] = useState<Named | null>(null);
  const d = today();
  const blank = (): Named => ({ id: newID(), name: '' });
  const groups = [...space.groups].sort(byName);
  const members = (gid: string) => space.people.filter((p) => isMember(space, p.id, gid, d));
  const inAny = space.people.filter((p) => groups.some((g) => isMember(space, p.id, g.id, d)));
  const loose = space.people.filter((p) => p.active && !inAny.includes(p));
  const people = [...space.people].sort((a, b) => Number(inAny.includes(b)) - Number(inAny.includes(a)));
  const cols = { '--cols': '34px minmax(0,1fr) 100px 56px 70px', '--cols-sm': '28px minmax(0,1fr) 48px' } as React.CSSProperties;
  return (
    <Page>
      <Head title={t('Grupos', 'Groups')}
        actions={<button className="key go" onClick={() => setOpen(blank())}><Plus />{t('Nuevo grupo', 'New group')}</button>} />
      <div className="mods">
        <Screen label={t('Personas en algún grupo hoy', 'People in a group today')} right={`${inAny.length}/${space.people.length}`}
          dots={spread(people, (p) => (inAny.includes(p) ? 'S' : ''))}
          legend={<><span><b>{groups.length}</b> {t('grupos', 'groups')}</span><span><b>{space.memberships.length}</b> {t('membresías', 'memberships')}</span></>}>
          <Count value={inAny.length} /><small> {t('miembros', 'members')}</small>
        </Screen>
        <Meter label={t('Miembros hoy', 'Members today')} empty={t('Sin grupos', 'No groups')}
          rows={groups.map((g) => ({ key: g.id, name: g.name, value: members(g.id).length, max: Math.max(1, space.people.length) }))} />
        <Stat label={t('Sin grupo', 'No group')} value={<Count value={loose.length} />} />
      </div>
      {groups.length ? (
        <div className="list">
          <div className="lh" style={cols}><span>N.º</span><span>{t('Grupo', 'Group')}</span><span className="hide-sm">{t('Proporción', 'Share')}</span><span className="right">{t('Hoy', 'Today')}</span><span className="right hide-sm">{t('Histórico', 'All time')}</span></div>
          {groups.map((g, i) => {
            const n = members(g.id).length;
            return (
              <motion.div key={g.id} className="lr click" style={cols} onClick={() => setOpen(g)} {...rise(i)}>
                <span className="no">{two(i + 1)}</span>
                <span className="n">{g.name}</span>
                <span className="meter-dots hide-sm">{Array.from({ length: 10 }, (_, j) => <i key={j} style={j < Math.round((space.people.length ? n / space.people.length : 0) * 10) ? { background: 'var(--sig)' } : undefined} />)}</span>
                <span className="dotnum right" style={{ fontSize: 22 }}>{two(n)}</span>
                <span className="mono soft right hide-sm">{new Set(space.memberships.filter((m) => m.groupId === g.id).map((m) => m.personId)).size}</span>
              </motion.div>
            );
          })}
        </div>
      ) : <div className="list"><Empty title={t('SIN GRUPOS', 'NO GROUPS')} action={<button className="key sm" onClick={() => setOpen(blank())}><Plus />{t('Nuevo grupo', 'New group')}</button>} /></div>}
      <Presence>{open && <GroupDrawer key={open.id} initial={open} onClose={() => setOpen(null)} />}</Presence>
    </Page>
  );
}

function GroupDrawer({ initial, onClose }: { initial: Named; onClose: () => void }) {
  const { t, edit, locale } = useAde();
  const space = useSpace();
  const exists = space.groups.some((g) => g.id === initial.id);
  const [g, setG] = useState(initial);
  const [confirm, ask] = useConfirm();
  const [person, setPerson] = useState('');
  const [start, setStart] = useState(today());
  const members = space.memberships.filter((m) => m.groupId === g.id)
    .map((m) => ({ m, p: space.people.find((p) => p.id === m.personId)! }))
    .sort((a, b) => byName(a.p, b.p) || a.m.start.localeCompare(b.m.start));
  const candidates = space.people.filter((p) => p.active && !isMember(space, p.id, g.id, start)).sort(byName);
  const now = today();
  const todayCount = space.people.filter((p) => isMember(space, p.id, g.id, now)).length;

  return (
    <Drawer
      title={exists ? g.name : t('Nuevo grupo', 'New group')}
      onClose={onClose}
      footer={<>
        {exists && <button className="key ghost danger" onClick={() => ask({
          title: t('¿Eliminar el grupo?', 'Delete the group?'),
          body: t('Solo se puede eliminar si no tiene membresías.', 'Only possible when it has no memberships.'),
          action: t('Eliminar', 'Delete'),
          run: async () => { if (await edit({ kind: 'delete', collection: 'groups', id: g.id }, t(`Eliminar grupo: ${g.name}`, `Delete group: ${g.name}`))) onClose(); },
        })}><Trash2 />{t('Eliminar', 'Delete')}</button>}
        <span className="spacer" />
        <button className="key ghost" onClick={onClose}>{t('Cerrar', 'Close')}</button>
        <button className="key go" onClick={async () => {
          if (await edit({ kind: 'group', value: { ...g, name: g.name.trim() } }, exists ? t(`Editar grupo: ${g.name}`, `Edit group: ${g.name}`) : t(`Crear grupo: ${g.name}`, `Create group: ${g.name}`)) && !exists) onClose();
        }}>{t('Guardar', 'Save')}</button>
      </>}
    >
      <Field label={t('Nombre', 'Name')}><input className="input" autoFocus={!exists} value={g.name} onChange={(e) => setG({ ...g, name: e.target.value })} /></Field>
      {exists && <>
        <div className="mod scr">
          <div className="lbl"><span>{t('Miembros hoy', 'Members today')}</span><span>{todayCount}/{space.people.length}</span></div>
          <div className="big"><Count value={todayCount} /><small> {t('hoy', 'today')}</small></div>
          <Dots lit={spread([...space.people].sort((a, b) => Number(isMember(space, b.id, g.id, now)) - Number(isMember(space, a.id, g.id, now))), (p) => (isMember(space, p.id, g.id, now) ? 'S' : ''))} />
          <div className="legend"><span><b>{new Set(members.map(({ p }) => p.id)).size}</b> {t('en total', 'all time')}</span><span><b>{members.filter(({ m }) => m.end !== null && m.end < now).length}</b> {t('terminadas', 'ended')}</span></div>
        </div>
        <div className="mod">
          <div className="lbl"><span>{t('Añadir miembro', 'Add member')}</span></div>
          <div className="row" style={{ gap: 6 }}>
            <select className="select" value={person} onChange={(e) => setPerson(e.target.value)}>
              <option value="">{t('Elegir persona…', 'Choose a person…')}</option>
              {candidates.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} style={{ width: 150 }} />
            <button className="key icon go" disabled={!person} aria-label={t('Añadir', 'Add')} onClick={async () => {
              const name = space.people.find((p) => p.id === person)?.name ?? '';
              if (await edit({ kind: 'membership', value: { id: newID(), personId: person, groupId: g.id, start, end: null } }, t(`Añadir a ${g.name}: ${name}`, `Add to ${g.name}: ${name}`))) setPerson('');
            }}><Plus /></button>
          </div>
        </div>
        <div className="mod">
          <div className="lbl"><span>{t('Miembros', 'Members')}</span><span>{members.length}</span></div>
          {members.length === 0 && <div className="rs">{t('Sin miembros todavía.', 'No members yet.')}</div>}
          {members.map(({ m, p }) => {
            const open = m.end === null || m.end >= now;
            return (
              <div className="row" key={m.id} style={{ gap: 8 }}>
                <span className={`led${open ? ' lit' : ''}`} style={{ '--c': open ? 'var(--sig)' : 'var(--soft)' } as React.CSSProperties} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div>{p.name}</div>
                  <div className="when">{formatDate(m.start, locale)} → {m.end ? formatDate(m.end, locale) : t('sin fin', 'ongoing')}</div>
                </div>
                {m.end === null && <button className="key sm ghost" onClick={() => void edit({ kind: 'membership', value: { ...m, end: now < m.start ? m.start : now } }, t(`Terminar membresía: ${p.name}`, `End membership: ${p.name}`))}>{t('Terminar hoy', 'End today')}</button>}
                <button className="key icon ghost" aria-label={t('Quitar', 'Remove')} onClick={() => void edit({ kind: 'delete', collection: 'memberships', id: m.id }, t(`Quitar membresía: ${p.name}`, `Remove membership: ${p.name}`))}><Trash2 /></button>
              </div>
            );
          })}
        </div>
      </>}
      {confirm}
    </Drawer>
  );
}
