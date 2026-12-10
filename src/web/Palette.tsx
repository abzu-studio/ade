import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAde, useRoute, useSpace } from './state';
import { formatDate, matches, statusColor } from './ui';
import { motion } from 'motion/react';
import { spring } from './motion';

export function Palette({ onClose }: { onClose: () => void }) {
  const { t, locale } = useAde();
  const space = useSpace();
  const [, go] = useRoute();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);

  const items = useMemo(() => {
    const sections = [
      ['overview', t('Resumen', 'Overview')], ['events', t('Eventos', 'Events')], ['volunteering', t('Voluntariado', 'Volunteering')], ['people', t('Personas', 'People')],
      ['groups', t('Grupos', 'Groups')], ['periods', t('Períodos', 'Periods')], ['components', t('Componentes', 'Components')],
      ['participation', t('Participación', 'Participation')], ['documents', t('Documentos', 'Documents')],
      ['history', t('Historial', 'History')], ['data', t('Datos', 'Data')], ['settings', t('Ajustes', 'Settings')],
    ].map(([path, name]) => ({ key: 's' + path, name, kind: t('Sección', 'Section'), path, tone: '' }));
    const events = [...space.events].sort((a, b) => b.date.localeCompare(a.date))
      .map((e) => ({ key: 'e' + e.id, name: e.name, kind: formatDate(e.date, locale), path: `events/${e.id}`, tone: statusColor[e.status] }));
    const volunteering = [...space.volunteering].sort((a, b) => b.date.localeCompare(a.date))
      .map((o) => ({ key: 'v' + o.id, name: o.name, kind: t('Voluntariado', 'Volunteering') + ' · ' + formatDate(o.date, locale), path: `volunteering/${o.id}`, tone: o.status === 'open' ? 'var(--sig)' : o.status === 'closed' ? 'var(--P)' : 'var(--A)' }));
    const people = space.people.map((p) => ({ key: 'p' + p.id, name: p.name, kind: t('Persona', 'Person'), path: `people?${p.id}`, tone: p.active ? 'var(--P)' : 'var(--soft)' }));
    const all = [...sections, ...events, ...volunteering, ...people];
    return (query ? all.filter((i) => matches(i.name, query)) : all).slice(0, 40);
  }, [space, query, t, locale]);

  const open = (path: string) => {
    const [base, person] = path.split('?');
    if (person) sessionStorage.setItem('ade-open-person', person);
    go(base);
    onClose();
  };

  return createPortal(
    <>
      <motion.div className="scrim" style={{ zIndex: 30 }} onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
      <motion.div className="palette" role="dialog" style={{ x: '-50%' }}
        initial={{ opacity: 0, y: -10, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.98, transition: { duration: 0.15 } }} transition={spring}>
        <div className="lbl"><span>{t('Buscar', 'Search')}</span><span>↑↓ · ↵ · esc</span></div>
        <input
          autoFocus value={query} placeholder={t('Buscar personas, eventos o secciones', 'Search people, events, or sections')}
          onChange={(e) => { setQuery(e.target.value); setIndex(0); }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(i + 1, items.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(i - 1, 0)); }
            if (e.key === 'Enter' && items[index]) open(items[index].path);
          }}
        />
        <ul>
          {items.map((item, i) => (
            <li key={item.key} onMouseEnter={() => setIndex(i)} onClick={() => open(item.path)}>
              {i === index && <motion.div layoutId="palette-hl" className="hl" transition={{ ...spring, stiffness: 600 }} />}
              <span className="led" style={{ '--c': item.tone, opacity: item.tone ? 1 : 0 } as React.CSSProperties} />
              <span>{item.name}</span><span className="kind">{item.kind}</span>
            </li>
          ))}
          {items.length === 0 && <li className="muted">{t('Sin resultados', 'No results')}</li>}
        </ul>
      </motion.div>
    </>,
    document.body,
  );
}
