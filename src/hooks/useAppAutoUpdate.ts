import { useCallback, useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

export type AppUpdateStatus = 'idle' | 'checking' | 'latest' | 'updating' | 'unavailable';

export function useAppAutoUpdate() {
  const [updateStatus, setUpdateStatus] = useState<AppUpdateStatus>('idle');
  const [justUpdated, setJustUpdated] = useState(false);
  const regRef = useRef<ServiceWorkerRegistration | null>(null);
  const updateFnRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator) || import.meta.env.DEV) {
      setUpdateStatus('unavailable');
      return;
    }

    const updateSW = registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        regRef.current = registration;
        // Check for updates immediately on open, every 5 min, and when returning to app
        void registration.update().catch(() => {});
      },
      onNeedRefresh() {
        setUpdateStatus('updating');
        setJustUpdated(true);
        // Immediately activate new service worker so installed phone apps stay up to date
        if (updateFnRef.current) {
          void updateFnRef.current(true);
        }
      },
      onOfflineReady() {
        setUpdateStatus('latest');
      },
      onRegisterError() {
        setUpdateStatus('unavailable');
      },
    });
    updateFnRef.current = updateSW;

    const triggerSilentCheck = () => {
      if (regRef.current && navigator.onLine) {
        void regRef.current.update().catch(() => {});
      }
    };

    const interval = window.setInterval(triggerSilentCheck, 5 * 60_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') triggerSilentCheck();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', triggerSilentCheck);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', triggerSilentCheck);
    };
  }, []);

  const checkForUpdates = useCallback(async () => {
    if (!regRef.current) {
      setUpdateStatus('unavailable');
      return 'unavailable' as const;
    }
    setUpdateStatus('checking');
    try {
      await regRef.current.update();
      if (regRef.current.waiting && updateFnRef.current) {
        setUpdateStatus('updating');
        setJustUpdated(true);
        await updateFnRef.current(true);
        return 'updating' as const;
      }
      setUpdateStatus('latest');
      return 'latest' as const;
    } catch {
      setUpdateStatus('idle');
      return 'idle' as const;
    }
  }, []);

  return { updateStatus, justUpdated, checkForUpdates };
}
