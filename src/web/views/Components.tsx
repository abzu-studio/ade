import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { type Named, newID } from '../../core/domain';
import { Page, Presence, motion, rise } from '../motion';
import { Count, Head, Meter, Screen, Stat, spread } from '../instrument';
import { useAde, useSpace } from '../state';
import { Drawer, Empty, Field, byName, two, useConfirm } from '../ui';

const TONES = ['var(--sig)', 'var(--P)', 'var(--E)', 'var(--A)'];
const DOT = ['S', 'P', 'E', 'A'];

export function Components() {
  const { t } = useAde();
  const space = useSpace();
  const [open, setOpen] = useState<Named | null>(null);
  const blank = (): Named => ({ id: newID(), name: '' });
  const comps = [...space.components].sort(byName);
  const idx = (id: string) => comps.findIndex((c) => c.id === id);
  const events = [...space.events].sort((a, b) => idx(a.componentId) - idx(b.componentId));
  const count = (id: string) => space.events.filter((e) => e.componentId === id).length;
  return (
    <Page>
      <Head title={t('Componentes', 'Components')}
        actions={<button className="key go" onClick={() => setOpen(blank())}><Plus />{t('Nuevo componente', 'New component')}</button>} />
      <div className="mods">
        <Screen label={t('Eventos por componente', 'Events by component')} right={`${space.categories.length} ${t('cat.', 'cat.')}`}
          dots={spread(events, (e) => DOT[idx(e.componentId) % 4])}
          legend={comps.map((c, i) => <span key={c.id}><b style={{ color: TONES[i % 4] }}>●</b> {c.name} <b>{count(c.id)}</b></span>)}>
          <Count value={comps.length} /><small> {t('componentes', 'components')}</small>
        </Screen>
        <Meter label={t('Categorías', 'Categories')} empty={t('Sin componentes', 'No components')}
          rows={comps.map((c, i) => ({ key: c.id, name: c.name, value: space.categories.filter((x) => x.componentId === c.id).length, max: Math.max(1, space.categories.length), tone: TONES[i % 4] }))} />
        <Stat label={t('Sin categoría', 'No category')} value={<Count value={space.events.filter((e) => e.categoryId === null).length} />} />
      </div>
      {comps.length ? (
        <div className="mods" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
          {comps.map((c, i) => {
            const cats = space.categories.filter((x) => x.componentId === c.id).sort(byName);
            return (
              <motion.div key={c.id} className="mod" style={{ cursor: 'pointer' }} onClick={() => setOpen(c)} {...rise(i)}>
                <div className="lbl"><span className="row" style={{ gap: 8 }}><span className="led lit" style={{ '--c': TONES[i % 4] } as React.CSSProperties} />{two(i + 1)}</span><span>{count(c.id)} {t('eventos', 'events')}</span></div>
                <div style={{ fontSize: 22, fontWeight: 500, letterSpacing: '-0.02em' }}>{c.name}</div>
                <div className="chips">
                  {cats.length ? cats.map((x) => <span key={x.id} className="pill">{x.name} <span className="mono soft">{space.events.filter((e) => e.categoryId === x.id).length}</span></span>) : <span className="rs">{t('Sin categorías', 'No categories')}</span>}
                </div>
              </motion.div>
            );
          })}
        </div>
      ) : <div className="list"><Empty title={t('SIN COMPONENTES', 'NO COMPONENTS')} action={<button className="key sm" onClick={() => setOpen(blank())}><Plus />{t('Nuevo componente', 'New component')}</button>} /></div>}
      <Presence>{open && <ComponentDrawer key={open.id} initial={open} onClose={() => setOpen(null)} />}</Presence>
    </Page>
  );
}

function ComponentDrawer({ initial, onClose }: { initial: Named; onClose: () => void }) {
  const { t, edit } = useAde();
  const space = useSpace();
  const exists = space.components.some((c) => c.id === initial.id);
  const [c, setC] = useState(initial);
  const [category, setCategory] = useState('');
  const [confirm, ask] = useConfirm();
  const cats = space.categories.filter((x) => x.componentId === c.id).sort(byName);
  return (
    <Drawer
      title={exists ? c.name : t('Nuevo componente', 'New component')}
      onClose={onClose}
      footer={<>
        {exists && <button className="key ghost danger" onClick={() => ask({
          title: t('¿Eliminar el componente?', 'Delete the component?'), body: t('Solo si no tiene categorías ni eventos.', 'Only when it has no categories or events.'), action: t('Eliminar', 'Delete'),
          run: async () => { if (await edit({ kind: 'delete', collection: 'components', id: c.id }, t(`Eliminar componente: ${c.name}`, `Delete component: ${c.name}`))) onClose(); },
        })}><Trash2 />{t('Eliminar', 'Delete')}</button>}
        <span className="spacer" />
        <button className="key ghost" onClick={onClose}>{t('Cerrar', 'Close')}</button>
        <button className="key go" onClick={async () => {
          if (await edit({ kind: 'component', value: { ...c, name: c.name.trim() } }, exists ? t(`Editar componente: ${c.name}`, `Edit component: ${c.name}`) : t(`Crear componente: ${c.name}`, `Create component: ${c.name}`)) && !exists) onClose();
        }}>{t('Guardar', 'Save')}</button>
      </>}
    >
      <Field label={t('Nombre', 'Name')}><input className="input" autoFocus={!exists} value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} /></Field>
      {exists && <>
        <div className="divider" />
        <div className="section-title">{t('Categorías', 'Categories')}</div>
        <form className="row" onSubmit={async (e) => {
          e.preventDefault();
          if (await edit({ kind: 'category', value: { id: newID(), name: category.trim(), componentId: c.id } }, t(`Crear categoría: ${category}`, `Create category: ${category}`))) setCategory('');
        }}>
          <input className="input" value={category} placeholder={t('Nueva categoría', 'New category')} onChange={(e) => setCategory(e.target.value)} />
          <button className="key" disabled={!category.trim()}><Plus /></button>
        </form>
        {cats.length > 0 && (
          <div className="list">
            {cats.map((x) => (
              <div className="list-row" key={x.id}>
                <input className="input" defaultValue={x.name} style={{ border: 0, padding: 0, height: 24, boxShadow: 'none' }}
                  onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== x.name) void edit({ kind: 'category', value: { ...x, name } }, t(`Renombrar categoría: ${name}`, `Rename category: ${name}`)); }} />
                <span className="faint num" style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>{space.events.filter((e) => e.categoryId === x.id).length} {t('eventos', 'events')}</span>
                <button className="key icon ghost" aria-label={t('Eliminar', 'Delete')} onClick={() => void edit({ kind: 'delete', collection: 'categories', id: x.id }, t(`Eliminar categoría: ${x.name}`, `Delete category: ${x.name}`))}><Trash2 /></button>
              </div>
            ))}
          </div>
        )}
      </>}
      {confirm}
    </Drawer>
  );
}
