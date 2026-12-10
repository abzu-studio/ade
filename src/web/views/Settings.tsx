import { useState } from 'react';
import { localZone } from '../../core/domain';
import { Plus } from 'lucide-react';
import { validTimeZone } from '../../core/rules';
import { Page } from '../motion';
import { useAde, useSpace } from '../state';
import { Field } from '../ui';
import { Head } from '../instrument';
import { Access } from './Access';
import { SourceLink } from '../brand';

export function Settings() {
  const { t, edit, author, setAuthor, locale, setLocale, edition, setEdition, createSpace, notify } = useAde();
  const space = useSpace();
  const [name, setName] = useState(space.name);
  const [zone, setZone] = useState(space.timeZone);
  const [who, setWho] = useState(author);
  const [newSpace, setNewSpace] = useState('');
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [space.timeZone];
  return (
    <Page>
      <Head title={t('Ajustes', 'Settings')} />
      <Access />
      <div className="mods two">
        <div className="mod">
          <div className="lbl"><span>{t('Edición', 'Edition')}</span><span>{t('este navegador', 'this browser')}</span></div>
          <div className="ed-pick">
            {(['blanca', 'negra'] as const).map((ed) => (
              <button key={ed} className={edition === ed ? 'on' : ''} onClick={() => setEdition(ed)}
                style={{ background: ed === 'blanca' ? '#F1F1EF' : '#0B0B0C', color: ed === 'blanca' ? '#141415' : '#F2F2F0', borderColor: edition === ed ? 'var(--sig)' : undefined }}>
                <span className="swatch" style={{ background: '#000', borderColor: 'transparent' }}><i style={{ background: '#12C2B2' }} /><i style={{ background: '#E5336E' }} /><i style={{ background: '#8F8CF0' }} /><i style={{ background: '#F2A900', marginLeft: 'auto', boxShadow: '0 0 8px #F2A900' }} /></span>
                <span className="row" style={{ gap: 8 }}><span className={`led${edition === ed ? ' lit' : ''}`} style={{ '--c': edition === ed ? 'var(--sig)' : '#888' } as React.CSSProperties} />{ed === 'blanca' ? t('Edición blanca', 'White edition') : t('Edición negra', 'Black edition')}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="mod">
          <div className="lbl"><span>{t('Idioma', 'Language')}</span></div>
          <div className="seg" style={{ alignSelf: 'flex-start' }}>
            {([['es', 'Español'], ['en', 'English']] as const).map(([v, label]) => (
              <button key={v} className={locale === v ? 'on' : ''} style={{ '--k': 'var(--sig)' } as React.CSSProperties} onClick={() => setLocale(v)}>
                {locale === v && <span className="knob" />}<span className="led" /><span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="stack">
        <div className="mod">
          <div className="lbl"><span>{t('Espacio', 'Space')}</span></div>
          <Field label={t('Nombre', 'Name')}><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label={t('Zona horaria', 'Time zone')}>
            <select className="select" value={zone} onChange={(e) => setZone(e.target.value)}>
              {(zones.includes(zone) ? zones : [zone, ...zones]).map((z) => <option key={z} value={z}>{z}</option>)}
            </select>
          </Field>
          <div className="row"><span style={{ flex: 1 }} />
            <button className="key go" disabled={(name === space.name && zone === space.timeZone) || !validTimeZone(zone)}
              onClick={() => void edit({ kind: 'settings', name: name.trim(), timeZone: zone }, t('Ajustes del espacio', 'Space settings'))}>{t('Guardar', 'Save')}</button>
          </div>
        </div>
        <div className="mod">
          <div className="lbl"><span>{t('Este navegador', 'This browser')}</span></div>
          <Field label={t('Tu nombre', 'Your name')}>
            <div className="row">
              <input className="input" value={who} onChange={(e) => setWho(e.target.value)} />
              <button className="key" disabled={!who.trim() || who === author} onClick={() => { setAuthor(who.trim()); notify(t('Nombre guardado', 'Name saved')); }}>{t('Guardar', 'Save')}</button>
            </div>
          </Field>
        </div>
        <div className="mod">
          <div className="lbl"><span>{t('Otro espacio', 'Another space')}</span></div>
          <form className="row" onSubmit={async (e) => { e.preventDefault(); if (await createSpace(newSpace.trim(), localZone())) setNewSpace(''); }}>
            <input className="input" value={newSpace} placeholder={t('Nombre del espacio', 'Space name')} onChange={(e) => setNewSpace(e.target.value)} />
            <button className="key" disabled={!newSpace.trim()}><Plus />{t('Crear', 'Create')}</button>
          </form>
        </div>
        <SourceLink label={t('Código de Adê (AGPL-3.0)', 'Adê source code (AGPL-3.0)')} />
      </div>
    </Page>
  );
}
