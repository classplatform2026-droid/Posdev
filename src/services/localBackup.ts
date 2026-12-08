import { Product, Sale, Customer, StoreInfo } from '../types';
import {
  getActiveOfflineScope,
  getLocallyCachedCategories,
  getLocallyCachedCustomers,
  getLocallyCachedProducts,
  getLocallyCachedSales,
  getLocallyCachedStoreInfo,
  getOfflineOperationsQueue,
  getOfflineSalesQueue,
} from './offlineQueue';

export type BackupPermissionState =
  | 'connected'
  | 'needs_permission'
  | 'not_configured'
  | 'unsupported'
  | 'iframe_blocked';

export type BackupTrigger = 'manual' | 'auto';
export type BackupDeliveryMode = 'folder' | 'download';

export interface BackupStats {
  productsCount: number;
  salesCount: number;
  customersCount: number;
  categoriesCount: number;
  pendingOfflineCount: number;
  fileSizeBytes: number;
}

export interface BackupLogEntry {
  id: string;
  at: string;
  trigger: BackupTrigger;
  mode: BackupDeliveryMode;
  files: string[];
  sizeBytes: number;
  offlineMode: boolean;
}

export interface LocalBackupConfig {
  autoBackupEnabled: boolean;
  folderName: string | null;
  lastBackupAt: string | null;
  lastBackupTrigger: BackupTrigger | null;
  lastBackupMode: BackupDeliveryMode | null;
  lastBackupFiles: string[];
  lastBackupError: string | null;
  lastBackupStats: BackupStats | null;
  recentLogs: BackupLogEntry[];
}

export interface LocalBackupSnapshotInput {
  scope?: string;
  storeInfo: StoreInfo;
  categories: string[];
  products: Product[];
  sales: Sale[];
  customers: Customer[];
}

export interface LocalBackupState {
  supported: boolean;
  iframeBlocked: boolean;
  permissionState: BackupPermissionState;
  folderName: string | null;
  isBackingUp: boolean;
  config: LocalBackupConfig;
}

interface StoredHandleRecord {
  scope: string;
  folderName: string;
  savedAt: string;
  handle: any;
}

const IDB_NAME = 'shoppos_local_backup_db';
const IDB_VERSION = 1;
const IDB_STORE = 'directory_handles';
const CONFIG_KEY_PREFIX = 'shoppos_local_backup_config';
const BACKUP_CHANGED_EVENT = 'shoppos:local_backup_changed';

function getConfigKey(scope?: string): string {
  const cleanScope = (scope || '').trim() || getActiveOfflineScope();
  return `${CONFIG_KEY_PREFIX}_${cleanScope}`;
}

export function getLocalDateSlug(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getBackupFileNames(date = new Date()): { datedFile: string; latestFile: string } {
  return {
    datedFile: `shoppos-backup-${getLocalDateSlug(date)}.json`,
    latestFile: 'shoppos-backup-latest.json',
  };
}

export function isFileSystemAccessSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as any).showDirectoryPicker === 'function'
  );
}

function isLikelyIframeRestrictionError(err: any): boolean {
  const name = String(err?.name || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    name === 'SecurityError' ||
    msg.includes('cross origin sub frames') ||
    msg.includes('cross-origin') ||
    msg.includes('user activation') === false && msg.includes('sub frame')
  );
}

const DEFAULT_CONFIG: LocalBackupConfig = {
  autoBackupEnabled: true,
  folderName: null,
  lastBackupAt: null,
  lastBackupTrigger: null,
  lastBackupMode: null,
  lastBackupFiles: [],
  lastBackupError: null,
  lastBackupStats: null,
  recentLogs: [],
};

