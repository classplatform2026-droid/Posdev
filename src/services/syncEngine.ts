import { api, getStoredToken, isLikelyNetworkError } from './api';
import {
  getActiveOfflineScope,
  getOfflineSalesQueue,
  removeSyncedOfflineSales,
  removeOfflineSaleById,
  getOfflineOperationsQueue,
  removeSyncedOfflineOperations,
  removeOfflineOperationById,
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
  storageFullError: string | null;
  blockedItems: BlockedSyncItem[];
}

const PERMANENT_BLOCK_CODES = new Set([
  'FORBIDDEN',
  'STORE_MISMATCH',
  'INVALID_PAYLOAD',
  'PLAN_LIMIT_REACHED',
  'PRODUCT_NOT_FOUND',
  'CUSTOMER_NOT_FOUND',
  'UNKNOWN_OPERATION',
]);

class SyncEngine {
  private isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private isSyncing: boolean = false;
  private pendingResync: boolean = false;
  private lastSyncedAt: number | null = null;
  private lastError: string | null = null;
  private storageFullError: string | null = null;
  private blockedItems: BlockedSyncItem[] = [];
  private listeners: Set<SyncListener> = new Set();
  private timer: any = null;
  private lastNetworkFailAt = 0;
  private consecutiveNetworkFailures = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.isOnline = true;
        this.lastNetworkFailAt = 0;
        this.consecutiveNetworkFailures = 0;
        this.notify();
        this.syncOfflineSales(true);
      });

      window.addEventListener('offline', () => {
        this.isOnline = false;
        this.notify();
      });

      window.addEventListener('shoppos:network_offline', () => {
        this.markNetworkFailure();
        if (this.isOnline) {
          this.isOnline = false;
          this.notify();
        }
      });

      window.addEventListener('shoppos:network_online', () => {
        this.lastNetworkFailAt = 0;
        this.consecutiveNetworkFailures = 0;
        if (!this.isOnline) {
          this.isOnline = true;
          this.notify();
          if (!this.isSyncing && this.hasUnblockedPendingItems()) {
            this.syncOfflineSales(false);
          }
        }
      });

      window.addEventListener('shoppos:offline_storage_full', (e: Event) => {
        const msg =
          (e as CustomEvent)?.detail?.message ||
          'ব্রাউজারের লোকাল স্টোরেজ পূর্ণ! দ্রুত অনলাইনে সিঙ্ক করুন।';
        this.storageFullError = msg;
        this.notify();
      });

      window.addEventListener('shoppos:offline_scope_changed', () => {
        this.blockedItems = [];
        this.lastError = null;
        this.storageFullError = null;
        this.notify();
      });

      window.addEventListener('shoppos:offline_queue_changed', () => {
        // Re-prune blockedItems for anything removed from queue
        const scope = getActiveOfflineScope();
        const saleIds = new Set(getOfflineSalesQueue(scope).map((s) => s.offlineId));
        const opIds = new Set(getOfflineOperationsQueue(scope).map((o) => o.opId));
        this.blockedItems = this.blockedItems.filter((b) =>
          b.kind === 'sale' ? saleIds.has(b.id) : opIds.has(b.id)
        );
        if (this.blockedItems.length === 0 && this.lastError) {
          this.lastError = null;
        }
        this.notify();

        const hasUnblocked = this.hasUnblockedPendingItems(scope);
        if (!hasUnblocked) return;

        // If a sync is currently running and a new unblocked item arrived, run one follow-up pass right after
        if (this.isSyncing) {
          this.pendingResync = true;
          return;
        }

        // Only auto-sync immediately if online, authenticated, and outside failure backoff window
        const inBackoff = Date.now() < this.lastNetworkFailAt + this.getBackoffMs();
        if (this.isOnline && !inBackoff && Boolean(getStoredToken())) {
          this.syncOfflineSales(false);
        }
      });

      // Immediately probe & sync when cashier returns to this tab
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState !== 'visible') return;
          if (this.isSyncing) return;
          if (typeof navigator !== 'undefined' && !navigator.onLine) return;
          if (!getStoredToken()) return;
          if (this.hasUnblockedPendingItems()) {
            this.syncOfflineSales(false);
          } else if (!this.isOnline) {
            api.pingHealth()
              .then(() => {
                this.isOnline = true;
                this.lastNetworkFailAt = 0;
                this.consecutiveNetworkFailures = 0;
                this.notify();
              })
              .catch(() => {});
          }
        });
      }

      // Warn before closing tab/browser when unsynced offline sales or operations exist
      window.addEventListener('beforeunload', (e: BeforeUnloadEvent) => {
        if (getOfflineQueueCount() > 0) {
          e.preventDefault();
          e.returnValue = '';
        }
      });

      // Periodic sync / connectivity check every 15 seconds (respecting exponential backoff)
      this.timer = setInterval(async () => {
        if (this.isSyncing) return;
        const browserOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
        if (!browserOnline) return;
        if (Date.now() < this.lastNetworkFailAt + this.getBackoffMs()) return;

        // If we were marked offline due to transient server/network issue, probe connectivity
        if (!this.isOnline) {
          try {
            await api.pingHealth();
            this.isOnline = true;
            this.lastNetworkFailAt = 0;
            this.consecutiveNetworkFailures = 0;
            this.notify();
          } catch {
            this.markNetworkFailure();
            return;
          }
        }

        if (!getStoredToken()) return;
        if (this.hasUnblockedPendingItems()) {
          this.syncOfflineSales(false);
        }
      }, 15000);
    }
  }

  private getBackoffMs(): number {
    if (this.consecutiveNetworkFailures <= 0) return 0;
    return Math.min(60000, 5000 * Math.pow(2, Math.min(this.consecutiveNetworkFailures - 1, 4)));
  }

  private markNetworkFailure() {
    this.lastNetworkFailAt = Date.now();
    this.consecutiveNetworkFailures = Math.min(this.consecutiveNetworkFailures + 1, 6);
  }

  private getPermanentBlockedIdSet(): Set<string> {
    return new Set(
      this.blockedItems
        .filter((b) => !b.code || PERMANENT_BLOCK_CODES.has(b.code))
        .map((b) => b.id)
    );
  }

  private hasUnblockedPendingItems(scope?: string): boolean {
    const activeScope = scope || getActiveOfflineScope();
    const totalPending = getOfflineQueueCount(activeScope);
    if (totalPending === 0) return false;
    const blockedIdSet = this.getPermanentBlockedIdSet();
    const hasUnblockedSales = getOfflineSalesQueue(activeScope).some((s) => !blockedIdSet.has(s.offlineId));
    const hasUnblockedOps = getOfflineOperationsQueue(activeScope).some((o) => !blockedIdSet.has(o.opId));
    return hasUnblockedSales || hasUnblockedOps;
  }

  public getState(): SyncState {
    return {
      isOnline: this.isOnline,
      isSyncing: this.isSyncing,
      pendingCount: getOfflineQueueCount(),
      lastSyncedAt: this.lastSyncedAt,
      lastError: this.lastError,
      storageFullError: this.storageFullError,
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

  public clearStorageFullError() {
    this.storageFullError = null;
    this.notify();
  }

  public discardBlockedItem(id: string, kind: 'sale' | 'operation') {
    const scope = getActiveOfflineScope();
    if (kind === 'sale') {
      removeOfflineSaleById(id, scope);
    } else {
      removeOfflineOperationById(id, scope);
    }
    this.blockedItems = this.blockedItems.filter((b) => !(b.id === id && b.kind === kind));
    this.lastError = this.blockedItems.length > 0 ? this.blockedItems[0].error : null;
    this.notify();
  }

  public discardAllBlockedItems() {
    const scope = getActiveOfflineScope();
    const saleIds = this.blockedItems.filter((b) => b.kind === 'sale').map((b) => b.id);
    const opIds = this.blockedItems.filter((b) => b.kind === 'operation').map((b) => b.id);
    if (saleIds.length > 0) removeSyncedOfflineSales(saleIds, scope);
    if (opIds.length > 0) removeSyncedOfflineOperations(opIds, scope);
    this.blockedItems = [];
    this.lastError = null;
    this.notify();
  }

  public async syncOfflineSales(forceManual = false): Promise<{ success: boolean; syncedCount: number }> {
    if (this.isSyncing) {
      if (forceManual) this.pendingResync = true;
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
        this.consecutiveNetworkFailures = 0;
      } catch (probeErr) {
        if (isLikelyNetworkError(probeErr)) {
          this.isOnline = false;
          this.markNetworkFailure();
          this.notify();
          return { success: false, syncedCount: 0 };
        }
      }
    }

    const syncScope = getActiveOfflineScope();
    const salesQueue = getOfflineSalesQueue(syncScope);
    const opsQueue = getOfflineOperationsQueue(syncScope);
    if (salesQueue.length === 0 && opsQueue.length === 0) {
      this.isSyncing = false;
      this.blockedItems = [];
      this.lastError = null;
      this.storageFullError = null;
      this.notify();
      return { success: true, syncedCount: 0 };
    }

    if (!getStoredToken()) {
      return { success: false, syncedCount: 0 };
    }

    this.isSyncing = true;
    this.pendingResync = false;
    this.lastError = null;
    this.notify();

    let totalSynced = 0;
    const prevPermanentBlocked = forceManual
      ? new Set<string>()
      : this.getPermanentBlockedIdSet();
    const retainedBlocked: BlockedSyncItem[] = forceManual
      ? []
      : this.blockedItems.filter((b) => prevPermanentBlocked.has(b.id));
    const nextBlocked: BlockedSyncItem[] = [];
    let resolvedAnyTempId = false;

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
      // Returns idMappings (tempId -> serverId) which we propagate to remaining queues & local cache
      const phase1Ops = opsQueue.filter(
        (op) =>
          (op.type === 'category_create' || op.type === 'product_create' || op.type === 'customer_create') &&
          !prevPermanentBlocked.has(op.opId)
      );
      if (phase1Ops.length > 0) {
        const resPhase1 = await api.syncOfflineOperations(phase1Ops);
        if (resPhase1?.idMappings && Object.keys(resPhase1.idMappings).length > 0) {
          resolvedAnyTempId = true;
          rewriteOfflineQueuesIdMapping(resPhase1.idMappings, syncScope);
        }
        if (Array.isArray(resPhase1?.syncedIds) && resPhase1.syncedIds.length > 0) {
          removeSyncedOfflineOperations(resPhase1.syncedIds, syncScope);
          totalSynced += resPhase1.syncedIds.length;
        }
        pushBlockedOps(resPhase1?.blocked);
      }

      // If a temp ID was resolved in Phase 1, retry previously blocked dependent items in Phases 2/3/4
      const activeBlockedSkip = resolvedAnyTempId ? new Set<string>() : prevPermanentBlocked;

      // Phase 2: Product edits, stock adjustments, store settings, and profile updates
      const phase2Ops = getOfflineOperationsQueue(syncScope).filter(
        (op) =>
          (op.type === 'product_update' ||
            op.type === 'stock_adjust' ||
            op.type === 'store_update' ||
            op.type === 'profile_update') &&
          !activeBlockedSkip.has(op.opId)
      );
      if (phase2Ops.length > 0) {
        const resPhase2 = await api.syncOfflineOperations(phase2Ops);
        if (Array.isArray(resPhase2?.syncedIds) && resPhase2.syncedIds.length > 0) {
          removeSyncedOfflineOperations(resPhase2.syncedIds, syncScope);
          totalSynced += resPhase2.syncedIds.length;
        }
        pushBlockedOps(resPhase2?.blocked);
      }

      // Phase 3: Offline sales (read freshly after idMappings rewrite!)
      const currentSalesQueue = getOfflineSalesQueue(syncScope).filter(
        (s) => !activeBlockedSkip.has(s.offlineId)
      );
      if (currentSalesQueue.length > 0) {
        const resSales = await api.syncOfflineSales(currentSalesQueue);
        if (Array.isArray(resSales?.syncedIds) && resSales.syncedIds.length > 0) {
          removeSyncedOfflineSales(resSales.syncedIds, syncScope);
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
      const phase4Ops = getOfflineOperationsQueue(syncScope).filter(
        (op) =>
          (op.type === 'customer_payment' ||
            op.type === 'customer_due' ||
            op.type === 'customer_delete' ||
            op.type === 'product_delete' ||
            op.type === 'category_delete') &&
          !activeBlockedSkip.has(op.opId)
      );
      if (phase4Ops.length > 0) {
        const resPhase4 = await api.syncOfflineOperations(phase4Ops);
        if (Array.isArray(resPhase4?.syncedIds) && resPhase4.syncedIds.length > 0) {
          removeSyncedOfflineOperations(resPhase4.syncedIds, syncScope);
          totalSynced += resPhase4.syncedIds.length;
        }
        pushBlockedOps(resPhase4?.blocked);
      }

      // Merge newly blocked items with any skipped permanent blocked items (only if still in queue)
      const currentSaleIds = new Set(getOfflineSalesQueue(syncScope).map((s) => s.offlineId));
      const currentOpIds = new Set(getOfflineOperationsQueue(syncScope).map((o) => o.opId));
      const mergedMap = new Map<string, BlockedSyncItem>();
      for (const b of resolvedAnyTempId ? nextBlocked : [...retainedBlocked, ...nextBlocked]) {
        const stillExists = b.kind === 'sale' ? currentSaleIds.has(b.id) : currentOpIds.has(b.id);
        if (stillExists) {
          mergedMap.set(`${b.kind}:${b.id}`, b);
        }
      }
      const mergedBlocked = Array.from(mergedMap.values());

      // Only apply blocked list update if user is still in the same store scope
      if (getActiveOfflineScope() === syncScope) {
        this.blockedItems = mergedBlocked;
        this.lastError = mergedBlocked.length > 0 ? mergedBlocked[0].error : null;
      }

      this.consecutiveNetworkFailures = 0;
      this.lastNetworkFailAt = 0;

      if (totalSynced > 0) {
        this.lastSyncedAt = Date.now();
        this.storageFullError = null;
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('shoppos:offline_sync_completed', {
              detail: { count: totalSynced, scope: syncScope },
            })
          );
        }
      }

      this.isSyncing = false;
      this.notify();

      // If more unblocked items arrived mid-sync, run one follow-up pass immediately
      if (this.pendingResync && this.isOnline && this.hasUnblockedPendingItems()) {
        this.pendingResync = false;
        void this.syncOfflineSales(false);
      }

      return { success: mergedBlocked.length === 0, syncedCount: totalSynced };
    } catch (err: any) {
      console.warn('[SyncEngine] Sync failed:', err);
      if (isLikelyNetworkError(err)) {
        this.isOnline = false;
        this.markNetworkFailure();
      }
      this.isSyncing = false;
      this.pendingResync = false;
      this.lastError = err?.message || 'Sync failed';
      this.notify();
      return { success: false, syncedCount: totalSynced };
    }
  }
}

export const syncEngine = new SyncEngine();
