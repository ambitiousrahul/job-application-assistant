import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { getAppStorage } from '../../src/storage/app-storage';
import { App } from './App';
import './style.css';

if (import.meta.env.MODE === 'e2e') {
  // Lets automated tests prepare an unlocked vault without typing through the UI.
  (window as unknown as { __jaaTest: unknown }).__jaaTest = { storage: getAppStorage };
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
