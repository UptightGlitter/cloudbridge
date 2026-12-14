type NetworkListener = (serverReachable: boolean) => void;

class NetworkMonitor {
  private reachable: boolean = typeof navigator === 'undefined' ? true : navigator.onLine;
  private listeners = new Set<NetworkListener>();

  get serverReachable(): boolean {
    return this.reachable;
  }

  reportNetworkFailure(): void {
    if (!this.reachable) return;
    this.reachable = false;
    this.emit();
  }

  reportNetworkSuccess(): void {
    if (this.reachable) return;
    this.reachable = true;
    this.emit();
  }

  subscribe(listener: NetworkListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.reachable);
    }
  }
}

export const networkMonitor = new NetworkMonitor();

export const OFFLINE_ACTION_TOOLTIP = 'Indisponível sem conexão com o servidor';
