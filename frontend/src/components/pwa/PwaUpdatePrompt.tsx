import React, { useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from '../ui';

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

export function PwaUpdatePrompt() {
  const [updating, setUpdating] = useState(false);
  const reloadingRef = useRef(false);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;

      // Check immediately when opening the app
      if (navigator.onLine) {
        void registration.update().catch(() => undefined);
      }

      // Check every 1 hour while the app stays open
      window.setInterval(() => {
        if (navigator.onLine) {
          void registration.update().catch(() => undefined);
        }
      }, UPDATE_CHECK_INTERVAL_MS);
    },
  });

  if (!needRefresh) return null;

  const handleAcceptUpdate = async () => {
    setUpdating(true);

    // Fallback reload listener in case we are upgrading from the legacy non-Workbox sw.js
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener(
        'controllerchange',
        () => {
          if (!reloadingRef.current) {
            reloadingRef.current = true;
            window.location.reload();
          }
        },
        { once: true }
      );
    }

    try {
      await updateServiceWorker(true);
    } catch {
      window.location.reload();
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-[110] flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs text-[var(--text-primary)] shadow-xl"
    >
      <RefreshCw className="h-3.5 w-3.5 shrink-0 text-[var(--signal-ok)]" />
      <span className="font-medium">Nova versão disponível</span>
      <Button size="xs" loading={updating} onClick={() => void handleAcceptUpdate()}>
        Atualizar
      </Button>
      <button
        type="button"
        aria-label="Dispensar aviso de atualização"
        disabled={updating}
        onClick={() => setNeedRefresh(false)}
        className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
