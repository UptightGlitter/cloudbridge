import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import type { TransferJob } from '../types';

interface EventsContextValue {
  jobs: TransferJob[];
  activeCount: number;
  connected: boolean;
  refreshJobs: () => Promise<void>;
}

const EventsContext = createContext<EventsContextValue>({
  jobs: [],
  activeCount: 0,
  connected: false,
  refreshJobs: async () => undefined,
});

export function EventsProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const { t } = useI18n();
  const [jobs, setJobs] = useState<TransferJob[]>([]);
  const [connected, setConnected] = useState(false);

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
    if (!user) return;
    try {
      const res = await api.listJobs('all');
      setJobs(res.jobs);
    } catch {
      // ignore
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      setJobs([]);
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
  }, [user, upsertJob, toast, t.queue.jobCompletedToast, t.queue.jobFailedToast]);

  const activeCount = jobs.filter((j) => j.status === 'running' || j.status === 'queued').length;

  return (
    <EventsContext.Provider value={{ jobs, activeCount, connected, refreshJobs }}>
      {children}
    </EventsContext.Provider>
  );
}

export function useEvents() {
  return useContext(EventsContext);
}
