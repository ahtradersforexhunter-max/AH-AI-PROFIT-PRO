import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import { applyAppThemeMode, loadAppThemeMode } from './lib/appTheme';

applyAppThemeMode(loadAppThemeMode());

if (import.meta.env.PROD) {
  try {
    registerSW({immediate: false});
  } catch {
    // Ignore service worker registration errors in unsupported environments
  }
} else if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => Promise.all(regs.map((r) => r.unregister())))
    .catch(() => undefined);
}

window.addEventListener(
  'error',
  (e) => {
    if (e.message?.includes('ResizeObserver loop')) {
      e.stopImmediatePropagation();
      e.preventDefault();
    }
  },
  true
);

createRoot(document.getElementById('root')!).render(<App />);
