import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { ThemeProvider } from './contexts/ThemeContext';
import { I18nProvider } from './i18n';
import { ToastProvider } from './contexts/ToastContext';
import { NetworkProvider } from './contexts/NetworkContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { EventsProvider } from './contexts/EventsContext';
import { AppLayout, type NavTab } from './components/layout/AppLayout';
import { PwaUpdatePrompt } from './components/pwa/PwaUpdatePrompt';
import { LoginPage } from './pages/LoginPage';
import { RemotesPage } from './pages/RemotesPage';
import { ExplorerPage } from './pages/ExplorerPage';
import { TransferPage } from './pages/TransferPage';
import { QueuePage } from './pages/QueuePage';
import { SchedulesPage } from './pages/SchedulesPage';
import { SettingsPage } from './pages/SettingsPage';

function AuthenticatedApp() {
  const { user, loading, offlineShell } = useAuth();
  const [activeTab, setActiveTab] = useState<NavTab>('remotes');
  const [explorerRemote, setExplorerRemote] = useState<string>('');
  const [transferInitial, setTransferInitial] = useState<{ remote: string; path: string }>({
    remote: '',
    path: '',
  });

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[var(--bg-canvas)]">
        <div className="flex flex-col items-center gap-3 text-[var(--text-muted)]">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--text-primary)]" />
          <span className="font-mono text-xs">cloudbridge</span>
        </div>
      </div>
    );
  }

  if (!user && !offlineShell) {
    return <LoginPage />;
  }

  return (
    <AppLayout
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      onOpenRemote={(remoteName) => {
        setExplorerRemote(remoteName);
        setActiveTab('explorer');
      }}
    >
      {activeTab === 'remotes' && (
        <RemotesPage
          onOpenExplorer={(remoteName) => {
            setExplorerRemote(remoteName);
            setActiveTab('explorer');
          }}
        />
      )}

      {activeTab === 'explorer' && (
        <ExplorerPage
          initialRemote={explorerRemote}
          onGoToTransfer={(srcRemote, srcPath) => {
            setTransferInitial({ remote: srcRemote, path: srcPath });
            setActiveTab('transfer');
          }}
          onGoToQueue={() => setActiveTab('queue')}
        />
      )}

      {activeTab === 'transfer' && (
        <TransferPage
          initialLeftRemote={transferInitial.remote}
          initialLeftPath={transferInitial.path}
          onGoToQueue={() => setActiveTab('queue')}
        />
      )}

      {activeTab === 'queue' && <QueuePage />}

      {activeTab === 'schedules' && <SchedulesPage onGoToQueue={() => setActiveTab('queue')} />}

      {activeTab === 'settings' && <SettingsPage />}
    </AppLayout>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <I18nProvider>
        <ToastProvider>
          <NetworkProvider>
            <AuthProvider>
              <EventsProvider>
                <AuthenticatedApp />
                <PwaUpdatePrompt />
              </EventsProvider>
            </AuthProvider>
          </NetworkProvider>
        </ToastProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
