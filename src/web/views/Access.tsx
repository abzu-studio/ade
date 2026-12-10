// Your account, and (for administrators) the people who can sign in.
import { useEffect, useState } from 'react';
import { LogOut, Plus, Trash2 } from 'lucide-react';
import * as auth from '../auth';
import { useUser } from '../Gate';
import { useAde } from '../state';
import { Field, useConfirm } from '../ui';
import { motion, rise, spring } from '../motion';

const ROLE_TONE: Record<auth.Role, string> = { admin: 'var(--sig)', editor: 'var(--P)', viewer: 'var(--soft)' };

export function Access() {
  const { t, notify } = useAde();
  const session = useUser();
  const [list, setList] = useState<auth.User[]>([]);
  const [form, setForm] = useState({ name: '', email: '', role: 'editor' as auth.Role });
  const [issued, setIssued] = useState<{ email: string; password: string } | null>(null);
  const [pw, setPw] = useState({ current: '', next: '' });
  const [confirm, ask] = useConfirm();
  const roleName = (r: auth.Role) => ({ admin: t('Administración', 'Admin'), editor: t('Edición', 'Editor'), viewer: t('Lectura', 'Viewer') })[r];
  const fail = (e: unknown) => notify((e as Error).message, 'error');

  const isAdmin = session?.user.role === 'admin' && !session.local;
  useEffect(() => { if (isAdmin) auth.users().then((r) => setList(r.users)).catch(fail); }, [isAdmin]);
  if (!session) return null;

  if (session.local) {
    return (
      <div className="mod">
        <div className="lbl"><span>{t('Acceso', 'Access')}</span><span>{t('Local', 'Local')}</span></div>
        <div className="soft">{t('En este Mac no hay cuentas: entras directamente.', 'On this Mac there are no accounts: you go straight in.')}</div>
      </div>
    );
  }

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const password = auth.temporaryPassword();
    try {
      const r = await auth.addUser({ ...form, password });
      setList(r.users);
      setIssued({ email: form.email, password });
      setForm({ name: '', email: '', role: 'editor' });
    } catch (err) { fail(err); }
  };

  return (
    <>
      <div className="mods two">
        <div className="mod">
          <div className="lbl"><span>{t('Tu cuenta', 'Your account')}</span><span className="row" style={{ gap: 6 }}><span className="led lit" style={{ '--c': ROLE_TONE[session.user.role] } as React.CSSProperties} />{roleName(session.user.role)}</span></div>
          <div style={{ fontSize: 20, fontWeight: 500, letterSpacing: '-0.02em' }}>{session.user.name}</div>
          <div className="when">{session.user.email}</div>
          <button className="key" onClick={session.signOut}><span className="row" style={{ gap: 8 }}><LogOut size={15} />{t('Salir', 'Sign out')}</span></button>
        </div>
        <form className="mod" onSubmit={async (e) => {
          e.preventDefault();
          try { await auth.changePassword(pw.current, pw.next); setPw({ current: '', next: '' }); notify(t('Contraseña cambiada', 'Password changed')); } catch (err) { fail(err); }
        }}>
          <div className="lbl"><span>{t('Cambiar contraseña', 'Change password')}</span></div>
          <Field label={t('Actual', 'Current')}><input className="input" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
          <Field label={t('Nueva (10+ caracteres)', 'New (10+ characters)')}><input className="input" type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
          <button className="key" disabled={!pw.current || pw.next.length < 10}>{t('Guardar', 'Save')}</button>
        </form>
      </div>

      {isAdmin && (
        <div className="list">
          <div className="lh" style={{ '--cols': 'minmax(0,1fr) 260px 72px', '--cols-sm': 'minmax(0,1fr) auto' } as React.CSSProperties}>
            <span>{t('Personas con acceso', 'People with access')}</span><span className="hide-sm">{t('Rol', 'Role')}</span><span />
          </div>
          {list.map((u, i) => (
            <motion.div key={u.id} className="lr lit" style={{ '--cols': 'minmax(0,1fr) 260px 72px', '--cols-sm': 'minmax(0,1fr) auto', '--strip': ROLE_TONE[u.role] } as React.CSSProperties} {...rise(i)}>
              <span style={{ minWidth: 0 }}><div className="n">{u.name}{u.id === session.user.id && <span className="mono soft"> · {t('TÚ', 'YOU')}</span>}</div><div className="g">{u.email}</div></span>
              <span className="hide-sm">
                <div className="seg">
                  {(['admin', 'editor', 'viewer'] as const).map((r) => (
                    <button key={r} className={u.role === r ? 'on' : ''} style={{ '--k': ROLE_TONE[r] } as React.CSSProperties}
                      onClick={async () => { if (u.role === r) return; try { setList((await auth.updateUser(u.id, { role: r })).users); } catch (err) { fail(err); } }}>
                      {u.role === r && <motion.span layoutId={`role-${u.id}`} className="knob" transition={spring} />}<span className="led" /><span>{roleName(r)}</span>
                    </button>
                  ))}
                </div>
              </span>
              <span className="row" style={{ gap: 2, justifyContent: 'flex-end' }}>
                {/* Your own password changes in «Cambiar contraseña»: a temporary one here would sign you out with a password you never saw. */}
                <button className="key icon ghost" disabled={u.id === session.user.id} title={t('Nueva contraseña temporal', 'New temporary password')} onClick={() => ask({
                  title: t('¿Nueva contraseña temporal?', 'New temporary password?'), body: `${u.name} · ${u.email} · ${t('la actual deja de valer', 'the current one stops working')}`, action: t('Generar', 'Generate'),
                  run: async () => {
                    const password = auth.temporaryPassword();
                    try { setList((await auth.updateUser(u.id, { password })).users); setIssued({ email: u.email, password }); } catch (err) { fail(err); }
                  },
                })}>↻</button>
                <button className="key icon ghost" disabled={u.id === session.user.id} aria-label={t('Quitar acceso', 'Remove access')} onClick={() => ask({
                  title: t('¿Quitar el acceso?', 'Remove access?'), body: `${u.name} · ${u.email}`, action: t('Quitar', 'Remove'),
                  run: async () => { try { setList((await auth.removeUser(u.id)).users); } catch (err) { fail(err); } },
                })}><Trash2 /></button>
              </span>
            </motion.div>
          ))}
          <form className="lr" onSubmit={add} style={{ '--cols': 'minmax(0,1fr) minmax(0,1fr) 150px auto', '--cols-sm': '1fr' } as React.CSSProperties}>
            <input className="input" placeholder={t('Nombre', 'Name')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <input className="input" type="email" placeholder={t('Correo', 'Email')} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <select className="select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as auth.Role })}>
              {(['editor', 'viewer', 'admin'] as const).map((r) => <option key={r} value={r}>{roleName(r)}</option>)}
            </select>
            <button className="key go" disabled={!form.name.trim() || !form.email.includes('@')}><Plus />{t('Dar acceso', 'Give access')}</button>
          </form>
        </div>
      )}

      {issued && (
        <div className="mod scr">
          <div className="lbl"><span>{t('Contraseña temporal · se muestra una vez', 'Temporary password · shown once')}</span><button className="link" style={{ color: 'rgb(255 255 255 / .6)' }} onClick={() => setIssued(null)}>✕</button></div>
          <div className="big" style={{ fontSize: 'clamp(28px, 4vw, 44px)', letterSpacing: '0.04em', whiteSpace: 'normal' }}>{issued.password}</div>
          <div className="legend"><span>{issued.email}</span><span>{t('Pásasela por un canal privado; podrá cambiarla en Ajustes.', 'Send it privately; they can change it in Settings.')}</span></div>
          <button className="key" style={{ alignSelf: 'flex-start' }} onClick={() => { void navigator.clipboard?.writeText(issued.password); notify(t('Copiada', 'Copied')); }}>{t('Copiar', 'Copy')}</button>
        </div>
      )}
      {confirm}
    </>
  );
}