export function getLocalBackupConfig(scope?: string): LocalBackupConfig {
  try {
    const raw = localStorage.getItem(getConfigKey(scope));
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      lastBackupFiles: Array.isArray(parsed?.lastBackupFiles) ? parsed.lastBackupFiles : [],
      recentLogs: Array.isArray(parsed?.recentLogs) ? parsed.recentLogs : [],
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function saveLocalBackupConfig(config: LocalBackupConfig, scope?: string) {
  try {
    localStorage.setItem(getConfigKey(scope), JSON.stringify(config));
  } catch (err) {
    console.warn('[LocalBackup] Failed to persist config:', err);
  }
}

function emitBackupChanged(scope?: string) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(BACKUP_CHANGED_EVENT, { detail: { scope: scope || getActiveOfflineScope() } }));
}

export function subscribeToLocalBackupChanges(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => listener();
  window.addEventListener(BACKUP_CHANGED_EVENT, handler);
  return () => window.removeEventListener(BACKUP_CHANGED_EVENT, handler);
}

function openBackupDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'scope' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

async function saveDirectoryHandleRecord(record: StoredHandleRecord): Promise<void> {
  const db = await openBackupDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    store.put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to save directory handle'));
  });
  db.close();
}

async function getDirectoryHandleRecord(scope?: string): Promise<StoredHandleRecord | null> {
  const cleanScope = (scope || '').trim() || getActiveOfflineScope();
  try {
    const db = await openBackupDb();
    const record = await new Promise<StoredHandleRecord | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(cleanScope);
      req.onsuccess = () => resolve((req.result as StoredHandleRecord) || null);
      req.onerror = () => reject(req.error || new Error('Failed to read directory handle'));
    });
    db.close();
    return record;
  } catch {
    return null;
  }
}

async function deleteDirectoryHandleRecord(scope?: string): Promise<void> {
  const cleanScope = (scope || '').trim() || getActiveOfflineScope();
  try {
    const db = await openBackupDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.delete(cleanScope);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to remove directory handle'));
    });
    db.close();
  } catch {}
}

let activeBackupInProgress = false;
let iframeBlockedRuntime = false;

export async function getLocalBackupState(scope?: string): Promise<LocalBackupState> {
  const cleanScope = (scope || '').trim() || getActiveOfflineScope();
  const config = getLocalBackupConfig(cleanScope);
  const supported = isFileSystemAccessSupported();

  if (!supported) {
    return {
      supported: false,
      iframeBlocked: false,
      permissionState: 'unsupported',
      folderName: config.folderName,
      isBackingUp: activeBackupInProgress,
      config,
    };
  }

  if (iframeBlockedRuntime) {
    return {
      supported: true,
      iframeBlocked: true,
      permissionState: 'iframe_blocked',
      folderName: config.folderName,
      isBackingUp: activeBackupInProgress,
      config,
    };
  }

  const record = await getDirectoryHandleRecord(cleanScope);
  if (!record?.handle) {
    return {
      supported: true,
      iframeBlocked: false,
      permissionState: 'not_configured',
      folderName: null,
      isBackingUp: activeBackupInProgress,
      config,
    };
  }

  const folderName = record.folderName || record.handle?.name || config.folderName || 'Backup Folder';
  let permissionState: BackupPermissionState = 'needs_permission';
  try {
    if (typeof record.handle.queryPermission === 'function') {
      const status = await record.handle.queryPermission({ mode: 'readwrite' });
      permissionState = status === 'granted' ? 'connected' : 'needs_permission';
    } else {
      permissionState = 'connected';
    }
  } catch {
    permissionState = 'needs_permission';
  }

  return {
    supported: true,
    iframeBlocked: false,
    permissionState,
    folderName,
    isBackingUp: activeBackupInProgress,
    config: {
      ...config,
      folderName,
    },
  };
}

