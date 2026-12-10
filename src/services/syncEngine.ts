import { api, getStoredToken, isLikelyNetworkError } from './api';
import {
  getOfflineSalesQueue,
  removeSyncedOfflineSales,
  getOfflineOperationsQueue,
  removeSyncedOfflineOperations,
  getOfflineQueueCount,
  rewriteOfflineQueuesIdMapping,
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

      window.addEventListener('shoppos:network_offline', () => {
        this.lastNetworkFailAt = Date.now();
        if (this.isOnline) {
          this.isOnline = false;
          this.notify();
        }
      });

      window.addEventListener('shoppos:network_online', () => {
        this.lastNetworkFailAt = 0;
        if (!this.isOnline) {
          this.isOnline = true;
          this.notify();
          if (!this.isSyncing && getOfflineQueueCount() > 0) {
            this.syncOfflineSales(false);
          }
        }
      });

      window.addEventListener('shoppos:offline_queue_changed', () => {
        // Re-prune blockedItems for anything removed from queue
        const saleIds = new Set(getOfflineSalesQueue().map((s) => s.offlineId));
        const opIds = new Set(getOfflineOperationsQueue().map((o) => o.opId));
        this.blockedItems = this.blockedItems.filter((b) =>
          b.kind === 'sale' ? saleIds.has(b.id) : opIds.has(b.id)
        );
        this.notify();

        // Only auto-sync immediately if truly online, authenticated, and not immediately after a network failure
        const recentlyFailed = Date.now() - this.lastNetworkFailAt < 5000;
        if (this.isOnline && !this.isSyncing && !recentlyFailed && Boolean(getStoredToken()) && getOfflineQueueCount() > 0) {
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
            await api.pingHealth();
            this.isOnline = true;
            this.lastNetworkFailAt = 0;
            this.notify();
          } catch {
            return;
          }
        }

        if (!getStoredToken()) return;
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
        await api.pingHealth();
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

    if (!getStoredToken()) {
      return { success: false, syncedCount: 0 };
    }

    this.isSyncing = true;
    this.lastError = null;
    this.notify();

    let totalSynced = 0;
    const nextBlocked: BlockedSyncItem[] = [];

    try {
      const pushBlockedOps = (list?: Array<{ opId?: string; type?: string; error: string; code?: string }>) => {
        if (!Array.isArray(list)) return;
        list.forEach((b) => {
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
      };

      // Phase 1: Creation operations (category_create, product_create, customer_create)
      // Returns idMappings (tempId -> serverId) which we propagate to remaining queues before Phase 2/3/4
      const phase1Ops = opsQueue.filter(
        (op) => op.type === 'category_create' || op.type === 'product_create' || op.type === 'customer_create'
      );
      if (phase1Ops.length > 0) {
        const resPhase1 = await api.syncOfflineOperations(phase1Ops);
        if (resPhase1?.idMappings && Object.keys(resPhase1.idMappings).length > 0) {
          rewriteOfflineQueuesIdMapping(resPhase1.idMappings);
        }
        if (Array.isArray(resPhase1?.syncedIds) && resPhase1.syncedIds.length > 0) {
          removeSyncedOfflineOperations(resPhase1.syncedIds);
          totalSynced += resPhase1.syncedIds.length;
        }
        pushBlockedOps(resPhase1?.blocked);
      }

      // Phase 2: Product edits, stock adjustments, store settings, and profile updates
      const phase2Ops = getOfflineOperationsQueue().filter(
        (op) =>
          op.type === 'product_update' ||
          op.type === 'stock_adjust' ||
          op.type === 'store_update' ||
          op.type === 'profile_update'
      );
      if (phase2Ops.length > 0) {
        const resPhase2 = await api.syncOfflineOperations(phase2Ops);
        if (Array.isArray(resPhase2?.syncedIds) && resPhase2.syncedIds.length > 0) {
          removeSyncedOfflineOperations(resPhase2.syncedIds);
          totalSynced += resPhase2.syncedIds.length;
        }
        pushBlockedOps(resPhase2?.blocked);
      }

      // Phase 3: Offline sales (read freshly after idMappings rewrite!)
      const currentSalesQueue = getOfflineSalesQueue();
      if (currentSalesQueue.length > 0) {
        const resSales = await api.syncOfflineSales(currentSalesQueue);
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

      // Phase 4: Post-sale ledger & delete operations
      const phase4Ops = getOfflineOperationsQueue().filter(
        (op) =>
          op.type === 'customer_payment' ||
          op.type === 'customer_due' ||
          op.type === 'customer_delete' ||
          op.type === 'product_delete' ||
          op.type === 'category_delete'
      );
      if (phase4Ops.length > 0) {
        const resPhase4 = await api.syncOfflineOperations(phase4Ops);
        if (Array.isArray(resPhase4?.syncedIds) && resPhase4.syncedIds.length > 0) {
          removeSyncedOfflineOperations(resPhase4.syncedIds);
          totalSynced += resPhase4.syncedIds.length;
        }
        pushBlockedOps(resPhase4?.blocked);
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
