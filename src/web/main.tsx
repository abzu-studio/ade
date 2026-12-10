import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { AdeProvider } from './state';
import { App } from './App';
import { Backdrop } from './Backdrop';
import { Gate } from './Gate';


// The backdrop lives outside the gate so the sign-in screen has it too.
function Shell() {
  const [edition, setEdition] = useState(() => document.documentElement.dataset.ed === 'negra' ? 'negra' : 'blanca');
  useEffect(() => {
    const read = () => setEdition(document.documentElement.dataset.ed === 'negra' ? 'negra' : 'blanca');
    const o = new MutationObserver(read);
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ed'] });
    return () => o.disconnect();
  }, []);
  return <Backdrop edition={edition as 'blanca' | 'negra'} />;
}

// Pick the edition before anything paints, so the sign-in screen already wears it.
{
  let saved = '';
  try { saved = localStorage.getItem('ade-edition') ?? ''; } catch { /* private mode */ }
  document.documentElement.dataset.ed = saved === 'negra' || saved === 'blanca' ? saved
    : matchMedia('(prefers-color-scheme: dark)').matches ? 'negra' : 'blanca';
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Shell />
    <Gate>
      <AdeProvider>
        <App />
      </AdeProvider>
    </Gate>
  </StrictMode>,
);