export function buildFullBackupBundle(input?: Partial<LocalBackupSnapshotInput>) {
  const scope = (input?.scope || '').trim() || getActiveOfflineScope();
  const storeInfo = input?.storeInfo || getLocallyCachedStoreInfo(scope) || {};
  const categories = input?.categories || getLocallyCachedCategories(scope) || [];
  const products = input?.products || getLocallyCachedProducts(scope) || [];
  const sales = input?.sales || getLocallyCachedSales(scope) || [];
  const customers = input?.customers || getLocallyCachedCustomers(scope) || [];
  const offlineSalesQueue = getOfflineSalesQueue(scope);
  const offlineOperationsQueue = getOfflineOperationsQueue(scope);

  const now = new Date();
  const localDate = getLocalDateSlug(now);
  const pendingOfflineCount = offlineSalesQueue.length + offlineOperationsQueue.length;

  const bundle = {
    backupFormat: 'shoppos-local-backup-v1',
    createdAt: now.toISOString(),
    localDate,
    storeId: scope,
    storeName: storeInfo?.name || 'ShopPOS',
    offlineMode: typeof navigator !== 'undefined' ? !navigator.onLine : false,
    summary: {
      productsCount: products.length,
      salesCount: sales.length,
      customersCount: customers.length,
      categoriesCount: categories.length,
      pendingOfflineCount,
    },
    data: {
      storeInfo,
      categories,
      products,
      sales,
      customers,
      offlineQueues: {
        sales: offlineSalesQueue,
        operations: offlineOperationsQueue,
      },
    },
  };

  const jsonContent = JSON.stringify(bundle, null, 2);
  const sizeBytes = new Blob([jsonContent]).size;

  return {
    bundle,
    jsonContent,
    sizeBytes,
    now,
    stats: {
      productsCount: products.length,
      salesCount: sales.length,
      customersCount: customers.length,
      categoriesCount: categories.length,
      pendingOfflineCount,
      fileSizeBytes: sizeBytes,
    } as BackupStats,
  };
}

async function writeFileToDirectory(dirHandle: any, fileName: string, content: string): Promise<void> {
  const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
}

