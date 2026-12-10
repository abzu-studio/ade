import { useState } from 'react';
import { ArrowDown, ArrowUp, Download, Plus, Trash2 } from 'lucide-react';
import { type BlockKind, type DocumentTemplate, type TemplateBlock, makeBlock } from '../../core/domain';
import { Page } from '../motion';
import { useAde, useSpace } from '../state';
import { Empty, Field, Led, byName, useConfirm } from '../ui';
import { Count, Head, Keys, Screen } from '../instrument';
import { PLACEHOLDERS, defaultTemplate } from '../templates';

const readAs = (file: File, mode: 'dataURL') => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = reject;
  if (mode === 'dataURL') r.readAsDataURL(file);
});

export function Documents() {
  const { t, edit } = useAde();
  const space = useSpace();
  const [selected, setSelected] = useState(space.templates[0]?.id ?? '');
  const template = space.templates.find((x) => x.id === selected);
  const create = async () => {
    const tpl = defaultTemplate();
    if (await edit({ kind: 'template', value: tpl }, t(`Crear plantilla: ${tpl.name}`, `Create template: ${tpl.name}`))) setSelected(tpl.id);
  };
  const blocks = space.templates.reduce((n, x) => n + x.blocks.length, 0);
  return (
    <Page>
      <Head title={t('Documentos', 'Documents')}
        actions={<button className="key go" onClick={create}><Plus />{t('Nueva plantilla', 'New template')}</button>} />
      <div className="mods two">
        <Screen label={t('Plantillas · bloques', 'Templates · blocks')} right={`${blocks} ${t('bloques', 'blocks')}`}
          dots={space.templates.flatMap((x) => [...x.blocks.map(() => (x.id === selected ? 'S' : 'P')), '']).slice(0, 30)}
          legend={<><span><b>{PLACEHOLDERS.length}</b> {t('variables', 'variables')}</span></>}>
          <Count value={space.templates.length} /><small> {t('plantillas', 'templates')}</small>
        </Screen>
        <Keys label={t('Plantilla', 'Template')}>
          
          {[...space.templates].sort(byName).map((x) => (
            <button key={x.id} className={`key sm${x.id === selected ? '' : ' ghost'}`} onClick={() => setSelected(x.id)}>
              <span className="row" style={{ gap: 8, minWidth: 0 }}><Led color="var(--sig)" lit={x.id === selected} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{x.name}</span></span><kbd>{x.blocks.length}</kbd>
            </button>
          ))}
        </Keys>
      </div>
      {space.templates.length === 0 ? (
        <div className="list"><Empty title={t('SIN PLANTILLAS', 'NO TEMPLATES')} action={<button className="key sm" onClick={create}><Plus />{t('Nueva plantilla', 'New template')}</button>} /></div>
      ) : template && <Editor key={template.id + JSON.stringify(template).length} initial={template} onDeleted={() => setSelected(space.templates.find((x) => x.id !== template.id)?.id ?? '')} />}
    </Page>
  );
}

