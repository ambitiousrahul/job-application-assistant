import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getAppStorage } from '../../src/storage/app-storage';
import type { VaultStatus } from '../../src/storage/vault';
import '../sidepanel/style.css';

const STATUS_TEXT: Record<VaultStatus, string> = {
  uninitialized: 'Set up your encrypted profile in the side panel.',
  locked: 'Your profile is locked.',
  unlocked: 'Your profile is unlocked.',
};

function Popup() {
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [windowId, setWindowId] = useState<number | null>(null);

  useEffect(() => {
    void getAppStorage().then((s) => s.vault.status()).then(setStatus);
    void chrome.windows.getCurrent().then((w) => setWindowId(w.id ?? null));
  }, []);

  return (
    <div className="stack" style={{ width: 280, padding: 12 }}>
      <h1>Job Application Assistant</h1>
      <p className="muted">{status ? STATUS_TEXT[status] : 'Loading…'}</p>
      <button
        className="btn primary"
        disabled={windowId === null}
        // sidePanel.open must be called synchronously from the click, so the window id is loaded up front.
        onClick={() => {
          void chrome.sidePanel.open({ windowId: windowId! });
          window.close();
        }}
      >
        Open side panel
      </button>
      <p className="muted small">Clicking this icon also lets the assistant read the current tab.</p>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Popup />
  </StrictMode>,
);
