import { api } from './api';
import {
  getOfflineSalesQueue,
  removeSyncedOfflineSales,
  getOfflineQueueCount,
} from './offlineQueue';

type SyncListener = (state: SyncState) => void;

export interface SyncState {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  lastSyncedAt: number | null;
  lastError: string | null;
}

class SyncEngine {
  private isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private isSyncing: boolean = false;
  private lastSyncedAt: number | null = null;
  private lastError: string | null = null;
  private listeners: Set<SyncListener> = new Set();
  private timer: any = null;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.isOnline = true;
        this.notify();
        // Immediately attempt sync when returning online
        this.syncOfflineSales();
      });

      window.addEventListener('offline', () => {
        this.isOnline = false;
        this.notify();
      });

      window.addEventListener('shoppos:offline_queue_changed', () => {
        this.notify();
        if (this.isOnline && !this.isSyncing) {
          this.syncOfflineSales();
        }
      });

      // Periodic check every 25 seconds
      this.timer = setInterval(() => {
        if (this.isOnline && !this.isSyncing && getOfflineQueueCount() > 0) {
          this.syncOfflineSales();
        }
      }, 25000);
    }
  }

  public getState(): SyncState {
    return {
      isOnline: this.isOnline,
      isSyncing: this.isSyncing,
      pendingCount: getOfflineQueueCount(),
      lastSyncedAt: this.lastSyncedAt,
      lastError: this.lastError,
    };
  }

  public subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    const state = this.getState();
    this.listeners.forEach((l) => {
      try {
        l(state);
      } catch (e) {
        console.warn('SyncListener error:', e);
      }
    });
  }

  public async syncOfflineSales(): Promise<{ success: boolean; syncedCount: number }> {
    if (!this.isOnline) {
      return { success: false, syncedCount: 0 };
    }

    const queue = getOfflineSalesQueue();
    if (queue.length === 0) {
      this.isSyncing = false;
      this.notify();
      return { success: true, syncedCount: 0 };
    }

    this.isSyncing = true;
    this.lastError = null;
    this.notify();

    try {
      const res = await api.syncOfflineSales(queue);
      const syncedCount = res?.count || 0;

      if (res && Array.isArray(res.syncedIds) && res.syncedIds.length > 0) {
        removeSyncedOfflineSales(res.syncedIds);
        this.lastSyncedAt = Date.now();

        // Dispatch global sync completed event
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('shoppos:offline_sync_completed', {
              detail: { count: syncedCount },
            })
          );
        }
      }

      this.isSyncing = false;
      this.notify();
      return { success: true, syncedCount };
    } catch (err: any) {
      console.warn('[SyncEngine] Sync failed:', err);
      this.isSyncing = false;
      this.lastError = err?.message || 'Sync failed';
      this.notify();
      return { success: false, syncedCount: 0 };
    }
  }
}

export const syncEngine = new SyncEngine();
