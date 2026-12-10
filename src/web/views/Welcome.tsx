import { useState } from 'react';
import { localZone } from '../../core/domain';
import { useAde } from '../state';
import { Field } from '../ui';
import { Wordmark } from '../brand';

export function Welcome() {
  const { t, createSpace, importFile, setAuthor, author } = useAde();
  const [name, setName] = useState('');
  const [who, setWho] = useState(author === 'Local' ? '' : author);
  return (
    <div className="welcome">
      <div className="mod scr">
        <div className="lbl"><span>{t('Bienvenida', 'Welcome')}</span><span>v2</span></div>
        <div className="brand-screen"><Wordmark height={96} grid ink="#F4F4F2" off="rgb(255 255 255 / 0.1)" /></div>
        <div className="dots">{Array.from({ length: 30 }, (_, j) => <i key={j} className={j % 7 === 0 ? 'S' : j % 3 === 0 ? 'P' : ''} />)}</div>
        <div className="legend"><span>{t('Personas, eventos, asistencia y voluntariado de un espacio', 'People, events, attendance, and volunteering for one space')}</span></div>
      </div>
      <form className="mod" onSubmit={(e) => {
        e.preventDefault();
        if (who.trim()) setAuthor(who.trim());
        void createSpace(name, localZone());
      }}>
        <div className="lbl"><span>{t('Primer espacio', 'First space')}</span></div>
        <Field label={t('Nombre del espacio', 'Space name')}>
          <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Coro" />
        </Field>
        <Field label={t('Tu nombre', 'Your name')}>
          <input className="input" value={who} onChange={(e) => setWho(e.target.value)} />
        </Field>
        <button className="key go" disabled={!name.trim()}>{t('Crear espacio', 'Create space')} <kbd>↵</kbd></button>
        <label className="key ghost">
          {t('o importar una copia de Adê', 'or import an Adê copy')} <kbd>.json</kbd>
          <input type="file" accept="application/json,.json" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) await importFile(await f.text());
          }} />
        </label>
      </form>
    </div>
  );
}