function triggerBrowserJsonDownload(fileName: string, jsonContent: string): void {
  const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function recordBackupResult(params: {
  scope: string;
  folderName: string | null;
  trigger: BackupTrigger;
  mode: BackupDeliveryMode;
  files: string[];
  stats: BackupStats;
  now: Date;
  offlineMode: boolean;
}) {
  const prev = getLocalBackupConfig(params.scope);
  const logEntry: BackupLogEntry = {
    id: `bkp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    at: params.now.toISOString(),
    trigger: params.trigger,
    mode: params.mode,
    files: params.files,
    sizeBytes: params.stats.fileSizeBytes,
    offlineMode: params.offlineMode,
  };
  const nextConfig: LocalBackupConfig = {
    ...prev,
    folderName: params.folderName ?? prev.folderName,
    lastBackupAt: params.now.toISOString(),
    lastBackupTrigger: params.trigger,
    lastBackupMode: params.mode,
    lastBackupFiles: params.files,
    lastBackupError: null,
    lastBackupStats: params.stats,
    recentLogs: [logEntry, ...prev.recentLogs].slice(0, 8),
  };
  saveLocalBackupConfig(nextConfig, params.scope);
}

function recordBackupError(scope: string, errorMessage: string) {
  const prev = getLocalBackupConfig(scope);
  saveLocalBackupConfig(
    {
      ...prev,
      lastBackupError: errorMessage,
    },
    scope
  );
}

export async function runLocalBackup(options: {
  trigger: BackupTrigger;
  snapshot?: Partial<LocalBackupSnapshotInput>;
  allowDownloadFallback?: boolean;
}): Promise<{ ok: boolean; mode?: BackupDeliveryMode; files?: string[]; message?: string }> {
  const scope = (options.snapshot?.scope || '').trim() || getActiveOfflineScope();
  const config = getLocalBackupConfig(scope);

  if (options.trigger === 'auto' && !config.autoBackupEnabled) {
    return { ok: false, message: 'অটো-ব্যাকআপ বন্ধ আছে' };
  }

  if (activeBackupInProgress) {
    return { ok: false, message: 'ব্যাকআপ প্রক্রিয়া চলমান আছে' };
  }

  activeBackupInProgress = true;
  emitBackupChanged(scope);

  try {
    const { jsonContent, stats, now, bundle } = buildFullBackupBundle(options.snapshot);
    const { datedFile, latestFile } = getBackupFileNames(now);

    if (isFileSystemAccessSupported() && !iframeBlockedRuntime) {
      const record = await getDirectoryHandleRecord(scope);
      if (record?.handle) {
        let permission = 'prompt';
        try {
          permission =
            typeof record.handle.queryPermission === 'function'
              ? await record.handle.queryPermission({ mode: 'readwrite' })
              : 'granted';

          if (permission !== 'granted' && options.trigger === 'manual') {
            if (typeof record.handle.requestPermission === 'function') {
              permission = await record.handle.requestPermission({ mode: 'readwrite' });
            }
          }
        } catch {
          permission = 'denied';
        }

        if (permission === 'granted') {
          try {
            await writeFileToDirectory(record.handle, datedFile, jsonContent);
            await writeFileToDirectory(record.handle, latestFile, jsonContent);
            const folderName = record.folderName || record.handle.name || config.folderName;
            recordBackupResult({
              scope,
              folderName,
              trigger: options.trigger,
              mode: 'folder',
              files: [datedFile, latestFile],
              stats,
              now,
              offlineMode: bundle.offlineMode,
            });
            return {
              ok: true,
              mode: 'folder',
              files: [datedFile, latestFile],
              message: `"${folderName}" ফোল্ডারে ব্যাকআপ সংরক্ষিত হয়েছে`,
            };
          } catch (writeErr: any) {
            const msg = writeErr?.message || 'ফোল্ডারে ব্যাকআপ ফাইল লেখা যায়নি';
            recordBackupError(scope, msg);
            if (options.trigger === 'auto' || !options.allowDownloadFallback) {
              return { ok: false, message: msg };
            }
          }
        } else if (options.trigger === 'auto') {
          return {
            ok: false,
            message: 'ফোল্ডারের অনুমতি পুনরায় প্রয়োজন',
          };
        }
      } else if (options.trigger === 'auto') {
        return { ok: false, message: 'ব্যাকআপ ফোল্ডার নির্বাচিত নয়' };
      }
    } else if (options.trigger === 'auto') {
      return { ok: false, message: 'এই ব্রাউজারে ফোল্ডার অটো-ব্যাকআপ সমর্থিত নয়' };
    }

    // Manual Download Fallback (when no folder configured, unsupported browser, or iframe blocked)
    if (options.allowDownloadFallback) {
      triggerBrowserJsonDownload(datedFile, jsonContent);
      recordBackupResult({
        scope,
        folderName: config.folderName,
        trigger: options.trigger,
        mode: 'download',
        files: [datedFile],
        stats,
        now,
        offlineMode: bundle.offlineMode,
      });
      return {
        ok: true,
        mode: 'download',
        files: [datedFile],
        message: 'ব্যাকআপ ফাইলটি আপনার ডিভাইসে ডাউনলোড হয়েছে',
      };
    }

    return { ok: false, message: 'ফোল্ডার নির্বাচন বা অনুমতি প্রয়োজন' };
  } finally {
    activeBackupInProgress = false;
    emitBackupChanged(scope);
  }
}

export async function pickBackupFolderAndSave(
  snapshot?: Partial<LocalBackupSnapshotInput>
): Promise<{ ok: boolean; folderName?: string; iframeBlocked?: boolean; message: string }> {
  const scope = (snapshot?.scope || '').trim() || getActiveOfflineScope();

  if (!isFileSystemAccessSupported()) {
    return {
      ok: false,
      message:
        'এই ব্রাউজার সরাসরি ফোল্ডার নির্বাচন সমর্থন করে না। Chrome বা Edge ব্যবহার করুন অথবা ম্যানুয়াল ব্যাকআপ ডাউনলোড করুন।',
    };
  }

  try {
    const dirHandle = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
    iframeBlockedRuntime = false;
    const folderName = dirHandle?.name || 'Backup Folder';

    await saveDirectoryHandleRecord({
      scope,
      folderName,
      savedAt: new Date().toISOString(),
      handle: dirHandle,
    });

    const prevConfig = getLocalBackupConfig(scope);
    saveLocalBackupConfig(
      {
        ...prevConfig,
        folderName,
        lastBackupError: null,
      },
      scope
    );

    const writeRes = await runLocalBackup({
      trigger: 'manual',
      snapshot: { ...snapshot, scope },
      allowDownloadFallback: false,
    });

    emitBackupChanged(scope);
    return {
      ok: true,
      folderName,
      message: writeRes.ok
        ? `"${folderName}" ফোল্ডার যুক্ত হয়েছে ও প্রথম ব্যাকআপ সংরক্ষিত হয়েছে`
        : `"${folderName}" ফোল্ডার যুক্ত হয়েছে`,
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { ok: false, message: 'ফোল্ডার নির্বাচন বাতিল করা হয়েছে' };
    }
    if (isLikelyIframeRestrictionError(err)) {
      iframeBlockedRuntime = true;
      emitBackupChanged(scope);
      return {
        ok: false,
        iframeBlocked: true,
        message:
          'এমবেডেড প্রিভিউ উইন্ডোতে ব্রাউজার ফোল্ডার অ্যাক্সেস সীমাবদ্ধ রাখে। মূল ব্রাউজার ট্যাব বা ইনস্টল করা অ্যাপ থেকে ফোল্ডার নির্বাচন কাজ করবে, অথবা নিচের বাটনে ম্যানুয়াল ডাউনলোড করতে পারবেন।',
      };
    }
    const msg = err?.message || 'ফোল্ডার নির্বাচন করা যায়নি';
    recordBackupError(scope, msg);
    emitBackupChanged(scope);
    return { ok: false, message: msg };
  }
}

export async function reauthorizeBackupFolder(
  snapshot?: Partial<LocalBackupSnapshotInput>
): Promise<{ ok: boolean; message: string }> {
  const scope = (snapshot?.scope || '').trim() || getActiveOfflineScope();
  const record = await getDirectoryHandleRecord(scope);
  if (!record?.handle) {
    return { ok: false, message: 'পূর্বের কোনো ফোল্ডার পাওয়া যায়নি—অনুগ্রহ করে নতুন করে নির্বাচন করুন' };
  }

  try {
    const perm =
      typeof record.handle.requestPermission === 'function'
        ? await record.handle.requestPermission({ mode: 'readwrite' })
        : 'granted';

    if (perm !== 'granted') {
      emitBackupChanged(scope);
      return { ok: false, message: 'ফোল্ডার লেখার অনুমতি পাওয়া যায়নি' };
    }

    const res = await runLocalBackup({
      trigger: 'manual',
      snapshot: { ...snapshot, scope },
      allowDownloadFallback: false,
    });
    emitBackupChanged(scope);
    return {
      ok: res.ok,
      message: res.message || 'ফোল্ডার পুনরায় অনুমোদিত ও ব্যাকআপ সম্পন্ন হয়েছে',
    };
  } catch (err: any) {
    const msg = err?.message || 'ফোল্ডার অনুমোদন দেওয়া যায়নি';
    recordBackupError(scope, msg);
    emitBackupChanged(scope);
    return { ok: false, message: msg };
  }
}

export async function disconnectBackupFolder(scope?: string): Promise<void> {
  const cleanScope = (scope || '').trim() || getActiveOfflineScope();
  await deleteDirectoryHandleRecord(cleanScope);
  const prev = getLocalBackupConfig(cleanScope);
  saveLocalBackupConfig(
    {
      ...prev,
      folderName: null,
      lastBackupError: null,
    },
    cleanScope
  );
  emitBackupChanged(cleanScope);
}

export function setAutoBackupEnabled(enabled: boolean, scope?: string): void {
  const cleanScope = (scope || '').trim() || getActiveOfflineScope();
  const prev = getLocalBackupConfig(cleanScope);
  saveLocalBackupConfig(
    {
      ...prev,
      autoBackupEnabled: enabled,
    },
    cleanScope
  );
  emitBackupChanged(cleanScope);
}
