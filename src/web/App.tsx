import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Menu, Search, Undo2 } from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { spring } from './motion';
import { Wordmark } from './brand';
import { useAde, useRoute } from './state';
import { Overview } from './views/Overview';
import { Welcome } from './views/Welcome';
// Every section but the overview loads when it is first opened, so the first screen downloads only itself.
const Palette = lazy(() => import('./Palette').then((m) => ({ default: m.Palette })));
const People = lazy(() => import('./views/People').then((m) => ({ default: m.People })));
const Groups = lazy(() => import('./views/Groups').then((m) => ({ default: m.Groups })));
const Periods = lazy(() => import('./views/Periods').then((m) => ({ default: m.Periods })));
const Components = lazy(() => import('./views/Components').then((m) => ({ default: m.Components })));
const Events = lazy(() => import('./views/Events').then((m) => ({ default: m.Events })));
const Volunteering = lazy(() => import('./views/Volunteering').then((m) => ({ default: m.Volunteering })));
const EventDetail = lazy(() => import('./views/EventDetail').then((m) => ({ default: m.EventDetail })));
const ParticipationView = lazy(() => import('./views/Participation').then((m) => ({ default: m.ParticipationView })));
const Documents = lazy(() => import('./views/Documents').then((m) => ({ default: m.Documents })));
const HistoryView = lazy(() => import('./views/History').then((m) => ({ default: m.HistoryView })));
const DataView = lazy(() => import('./views/Data').then((m) => ({ default: m.DataView })));
const Settings = lazy(() => import('./views/Settings').then((m) => ({ default: m.Settings })));

const JUMPS: Record<string, string> = { h: 'overview', e: 'events', p: 'people', g: 'groups', d: 'documents', a: 'participation', v: 'volunteering' };

