import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAuth } from './AuthContext';
import { useNetwork } from './NetworkContext';
import { useToast } from './ToastContext';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import { invalidateFolderCache } from '../lib/offlineCache';
import type { TransferJob } from '../types';

interface EventsContextValue {
  jobs: TransferJob[];
  activeCount: number;
  runningCount: number;
  aggregateSpeed: number;
  peakSpeed: number;
  speedHistory: number[];
  connected: boolean;
  refreshJobs: () => Promise<void>;
}

const EventsContext = createContext<EventsContextValue>({
  jobs: [],
  activeCount: 0,
  runningCount: 0,
  aggregateSpeed: 0,
  peakSpeed: 0,
  speedHistory: [],
  connected: false,
  refreshJobs: async () => undefined,
});

const HISTORY_POINTS = 48;

export function EventsProvider({ children }: { children: React.ReactNode }) {
  const { user, sessionVerified } = useAuth();
  const { isOffline } = useNetwork();
  const { toast } = useToast();
  const { t } = useI18n();
  const [jobs, setJobs] = useState<TransferJob[]>([]);
  const [connected, setConnected] = useState(false);
  const [speedHistory, setSpeedHistory] = useState<number[]>(() => Array(HISTORY_POINTS).fill(0));
  const [peakSpeed, setPeakSpeed] = useState(0);

  const jobsRef = useRef<TransferJob[]>([]);
  jobsRef.current = jobs;

  const upsertJob = useCallback((job: TransferJob) => {
    setJobs((prev) => {
      const idx = prev.findIndex((j) => j.id === job.id);
      if (idx === -1) return [job, ...prev];
      const next = [...prev];
      next[idx] = job;
      return next;
    });
  }, []);

  const refreshJobs = useCallback(async () => {
    if (!user || !sessionVerified || isOffline) return;
    try {
      const res = await api.listJobs('all');
      setJobs(res.jobs);
    } catch {
      // ignore
    }
  }, [user, sessionVerified, isOffline]);

  // Sample aggregate transfer speed every second for live telemetry sparkline
  useEffect(() => {
    if (!user || !sessionVerified) return;
    const timer = setInterval(() => {
      const totalSpeed = jobsRef.current
        .filter((j) => j.status === 'running')
        .reduce((acc, j) => acc + (j.speed || 0), 0);

      setSpeedHistory((prev) => [...prev.slice(1), totalSpeed]);
      if (totalSpeed > 0) {
        setPeakSpeed((prev) => Math.max(prev, totalSpeed));
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [user, sessionVerified]);

  useEffect(() => {
    if (!user) {
      setJobs([]);
      setConnected(false);
      setSpeedHistory(Array(HISTORY_POINTS).fill(0));
      setPeakSpeed(0);
      return;
    }

    if (!sessionVerified || isOffline) {
      setConnected(false);
      return;
    }

    const es = new EventSource('/api/events', { withCredentials: true });

    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);

    es.addEventListener('snapshot', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { jobs: TransferJob[] };
        setJobs(parsed.jobs);
      } catch {
        // ignore
      }
    });

    es.addEventListener('job:created', (ev) => {
      try {
        upsertJob(JSON.parse((ev as MessageEvent).data) as TransferJob);
      } catch {
        // ignore
      }
    });

    es.addEventListener('job:update', (ev) => {
      try {
        upsertJob(JSON.parse((ev as MessageEvent).data) as TransferJob);
      } catch {
        // ignore
      }
    });

    es.addEventListener('job:completed', (ev) => {
      try {
        const job = JSON.parse((ev as MessageEvent).data) as TransferJob;
        upsertJob(job);
        void invalidateFolderCache(
          job.dstRemote,
          job.dstPath,
          job.mode === 'sync' || job.mode === 'mirror'
        );
        if (job.mode === 'move') {
          void invalidateFolderCache(job.srcRemote, job.srcPath, true);
        }
        toast({
          title: t.queue.jobCompletedToast,
          description: `${job.srcRemote}: → ${job.dstRemote}:`,
          variant: 'success',
        });
      } catch {
        // ignore
      }
    });

    es.addEventListener('job:failed', (ev) => {
      try {
        const job = JSON.parse((ev as MessageEvent).data) as TransferJob;
        upsertJob(job);
        toast({
          title: t.queue.jobFailedToast,
          description: job.errorLog?.split('\n')[0] || `${job.srcRemote}: → ${job.dstRemote}:`,
          variant: 'error',
          durationMs: 6500,
        });
      } catch {
        // ignore
      }
    });

    es.addEventListener('job:canceled', (ev) => {
      try {
        upsertJob(JSON.parse((ev as MessageEvent).data) as TransferJob);
      } catch {
        // ignore
      }
    });

    return () => {
      es.close();
      setConnected(false);
    };
  }, [
    user,
    sessionVerified,
    isOffline,
    upsertJob,
    toast,
    t.queue.jobCompletedToast,
    t.queue.jobFailedToast,
  ]);

  const { activeCount, runningCount, aggregateSpeed } = useMemo(() => {
    let active = 0;
    let running = 0;
    let speed = 0;
    for (const j of jobs) {
      if (j.status === 'running') {
        active++;
        running++;
        speed += j.speed || 0;
      } else if (j.status === 'queued') {
        active++;
      }
    }
    return { activeCount: active, runningCount: running, aggregateSpeed: speed };
  }, [jobs]);

  return (
    <EventsContext.Provider
      value={{
        jobs,
        activeCount,
        runningCount,
        aggregateSpeed,
        peakSpeed,
        speedHistory,
        connected,
        refreshJobs,
      }}
    >
      {children}
    </EventsContext.Provider>
  );
}

export function useEvents() {
  return useContext(EventsContext);
}