function Editor({ initial, onDeleted }: { initial: DocumentTemplate; onDeleted: () => void }) {
  const { t, edit, notify, explain, branch } = useAde();
  const space = useSpace();
  const [tpl, setTpl] = useState(initial);
  const [confirm, ask] = useConfirm();
  const [eventId, setEventId] = useState(() => [...space.events].sort((a, b) => b.date.localeCompare(a.date))[0]?.id ?? '');
  const [personId, setPersonId] = useState('');
  const [periodId, setPeriodId] = useState('');
  const dirty = JSON.stringify(tpl) !== JSON.stringify(initial);
  const event = space.events.find((e) => e.id === eventId);
  const kinds: [BlockKind, string][] = [
    ['text', t('Texto', 'Text')], ['columns', t('Columnas', 'Columns')], ['image', t('Imagen', 'Image')],
    ['participants', t('Participantes', 'Participants')], ['pageBreak', t('Salto de página', 'Page break')],
  ];
  const setBlock = (i: number, b: TemplateBlock) => setTpl({ ...tpl, blocks: tpl.blocks.map((x, j) => (j === i ? b : x)) });
  const move = (i: number, d: number) => {
    const blocks = [...tpl.blocks];
    [blocks[i], blocks[i + d]] = [blocks[i + d], blocks[i]];
    setTpl({ ...tpl, blocks });
  };

  const run = async () => {
    try {
      const { generate } = await import('../pdf');
      const bytes = await generate(space, tpl, { eventId, personId, periodId, revisionId: branch?.heads[0] ?? '' });
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${tpl.name} - ${event?.name ?? ''}.pdf`.replace(/[/\\?%*:|"<>]/g, '-');
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      notify(explain(e), 'error');
    }
  };

  return (
    <div className="grid2" style={{ gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)', alignItems: 'start' }}>
      <div className="stack">
        <div className="card card-pad stack">
          <Field label={t('Nombre', 'Name')}><input className="input" value={tpl.name} onChange={(e) => setTpl({ ...tpl, name: e.target.value })} /></Field>
          <div className="grid2">
            <Field label={t('Margen superior (pt)', 'Top margin (pt)')} hint="24–240"><input className="input" type="number" value={tpl.marginTop} onChange={(e) => setTpl({ ...tpl, marginTop: Number(e.target.value) })} /></Field>
            <Field label={t('Margen inferior (pt)', 'Bottom margin (pt)')} hint="40–240"><input className="input" type="number" value={tpl.marginBottom} onChange={(e) => setTpl({ ...tpl, marginBottom: Number(e.target.value) })} /></Field>
          </div>
          <div className="row">
            <span className="muted" style={{ flex: 1 }}>{tpl.backgroundPDF ? t('Fondo PDF cargado', 'Background PDF loaded') : t('Sin fondo PDF', 'No background PDF')}</span>
            <label className="key sm">{tpl.backgroundPDF ? t('Cambiar fondo', 'Replace background') : t('Subir fondo PDF', 'Upload background PDF')}
              <input type="file" accept="application/pdf" hidden onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) setTpl({ ...tpl, backgroundPDF: (await readAs(f, 'dataURL')).split(',')[1] });
              }} />
            </label>
            {tpl.backgroundPDF && <button className="key sm ghost" onClick={() => setTpl({ ...tpl, backgroundPDF: null })}>{t('Quitar', 'Remove')}</button>}
          </div>
        </div>

        {tpl.blocks.map((b, i) => (
          <div key={b.id} className="card card-pad stack" style={{ gap: 10 }}>
            <div className="row">
              <b style={{ fontSize: 13 }}>{kinds.find(([k]) => k === b.type)?.[1]}</b>
              <div style={{ marginLeft: 'auto' }} className="row">
                <button className="key icon ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Up"><ArrowUp /></button>
                <button className="key icon ghost" disabled={i === tpl.blocks.length - 1} onClick={() => move(i, 1)} aria-label="Down"><ArrowDown /></button>
                <button className="key icon ghost" disabled={tpl.blocks.length === 1} onClick={() => setTpl({ ...tpl, blocks: tpl.blocks.filter((_, j) => j !== i) })} aria-label={t('Quitar', 'Remove')}><Trash2 /></button>
              </div>
            </div>
            {b.type === 'text' && <>
              <textarea className="textarea" value={b.text} onChange={(e) => setBlock(i, { ...b, text: e.target.value })} />
              <div className="row"><span className="muted" style={{ fontSize: 12.5 }}>{t('Tamaño', 'Size')}</span><input className="input" type="number" min={8} max={36} style={{ width: 90 }} value={b.size} onChange={(e) => setBlock(i, { ...b, size: Number(e.target.value) })} /></div>
            </>}
            {b.type === 'columns' && (
              <div className="grid2">
                <textarea className="textarea" value={b.left} onChange={(e) => setBlock(i, { ...b, left: e.target.value })} />
                <textarea className="textarea" value={b.right} onChange={(e) => setBlock(i, { ...b, right: e.target.value })} />
              </div>
            )}
            {b.type === 'image' && (
              <div className="row">
                {b.data ? <img src={b.data} alt="" style={{ height: 48, borderRadius: 6, border: '1px solid var(--line)' }} /> : <span className="faint">{t('Sin imagen', 'No image')}</span>}
                <label className="key sm">{t('Elegir PNG o JPEG', 'Choose PNG or JPEG')}
                  <input type="file" accept="image/png,image/jpeg" hidden onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setBlock(i, { ...b, data: await readAs(f, 'dataURL') });
                  }} />
                </label>
                <span className="muted" style={{ fontSize: 12.5, marginLeft: 'auto' }}>{t('Ancho', 'Width')}</span>
                <input className="input" type="number" min={20} max={500} style={{ width: 90 }} value={b.width} onChange={(e) => setBlock(i, { ...b, width: Number(e.target.value) })} />
              </div>
            )}
            {b.type === 'participants' && <div className="muted">{t('Lista del evento con marca, presentes/denominador y porcentaje.', 'Event roster with mark, present/denominator, and percentage.')}</div>}
            {b.type === 'pageBreak' && <div className="muted">{t('Empieza una página nueva.', 'Starts a new page.')}</div>}
          </div>
        ))}
        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
          {kinds.map(([k, label]) => <button key={k} className="key sm" disabled={tpl.blocks.length >= 200} onClick={() => setTpl({ ...tpl, blocks: [...tpl.blocks, makeBlock(k)] })}><Plus />{label}</button>)}
        </div>
        <div className="row">
          <button className="key ghost danger" onClick={() => ask({
            title: t('¿Eliminar la plantilla?', 'Delete the template?'), body: t('Los PDF ya generados no cambian.', 'PDFs already generated are not affected.'), action: t('Eliminar', 'Delete'),
            run: async () => { if (await edit({ kind: 'delete', collection: 'templates', id: tpl.id }, t(`Eliminar plantilla: ${tpl.name}`, `Delete template: ${tpl.name}`))) onDeleted(); },
          })}><Trash2 />{t('Eliminar', 'Delete')}</button>
          <span style={{ flex: 1 }} />
          <button className="key" disabled={!dirty} onClick={() => setTpl(initial)}>{t('Descartar', 'Discard')}</button>
          <button className="key go" disabled={!dirty} onClick={() => void edit({ kind: 'template', value: tpl }, t(`Editar plantilla: ${tpl.name}`, `Edit template: ${tpl.name}`))}>{t('Guardar plantilla', 'Save template')}</button>
        </div>
      </div>

      <div className="stack" style={{ position: 'sticky', top: 24 }}>
        <div className="card card-pad stack">
          <div className="section-title" style={{ margin: 0 }}>{t('Generar PDF', 'Generate PDF')}</div>
          <Field label={t('Evento', 'Event')}>
            <select className="select" value={eventId} onChange={(e) => { setEventId(e.target.value); setPersonId(''); }}>
              {[...space.events].sort((a, b) => b.date.localeCompare(a.date)).map((e) => <option key={e.id} value={e.id}>{e.date} · {e.name}</option>)}
            </select>
          </Field>
          <Field label={t('Persona (opcional)', 'Person (optional)')}>
            <select className="select" value={personId} onChange={(e) => setPersonId(e.target.value)}>
              <option value="">{t('Toda la lista', 'Whole roster')}</option>
              {(event?.participantIds ?? []).map((id) => space.people.find((p) => p.id === id)!).filter(Boolean).sort(byName).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label={t('Período (opcional)', 'Period (optional)')} hint={t('Sin período, las cifras son de este evento.', 'Without a period, figures are for this event.')}>
            <select className="select" value={periodId} onChange={(e) => setPeriodId(e.target.value)}>
              <option value="">{t('Solo este evento', 'This event only')}</option>
              {space.periods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <button className="key go" disabled={!eventId} onClick={run}><Download />{t('Descargar PDF', 'Download PDF')}</button>
          {dirty && <div className="faint" style={{ fontSize: 12.5 }}>{t('Se usa la plantilla tal como está en pantalla.', 'Uses the template as shown on screen.')}</div>}
        </div>
        <div className="card card-pad">
          <div className="section-title">{t('Variables', 'Variables')}</div>
          <div style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12, lineHeight: 1.8 }} className="muted">
            {PLACEHOLDERS.map((p) => <div key={p}>{`{{${p}}}`}</div>)}
          </div>
        </div>
      </div>
      {confirm}
    </div>
  );
}
