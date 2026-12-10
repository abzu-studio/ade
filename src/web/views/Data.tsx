import { useEffect, useState } from 'react';
import { Database, Download, Upload } from 'lucide-react';
import { Page } from '../motion';
import { cutoverReady, download, downloadArchive } from '../engine';
import { useUser } from '../Gate';
import { useAde } from '../state';
import { useConfirm } from '../ui';
import { Count, Head, Keys, Screen, Stat } from '../instrument';

export function DataView() {
  const { t, importFile, notify, spaces, space, storage, cutover } = useAde();
  const session = useUser();
  const admin = session?.user.role === 'admin' && !session.local;
  const [ready, setReady] = useState(false);
  const [confirm, ask] = useConfirm();
  useEffect(() => { if (admin && storage === 'json') void cutoverReady().then(setReady); }, [admin, storage]);
  const records = space ? space.people.length + space.groups.length + space.memberships.length + space.periods.length + space.components.length
    + space.categories.length + space.events.length + space.attendance.length + space.volunteering.length + space.volunteers.length + space.templates.length : 0;
  const revisions = spaces.reduce((n, s) => n + s.revisions.length, 0);
  const parts = space ? [
    ['P', space.people.length], ['S', space.events.length], ['E', space.attendance.length], ['A', space.volunteering.length],
  ] as const : [];
  const dots: string[] = [];
  for (const [k, n] of parts) for (let j = 0; j < Math.round((records ? n / records : 0) * 30); j++) dots.push(k);
  return (
    <Page>
      <Head title={t('Datos', 'Data')} />
      <div className="mods">
        <Screen label={t('Registros en este espacio', 'Records in this space')} right={storage === 'mysql' ? 'MYSQL' : 'JSON V2'} dots={dots}
          legend={space && <><span><b>{space.people.length}</b> {t('personas', 'people')}</span><span><b>{space.events.length}</b> {t('eventos', 'events')}</span><span><b>{space.attendance.length}</b> {t('marcas', 'marks')}</span><span><b>{space.volunteering.length}</b> {t('voluntariados', 'volunteering')}</span></>}>
          <Count value={records} pad={3} />
        </Screen>
        <Keys label={t('Copia', 'Copy')}>
          <a className="key go" href="#" onClick={(e) => { e.preventDefault(); download(); }}><span className="row" style={{ gap: 8 }}><Download size={15} />{t('Exportar', 'Export')}</span><kbd>.json</kbd></a>
          <label className="key"><span className="row" style={{ gap: 8 }}><Upload size={15} />{t('Importar', 'Import')}</span><kbd>.json</kbd>
            <input type="file" accept="application/json,.json" hidden onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f && await importFile(await f.text())) notify(t('Importación completada', 'Import complete'));
            }} />
          </label>
          {storage === 'mysql' && (
            <a className="key" href="#" onClick={(e) => { e.preventDefault(); void downloadArchive().catch((err) => notify(String((err as Error).message), 'error')); }}>
              <span className="row" style={{ gap: 8 }}><Download size={15} />{t('Historial anterior', 'Earlier history')}</span><kbd>.json</kbd></a>
          )}
          {ready && (
            <button className="key" onClick={() => ask({
              title: t('¿Pasar a MySQL?', 'Switch to MySQL?'),
              body: t('El JSON queda como archivo de solo lectura.', 'The JSON stays as a read-only archive.'),
              action: 'MySQL',
              run: async () => { if (await cutover()) { setReady(false); notify('MySQL'); } },
            })}><span className="row" style={{ gap: 8 }}><Database size={15} />MySQL</span></button>
          )}
        </Keys>
        <Stat label={t('Espacios · revisiones', 'Spaces · revisions')} value={<><Count value={spaces.length} /><small>/{revisions}</small></>}
        />
      </div>
      {confirm}
    </Page>
  );
}