export function App() {
  const ade = useAde();
  const { t, space, branch, loaded, failure } = ade;
  const [route, go] = useRoute();
  const [palette, setPalette] = useState(false);
  const [menu, setMenu] = useState(false);
  const gPressed = useRef(false);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable]');
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((v) => !v); }
      if (typing) return;
      // G then a letter jumps to a section, like the keys printed beside each item.
      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (gPressed.current && JUMPS[k]) { e.preventDefault(); gPressed.current = false; go(JUMPS[k]); return; }
        gPressed.current = k === 'g';
        if (gPressed.current) window.setTimeout(() => { gPressed.current = false; }, 900);
      }
      // "/" jumps to the page's search; N presses the page's primary key (new event, new person…).
      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key === '/') {
        const box = document.querySelector<HTMLInputElement>('.search input');
        if (box) { e.preventDefault(); box.focus(); return; }
      }
      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'n' && !gPressed.current && !route[1]) {
        const key = document.querySelector<HTMLButtonElement>('.title .actions .key.go');
        if (key) { e.preventDefault(); key.click(); return; }
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        void (e.shiftKey ? ade.redo() : ade.undo());
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [ade, go, route]);
  useEffect(() => setMenu(false), [route]);
  useEffect(() => { document.title = space ? `${space.name} · Adê` : 'Adê'; }, [space]);

  // No icons, counts or group labels: the words carry the navigation, gaps carry the grouping.
  const nav = useMemo(() => space ? [
    [{ id: 'overview', label: t('Hoy', 'Today'), kbd: 'G H' }],
    [
      { id: 'events', label: t('Eventos', 'Events'), kbd: 'G E' },
      { id: 'volunteering', label: t('Voluntariado', 'Volunteering'), kbd: 'G V' },
      { id: 'people', label: t('Personas', 'People'), kbd: 'G P' },
      { id: 'groups', label: t('Grupos', 'Groups'), kbd: 'G G' },
      { id: 'periods', label: t('Períodos', 'Periods') },
      { id: 'components', label: t('Componentes', 'Components') },
    ],
    [
      { id: 'participation', label: t('Participación', 'Participation'), kbd: 'G A' },
      { id: 'documents', label: t('Documentos', 'Documents'), kbd: 'G D' },
    ],
    [
      { id: 'history', label: t('Historial', 'History'), alert: branch?.conflicted },
      { id: 'data', label: t('Datos', 'Data') },
      { id: 'settings', label: t('Ajustes', 'Settings') },
    ],
  ] : [], [space, branch, t]);

  const flat = nav.flat();
  const currentIndex = Math.max(0, flat.findIndex((item) => item.id === (route[0] ?? 'overview')));
  const current = flat[currentIndex];

  if (!loaded) {
    return (
      <div className="boot">
        <div className="mod scr">
          <div className="lbl"><span>Adê</span><span>{failure ? 'ERROR' : t('Encendiendo', 'Starting')}</span></div>
          <div className="brand-screen">{failure ? <div className="big" style={{ color: 'var(--A)' }}>ERR</div> : <Wordmark height={88} grid ink="#F4F4F2" off="rgb(255 255 255 / 0.1)" />}</div>
          <div className="dots">{Array.from({ length: 30 }, (_, j) => <i key={j} style={failure ? { background: 'var(--A)', animation: 'none' } : { animationDelay: `${j * 40}ms` }} />)}</div>
          {failure && <div className="legend"><span>{t('No se pudo cargar', 'Could not load')}: {failure}</span></div>}
        </div>
      </div>
    );
  }
  if (!branch) return <Welcome />;
  if (!space) {
    // Conflicted with no single visible revision is impossible (heads[0] always resolves), but stay safe.
    return <Suspense fallback={null}><HistoryView /></Suspense>;
  }

  const section = route[0] ?? 'overview';
  let view;
  switch (section) {
    case 'people': view = <People />; break;
    case 'groups': view = <Groups />; break;
    case 'periods': view = <Periods />; break;
    case 'components': view = <Components />; break;
    case 'events': view = route[1] && route[1] !== 'new' ? <EventDetail id={route[1]} tab={route[2]} /> : <Events />; break;
    case 'volunteering': view = <Volunteering />; break;
    case 'participation': view = <ParticipationView />; break;
    case 'documents': view = <Documents />; break;
    case 'history': view = <HistoryView />; break;
    case 'data': view = <DataView />; break;
    case 'settings': view = <Settings />; break;
    default: view = <Overview />;
  }

  return (
    <MotionConfig reducedMotion="user" transition={spring}>
    <div className="shell">
      <nav className={`side${menu ? ' open' : ''}`}>

        {/* The device's channel display: which section is tuned, as a numbered channel. */}
        <div className="tuner">
          <div className="tuner-top">
            {ade.spaces.length > 1 ? (
              <select className="tuner-space" value={branch.id} onChange={(e) => { ade.openSpace(e.target.value); go('overview'); }} aria-label={t('Cambiar de espacio', 'Switch space')}>
                {ade.spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            ) : <span className="tuner-space">{space.name}</span>}
            <span>CH {String(currentIndex + 1).padStart(2, '0')}/{flat.length}</span>
          </div>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={current?.id} className="tuner-read"
              initial={{ opacity: 0, y: 6, filter: 'blur(2px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>
              <span className="tuner-ch">{String(currentIndex + 1).padStart(2, '0')}</span>
              <span className="tuner-name">{current?.label}</span>
            </motion.div>
          </AnimatePresence>
          <div className="tuner-scale">{flat.map((item, i) => <i key={item.id} className={i === currentIndex ? 'on' : i < currentIndex ? 'past' : ''} />)}</div>
        </div>

        {/* Channels on a dotted rail; the pilot slides along it to the tuned one. */}
        <div className="rail">
          {nav.map((group, gi) => (
            <div key={gi} className="rail-group">
              {group.map((item) => {
                const on = section === item.id;
                const n = flat.findIndex((f) => f.id === item.id) + 1;
                return (
                  <button key={item.id} className={`channel${on ? ' on' : ''}`} onClick={() => go(item.id)} aria-current={on ? 'page' : undefined}>
                    <span className="node">{on && <motion.span layoutId="rail-pilot" className="pilot" transition={spring} />}</span>
                    <span className="ch">{String(n).padStart(2, '0')}</span>
                    <span className="label">{item.label}</span>
                    {'alert' in item && item.alert ? <span className="led alert lit" /> : 'kbd' in item ? <kbd>{item.kbd}</kbd> : null}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        {/* Controls: search on its own wide key; below, two switches and an undo key. */}
        <div className="deck">
          <button className="deck-search" onClick={() => setPalette(true)}>
            <Search size={15} /><span>{t('Buscar', 'Search')}</span><kbd>⌘K</kbd>
          </button>
          <div className="deck-row">
            <div className="deck-switch" role="group" aria-label={t('Idioma', 'Language')}>
              {(['es', 'en'] as const).map((v) => (
                <button key={v} className={ade.locale === v ? 'on' : ''} onClick={() => ade.setLocale(v)}>
                  {ade.locale === v && <motion.span layoutId="deck-lang" className="knob" transition={spring} />}<span>{v.toUpperCase()}</span>
                </button>
              ))}
            </div>
            <div className="deck-switch" role="group" aria-label={t('Edición', 'Edition')}>
              {(['blanca', 'negra'] as const).map((v) => (
                <button key={v} className={ade.edition === v ? 'on' : ''} title={v === 'blanca' ? t('Edición blanca', 'White edition') : t('Edición negra', 'Black edition')} onClick={(e) => {
                  if (ade.edition === v) return;
                  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
                  if (!doc.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) { ade.setEdition(v); return; }
                  document.documentElement.style.setProperty('--vt-x', `${e.clientX}px`);
                  document.documentElement.style.setProperty('--vt-y', `${e.clientY}px`);
                  doc.startViewTransition(() => { flushSync(() => ade.setEdition(v)); document.documentElement.dataset.ed = v; });
                }}>
                  {ade.edition === v && <motion.span layoutId="deck-ed" className="knob" transition={spring} />}<i className={`sw ${v === 'blanca' ? 'w' : 'b'}`} />
                </button>
              ))}
            </div>
            <button className="deck-undo" disabled={!ade.canUndo || ade.busy} onClick={() => ade.undo()} title={t('Deshacer (⌘Z)', 'Undo (⌘Z)')} aria-label={t('Deshacer', 'Undo')}><Undo2 size={15} /></button>
          </div>
        </div>
      </nav>
      <AnimatePresence>{menu && <motion.div key="scrim" className="scrim" style={{ zIndex: 24 }} onClick={() => setMenu(false)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />}</AnimatePresence>
      <main className="main">
        <div className="mobile-bar">
          <button className="key icon ghost" onClick={() => setMenu(true)} aria-label="Menu"><Menu /></button>
          <span className="mono" style={{ fontWeight: 500 }}>{space.name}</span>
          <button className="key icon ghost" style={{ marginLeft: 'auto' }} onClick={() => setPalette(true)} aria-label={t('Buscar', 'Search')}><Search /></button>
        </div>
        <div key={section + (route[1] ?? '')}><Suspense fallback={null}>{view}</Suspense></div>
      </main>
      <Suspense fallback={null}><AnimatePresence>{palette && <Palette key="palette" onClose={() => setPalette(false)} />}</AnimatePresence></Suspense>
      <div className="toasts" aria-live="polite">
        <AnimatePresence initial={false}>
          {ade.toasts.map((toast) => (
            <motion.div key={toast.id} layout className={`toast ${toast.tone}`}
              initial={{ opacity: 0, y: 12, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, transition: { duration: 0.15 } }}>
              <span className="led lit" />
              <span>{toast.text}</span>
              {toast.undo && ade.canUndo && <button onClick={() => { ade.dismiss(toast.id); void ade.undo(); }}>{t('Deshacer', 'Undo')}</button>}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
    </MotionConfig>
  );
}
