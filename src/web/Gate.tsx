// The door: nothing of the space loads until someone is signed in. The first visit creates the administrator.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import * as auth from './auth';
import { SourceLink, Wordmark } from './brand';
import { englishRules } from './copy';

const UserContext = createContext<{ user: auth.User; local: boolean; signOut: () => void } | null>(null);
export const useUser = () => useContext(UserContext);

const lang = () => { try { return localStorage.getItem('ade-locale') === 'en' ? 'en' : 'es'; } catch { return 'es'; } };
const extra: Record<string, string> = {
  'Correo o contraseña incorrectos': 'Wrong email or password.',
  'Demasiados intentos. Espera unos minutos.': 'Too many attempts. Wait a few minutes.',
  'La contraseña necesita al menos 10 caracteres': 'The password needs at least 10 characters.',
  'Ya hay cuentas creadas': 'Accounts already exist.',
  'Código de instalación incorrecto': 'Wrong setup code.',
};

export function Gate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'checking' | 'setup' | 'login' | 'ready' | 'offline'>('checking');
  const [user, setUser] = useState<auth.User | null>(null);
  const [local, setLocal] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState(() => new URLSearchParams(window.location.search).get('code') ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const en = lang() === 'en';
  const t = (es: string, eng: string) => (en ? eng : es);
  const explain = (m: string) => (en ? extra[m] ?? englishRules[m] ?? m : m);

  useEffect(() => {
    auth.me()
      .then((r) => {
        setLocal(Boolean((r as { local?: boolean }).local));
        if (r.user) { setUser(r.user); setState('ready'); }
        else setState(r.setup ? 'setup' : 'login');
      })
      .catch(() => setState('offline'));
  }, []);

  useEffect(() => {
    // The history records who made each change: the signed-in name.
    if (user) try { localStorage.setItem('ade-author', user.name); } catch { /* private mode */ }
  }, [user]);

  const signOut = () => { void auth.logout().finally(() => window.location.reload()); };

  if (state === 'ready' && user) {
    return <UserContext.Provider value={{ user, local, signOut }}>{children}</UserContext.Provider>;
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = state === 'setup' ? await auth.setup(name, email, password, code) : await auth.login(email, password);
      setUser(r.user);
      setState('ready');
    } catch (err) {
      setError(explain((err as Error).message));
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  const setupMode = state === 'setup';
  return (
    <div className="gate">
      <motion.div className="mod scr" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
        <div className="lbl">
          <span className="row" style={{ gap: 8 }}><span className={`led${error ? '' : ' lit'}`} style={{ '--c': error ? 'var(--A)' : 'var(--sig)' } as React.CSSProperties} />{setupMode ? t('Primera cuenta', 'First account') : t('Acceso', 'Sign in')}</span>
          <span>{state === 'checking' ? t('Comprobando', 'Checking') : state === 'offline' ? t('Sin conexión', 'Offline') : location.host}</span>
        </div>
        <div className="brand-screen"><Wordmark height={84} grid ink="#F4F4F2" off="rgb(255 255 255 / 0.1)" /></div>
        <div className="dots">{Array.from({ length: 30 }, (_, j) => <i key={j} className={error ? (j % 2 ? 'A' : '') : busy ? 'S' : ''} style={busy ? { transitionDelay: `${j * 18}ms` } : undefined} />)}</div>
        <div className="legend"><span>{error || (setupMode ? t('Crea la cuenta de administrador para empezar', 'Create the administrator account to begin') : t('Entra con tu correo y contraseña', 'Sign in with your email and password'))}</span></div>
      </motion.div>

      {(state === 'login' || state === 'setup') && (
        <motion.form className="mod" onSubmit={submit} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.08 }}>
          {setupMode && (
            <label className="field"><span>{t('Código de instalación', 'Setup code')}</span>
              <input className="input" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} /></label>
          )}
          {setupMode && (
            <label className="field"><span>{t('Nombre', 'Name')}</span>
              <input className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></label>
          )}
          <label className="field"><span>{t('Correo', 'Email')}</span>
            <input className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus={!setupMode} /></label>
          <label className="field"><span>{t('Contraseña', 'Password')}</span>
            <input className="input" type="password" autoComplete={setupMode ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
            {setupMode && <div className="hint">{t('10 caracteres como mínimo', 'At least 10 characters')}</div>}
          </label>
          <button className="key go" disabled={busy || !email || !password || (setupMode && !name)}>
            {setupMode ? t('Crear y entrar', 'Create and sign in') : t('Entrar', 'Sign in')} <kbd>↵</kbd>
          </button>
        </motion.form>
      )}
      {state === 'offline' && <button className="key" onClick={() => window.location.reload()}>{t('Reintentar', 'Retry')}</button>}
      <SourceLink label={t('Código', 'Source')} />
    </div>
  );
}
