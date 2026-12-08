import { api, isLikelyNetworkError } from './api';
import {
  getOfflineSalesQueue,
  removeSyncedOfflineSales,
  getOfflineOperationsQueue,
  removeSyncedOfflineOperations,
  getOfflineQueueCount,
} from './offlineQueue';

type SyncListener = (state: SyncState) => void;

export interface BlockedSyncItem {
  id: string;
  kind: 'sale' | 'operation';
  label?: string;
  code?: string;
  error: string;
}

export interface SyncState {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  lastSyncedAt: number | null;
  lastError: string | null;
  blockedItems: BlockedSyncItem[];
}

class SyncEngine {
  private isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private isSyncing: boolean = false;
  private lastSyncedAt: number | null = null;
  private lastError: string | null = null;
  private blockedItems: BlockedSyncItem[] = [];
  private listeners: Set<SyncListener> = new Set();
  private timer: any = null;
  private lastNetworkFailAt = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.isOnline = true;
        this.lastNetworkFailAt = 0;
        this.notify();
        this.syncOfflineSales(true);
      });

      window.addEventListener('offline', () => {
        this.isOnline = false;
        this.notify();
      });

      window.addEventListener('shoppos:offline_queue_changed', () => {
        // Re-prune blockedItems for anything removed from queue
        const saleIds = new Set(getOfflineSalesQueue().map((s) => s.offlineId));
        const opIds = new Set(getOfflineOperationsQueue().map((o) => o.opId));
        this.blockedItems = this.blockedItems.filter((b) =>
          b.kind === 'sale' ? saleIds.has(b.id) : opIds.has(b.id)
        );
        this.notify();

        // Only auto-sync immediately if truly online and not immediately after a network failure
        const recentlyFailed = Date.now() - this.lastNetworkFailAt < 5000;
        if (this.isOnline && !this.isSyncing && !recentlyFailed && getOfflineQueueCount() > 0) {
          this.syncOfflineSales(false);
        }
      });

      // Periodic sync / connectivity check every 25 seconds
      this.timer = setInterval(async () => {
        if (this.isSyncing) return;
        const browserOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
        if (!browserOnline) return;

        // If we were marked offline due to transient server/network issue, probe connectivity
        if (!this.isOnline) {
          try {
            await api.getDbStatus();
            this.isOnline = true;
            this.lastNetworkFailAt = 0;
            this.notify();
          } catch {
            return;
          }
        }

        const totalPending = getOfflineQueueCount();
        if (totalPending === 0) return;

        // Avoid hammering server automatically if every remaining item is permanently blocked
        const blockedIdSet = new Set(this.blockedItems.map((b) => b.id));
        const hasUnblockedSales = getOfflineSalesQueue().some((s) => !blockedIdSet.has(s.offlineId));
        const hasUnblockedOps = getOfflineOperationsQueue().some((o) => !blockedIdSet.has(o.opId));
        if (hasUnblockedSales || hasUnblockedOps) {
          this.syncOfflineSales(false);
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
      blockedItems: this.blockedItems,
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

  public clearBlockedNotice() {
    this.blockedItems = [];
    this.lastError = null;
    this.notify();
  }

  public async syncOfflineSales(forceManual = false): Promise<{ success: boolean; syncedCount: number }> {
    if (this.isSyncing) {
      return { success: false, syncedCount: 0 };
    }

    const browserOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
    if (!browserOnline && !forceManual) {
      this.isOnline = false;
      this.notify();
      return { success: false, syncedCount: 0 };
    }

    // If marked offline (or user clicked Connection Check), probe server reachability first
    if (!this.isOnline || forceManual) {
      try {
        await api.getDbStatus();
        this.isOnline = true;
        this.lastNetworkFailAt = 0;
      } catch (probeErr) {
        if (isLikelyNetworkError(probeErr)) {
          this.isOnline = false;
          this.lastNetworkFailAt = Date.now();
          this.notify();
          return { success: false, syncedCount: 0 };
        }
      }
    }

    const salesQueue = getOfflineSalesQueue();
    const opsQueue = getOfflineOperationsQueue();
    if (salesQueue.length === 0 && opsQueue.length === 0) {
      this.isSyncing = false;
      this.blockedItems = [];
      this.lastError = null;
      this.notify();
      return { success: true, syncedCount: 0 };
    }

    this.isSyncing = true;
    this.lastError = null;
    this.notify();

    let totalSynced = 0;
    const nextBlocked: BlockedSyncItem[] = [];

    try {
      // Phase 1: Pre-sale operations (customer_create, stock_adjust, store_update)
      const preSaleOps = opsQueue.filter(
        (op) => op.type === 'customer_create' || op.type === 'stock_adjust' || op.type === 'store_update'
      );
      if (preSaleOps.length > 0) {
        const resPre = await api.syncOfflineOperations(preSaleOps);
        if (Array.isArray(resPre?.syncedIds) && resPre.syncedIds.length > 0) {
          removeSyncedOfflineOperations(resPre.syncedIds);
          totalSynced += resPre.syncedIds.length;
        }
        if (Array.isArray(resPre?.blocked)) {
          resPre.blocked.forEach((b) => {
            if (b.opId) {
              nextBlocked.push({
                id: b.opId,
                kind: 'operation',
                label: b.type,
                code: b.code,
                error: b.error,
              });
            }
          });
        }
      }

      // Phase 2: Offline sales
      if (salesQueue.length > 0) {
        const resSales = await api.syncOfflineSales(salesQueue);
        if (Array.isArray(resSales?.syncedIds) && resSales.syncedIds.length > 0) {
          removeSyncedOfflineSales(resSales.syncedIds);
          totalSynced += resSales.syncedIds.length;
        }
        if (Array.isArray(resSales?.blocked)) {
          resSales.blocked.forEach((b) => {
            if (b.offlineId) {
              nextBlocked.push({
                id: b.offlineId,
                kind: 'sale',
                label: b.invoiceNo || b.offlineId,
                code: b.code,
                error: b.error,
              });
            }
          });
        }
      }

      // Phase 3: Ledger operations (customer_payment, customer_due) after sales exist
      const postSaleOps = getOfflineOperationsQueue().filter(
        (op) => op.type === 'customer_payment' || op.type === 'customer_due'
      );
      if (postSaleOps.length > 0) {
        const resPost = await api.syncOfflineOperations(postSaleOps);
        if (Array.isArray(resPost?.syncedIds) && resPost.syncedIds.length > 0) {
          removeSyncedOfflineOperations(resPost.syncedIds);
          totalSynced += resPost.syncedIds.length;
        }
        if (Array.isArray(resPost?.blocked)) {
          resPost.blocked.forEach((b) => {
            if (b.opId) {
              nextBlocked.push({
                id: b.opId,
                kind: 'operation',
                label: b.type,
                code: b.code,
                error: b.error,
              });
            }
          });
        }
      }

      this.blockedItems = nextBlocked;
      if (nextBlocked.length > 0) {
        this.lastError = nextBlocked[0].error;
      }

      if (totalSynced > 0) {
        this.lastSyncedAt = Date.now();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('shoppos:offline_sync_completed', {
              detail: { count: totalSynced },
            })
          );
        }
      }

      this.isSyncing = false;
      this.notify();
      return { success: nextBlocked.length === 0, syncedCount: totalSynced };
    } catch (err: any) {
      console.warn('[SyncEngine] Sync failed:', err);
      if (isLikelyNetworkError(err)) {
        this.isOnline = false;
        this.lastNetworkFailAt = Date.now();
      }
      this.isSyncing = false;
      this.lastError = err?.message || 'Sync failed';
      this.notify();
      return { success: false, syncedCount: totalSynced };
    }
  }
}

export const syncEngine = new SyncEngine();
