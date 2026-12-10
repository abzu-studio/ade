import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { AdeProvider } from './state';
import { App } from './App';
import { Backdrop } from './Backdrop';
import { Gate } from './Gate';


// Pick the edition before anything paints, so the sign-in screen already wears it.
{
  let saved = '';
  try { saved = localStorage.getItem('ade-edition') ?? ''; } catch { /* private mode */ }
  document.documentElement.dataset.ed = saved === 'negra' || saved === 'blanca' ? saved
    : matchMedia('(prefers-color-scheme: dark)').matches ? 'negra' : 'blanca';
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* The backdrop lives outside the gate so the sign-in screen has it too. */}
    <Backdrop />
    <Gate>
      <AdeProvider>
        <App />
      </AdeProvider>
    </Gate>
  </StrictMode>,
);
