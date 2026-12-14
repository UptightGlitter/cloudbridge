import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { networkMonitor } from '../lib/networkMonitor';

export interface NetworkContextValue {
  isOffline: boolean;
  browserOnline: boolean;
  serverReachable: boolean;
  checking: boolean;
  reconnectTick: number;
  retryConnection: () => Promise<boolean>;
}

const NetworkContext = createContext<NetworkContextValue>({
  isOffline: false,
  browserOnline: true,
  serverReachable: true,
  checking: false,
  reconnectTick: 0,
  retryConnection: async () => true,
});

export function NetworkProvider({ children }: { children: React.ReactNode }) {
  const [browserOnline, setBrowserOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [serverReachable, setServerReachable] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine && networkMonitor.serverReachable
  );
  const [checking, setChecking] = useState(false);
  const [reconnectTick, setReconnectTick] = useState(0);

  const wasOfflineRef = useRef<boolean>(!browserOnline || !serverReachable);
  const checkingRef = useRef(false);

  const isOffline = !browserOnline || !serverReachable;

  useEffect(() => {
    if (wasOfflineRef.current && !isOffline) {
      setReconnectTick((t) => t + 1);
    }
    wasOfflineRef.current = isOffline;
  }, [isOffline]);

  useEffect(() => {
    return networkMonitor.subscribe((reachable) => {
      setServerReachable(reachable);
    });
  }, []);

  const retryConnection = useCallback(async (): Promise<boolean> => {
    if (checkingRef.current) return !wasOfflineRef.current;
    checkingRef.current = true;
    setChecking(true);

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch('/api/system/health', {
        method: 'GET',
        cache: 'no-store',
        credentials: 'include',
        signal: controller.signal,
      });
      if (res.ok) {
        setBrowserOnline(true);
        setServerReachable(true);
        networkMonitor.reportNetworkSuccess();
        return true;
      }
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        setServerReachable(false);
        networkMonitor.reportNetworkFailure();
        return false;
      }
      setBrowserOnline(true);
      setServerReachable(true);
      networkMonitor.reportNetworkSuccess();
      return true;
    } catch {
      setServerReachable(false);
      networkMonitor.reportNetworkFailure();
      return false;
    } finally {
      window.clearTimeout(timer);
      checkingRef.current = false;
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      setBrowserOnline(true);
      void retryConnection();
    };
    const handleOffline = () => {
      setBrowserOnline(false);
      setServerReachable(false);
      networkMonitor.reportNetworkFailure();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [retryConnection]);

  // Gentle auto-recovery probe when browser thinks it's online but the server failed
  useEffect(() => {
    if (!browserOnline || serverReachable) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void retryConnection();
      }
    }, 15_000);
    return () => window.clearInterval(interval);
  }, [browserOnline, serverReachable, retryConnection]);

  return (
    <NetworkContext.Provider
      value={{
        isOffline,
        browserOnline,
        serverReachable,
        checking,
        reconnectTick,
        retryConnection,
      }}
    >
      {children}
    </NetworkContext.Provider>
  );
}

export function useNetwork(): NetworkContextValue {
  return useContext(NetworkContext);
}
