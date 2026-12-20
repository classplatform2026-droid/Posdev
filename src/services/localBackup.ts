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
import { buildSimpleExcelSheet, buildXlsxWorkbookBytes, ExcelSheetData } from '../utils/excelExport';

export type BackupPermissionState =
  | 'connected'
  | 'needs_permission'
  | 'not_configured'
  | 'unsupported'
  | 'iframe_blocked';

export type BackupTrigger = 'manual' | 'auto';
export type BackupDeliveryMode = 'folder' | 'download';

export interface BackupFormatSelection {
  json: boolean;
  excel: boolean;
}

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
  autoBackupIntervalMinutes: number;
  backupFormats: BackupFormatSelection;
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

function normalizeFormats(formats?: Partial<BackupFormatSelection>): BackupFormatSelection {
  const json = Boolean(formats?.json);
  const excel = Boolean(formats?.excel);
  if (!json && !excel) {
    return { json: true, excel: false };
  }
  return { json, excel };
}

export const SINGLE_AUTO_BACKUP_FILE = 'shoppos-auto-backup.json';

export function getSingleAutoBackupFileName(): string {
  return SINGLE_AUTO_BACKUP_FILE;
}

export function getDailyBackupFileNames(
  date = new Date(),
  formats?: Partial<BackupFormatSelection>
): { jsonFile: string | null; excelFile: string | null; activeFiles: string[] } {
  const slug = getLocalDateSlug(date);
  const norm = normalizeFormats(formats);
  const jsonFile = norm.json ? `shoppos-backup-${slug}.json` : null;
  const excelFile = norm.excel ? `shoppos-backup-${slug}.xlsx` : null;
  const activeFiles = [jsonFile, excelFile].filter(Boolean) as string[];
  return { jsonFile, excelFile, activeFiles };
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
    msg.includes('sub frame')
  );
}

const DEFAULT_CONFIG: LocalBackupConfig = {
  autoBackupEnabled: true,
  autoBackupIntervalMinutes: 15,
  backupFormats: { json: true, excel: false },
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
    if (!raw) return { ...DEFAULT_CONFIG, backupFormats: { ...DEFAULT_CONFIG.backupFormats } };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      backupFormats: normalizeFormats(parsed?.backupFormats),
      lastBackupFiles: Array.isArray(parsed?.lastBackupFiles) ? parsed.lastBackupFiles : [],
      recentLogs: Array.isArray(parsed?.recentLogs) ? parsed.recentLogs : [],
    };
  } catch {
    return { ...DEFAULT_CONFIG, backupFormats: { ...DEFAULT_CONFIG.backupFormats } };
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
  window.dispatchEvent(
    new CustomEvent(BACKUP_CHANGED_EVENT, { detail: { scope: scope || getActiveOfflineScope() } })
  );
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

const handleCache = new Map<string, StoredHandleRecord | null>();

async function saveDirectoryHandleRecord(record: StoredHandleRecord): Promise<void> {
  handleCache.set(record.scope, record);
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
  if (handleCache.has(cleanScope)) {
    return handleCache.get(cleanScope) || null;
  }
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
    const resolved = record || null;
    handleCache.set(cleanScope, resolved);
    return resolved;
  } catch {
    return null;
  }
}

async function deleteDirectoryHandleRecord(scope?: string): Promise<void> {
  const cleanScope = (scope || '').trim() || getActiveOfflineScope();
  handleCache.delete(cleanScope);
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
  const jsonSizeBytes = new Blob([jsonContent]).size;

  return {
    bundle,
    jsonContent,
    sizeBytes: jsonSizeBytes,
    now,
    stats: {
      productsCount: products.length,
      salesCount: sales.length,
      customersCount: customers.length,
      categoriesCount: categories.length,
      pendingOfflineCount,
      fileSizeBytes: jsonSizeBytes,
    } as BackupStats,
  };
}

export function buildExcelBackupBytes(
  bundle: ReturnType<typeof buildFullBackupBundle>['bundle']
): Uint8Array {
  const { storeInfo, categories, products, sales, customers, offlineQueues } = bundle.data;
  type SimpleRow = Array<string | number | boolean | null | undefined>;

  const summaryRows: SimpleRow[] = [
    ['Store Name', storeInfo?.name || bundle.storeName || 'ShopPOS'],
    ['Branch', storeInfo?.branch || ''],
    ['Phone', storeInfo?.phone || ''],
    ['Address', storeInfo?.address || ''],
    ['Currency', storeInfo?.currency || '৳'],
    ['Tax Rate (%)', Number(storeInfo?.taxRate || 0)],
    ['Backup Date', bundle.localDate],
    ['Backup Timestamp (ISO)', bundle.createdAt],
    ['Offline Mode', bundle.offlineMode ? 'Yes' : 'No'],
    ['Total Products', products.length],
    ['Total Sales', sales.length],
    ['Total Due Book Customers', customers.length],
    ['Total Categories', categories.length],
    ['Pending Offline Queue', bundle.summary.pendingOfflineCount],
    ['Categories List', categories.join(', ')],
  ];

  const productRows: SimpleRow[] = products.map((p) => [
    p.id,
    p.name,
    p.category,
    p.barcode || '',
    Number(p.price || 0),
    Number(p.costPrice ?? 0),
    Number(p.stock || 0),
    p.unit || '',
    Number(p.lowStockThreshold ?? 0),
  ]);

  const saleRows: SimpleRow[] = sales.map((s) => {
    const itemsSummary = (s.items || [])
      .map((it) => `${it.productName} x${it.quantity} (${it.totalPrice})`)
      .join('; ');
    return [
      s.invoiceNo,
      s.createdAt,
      s.customerName || '',
      s.customerPhone || '',
      s.paymentMethod,
      Number(s.subtotal || 0),
      Number(s.discountAmount || 0),
      Number(s.taxAmount || 0),
      Number(s.total || 0),
      s.status,
      Number(s.refundedTotal || 0),
      s.cashierName || '',
      s.isOfflineQueued ? 'Yes' : 'No',
      itemsSummary,
    ];
  });

  const dueBookRows: SimpleRow[] = customers.map((c) => [
    c.id,
    c.name,
    c.phone,
    c.address || '',
    Number(c.totalDue || 0),
    Number(c.totalPaid || 0),
    c.lastTransactionDate || '',
    c.createdAt,
  ]);

  const ledgerRows: SimpleRow[] = [];
  customers.forEach((c) => {
    (c.transactions || []).forEach((tx) => {
      ledgerRows.push([
        c.name,
        c.phone,
        tx.type === 'due' ? 'Due Added' : 'Payment Received',
        Number(tx.amount || 0),
        Number(tx.balanceAfter || 0),
        tx.paymentMethod || '',
        tx.invoiceNo || '',
        tx.date,
        tx.note || '',
      ]);
    });
  });

  const offlineQueueRows: SimpleRow[] = [
    ...(offlineQueues?.sales || []).map((qs) => [
      'Offline Sale',
      qs.invoiceNo,
      qs.createdAt,
      Number(qs.total || 0),
      qs.paymentMethod,
      qs.customerName || '',
      JSON.stringify(qs.items || []),
    ]),
    ...(offlineQueues?.operations || []).map((qo) => [
      `Op: ${qo.type}`,
      qo.opId,
      qo.createdAt,
      Number(qo.payload?.amount ?? qo.payload?.stock ?? 0),
      qo.payload?.paymentMethod || '',
      qo.payload?.customerName || qo.payload?.name || '',
      JSON.stringify(qo.payload || {}),
    ]),
  ];

  const sheets: ExcelSheetData[] = [
    buildSimpleExcelSheet('Summary', ['Field', 'Value'], summaryRows, 'FF1E3A8A'),
    buildSimpleExcelSheet(
      'Products',
      [
        'Product ID',
        'Name',
        'Category',
        'Barcode',
        'Selling Price',
        'Cost Price',
        'Stock',
        'Unit',
        'Low Stock Threshold',
      ],
      productRows,
      'FF2563EB'
    ),
    buildSimpleExcelSheet(
      'Sales',
      [
        'Invoice No',
        'Date',
        'Customer Name',
        'Customer Phone',
        'Payment Method',
        'Subtotal',
        'Discount',
        'Tax',
        'Total',
        'Status',
        'Refunded Total',
        'Cashier',
        'Offline Queued',
        'Items',
      ],
      saleRows,
      'FF047857'
    ),
    buildSimpleExcelSheet(
      'Due Book',
      [
        'Customer ID',
        'Name',
        'Phone',
        'Address',
        'Current Due',
        'Total Paid',
        'Last Activity',
        'Created At',
      ],
      dueBookRows,
      'FF6D28D9'
    ),
    buildSimpleExcelSheet(
      'Due Ledger',
      [
        'Customer Name',
        'Phone',
        'Type',
        'Amount',
        'Balance After',
        'Payment Method',
        'Invoice No',
        'Date',
        'Note',
      ],
      ledgerRows,
      'FF0F766E'
    ),
    buildSimpleExcelSheet(
      'Offline Queue',
      ['Kind', 'Ref ID', 'Created At', 'Amount/Value', 'Method', 'Customer', 'Details'],
      offlineQueueRows,
      'FFD97706'
    ),
  ];

  return buildXlsxWorkbookBytes(sheets, storeInfo?.currency || '৳');
}

async function writeBlobToDirectory(dirHandle: any, fileName: string, blob: Blob): Promise<void> {
  const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(blob);
  await writable.close();
}

function triggerBrowserBlobDownload(fileName: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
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
  formatsOverride?: Partial<BackupFormatSelection>;
}): Promise<{ ok: boolean; mode?: BackupDeliveryMode; files?: string[]; message?: string }> {
  const scope = (options.snapshot?.scope || '').trim() || getActiveOfflineScope();
  const config = getLocalBackupConfig(scope);
  const activeFormats = normalizeFormats(options.formatsOverride || config.backupFormats);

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

    const filesToOutput: Array<{ name: string; blob: Blob }> = [];
    let totalBytes = 0;

    if (options.trigger === 'auto') {
      // Owner auto backup ALWAYS updates strictly one single file in place
      const jsonBlob = new Blob([jsonContent], { type: 'application/json;charset=utf-8;' });
      filesToOutput.push({ name: SINGLE_AUTO_BACKUP_FILE, blob: jsonBlob });
      totalBytes = jsonBlob.size;
    } else {
      const { jsonFile, excelFile } = getDailyBackupFileNames(now, activeFormats);
      if (jsonFile) {
        const jsonBlob = new Blob([jsonContent], { type: 'application/json;charset=utf-8;' });
        filesToOutput.push({ name: jsonFile, blob: jsonBlob });
        totalBytes += jsonBlob.size;
      }
      if (excelFile) {
        const xlsxBytes = buildExcelBackupBytes(bundle);
        const xlsxBuffer = xlsxBytes.buffer.slice(
          xlsxBytes.byteOffset,
          xlsxBytes.byteOffset + xlsxBytes.byteLength
        ) as ArrayBuffer;
        const xlsxBlob = new Blob([xlsxBuffer], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
        filesToOutput.push({ name: excelFile, blob: xlsxBlob });
        totalBytes += xlsxBlob.size;
      }
    }

    const updatedStats: BackupStats = {
      ...stats,
      fileSizeBytes: totalBytes,
    };
    const fileNames = filesToOutput.map((f) => f.name);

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
            for (const f of filesToOutput) {
              await writeBlobToDirectory(record.handle, f.name, f.blob);
            }
            const folderName = record.folderName || record.handle.name || config.folderName;
            recordBackupResult({
              scope,
              folderName,
              trigger: options.trigger,
              mode: 'folder',
              files: fileNames,
              stats: updatedStats,
              now,
              offlineMode: bundle.offlineMode,
            });
            return {
              ok: true,
              mode: 'folder',
              files: fileNames,
              message: `"${folderName}" ফোল্ডারে আজকের ব্যাকআপ (${fileNames.join(', ')}) সংরক্ষিত হয়েছে`,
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

    // Manual Download Fallback (or direct manual download)
    if (options.allowDownloadFallback) {
      filesToOutput.forEach((f, idx) => {
        setTimeout(() => {
          triggerBrowserBlobDownload(f.name, f.blob);
        }, idx * 180);
      });
      recordBackupResult({
        scope,
        folderName: config.folderName,
        trigger: options.trigger,
        mode: 'download',
        files: fileNames,
        stats: updatedStats,
        now,
        offlineMode: bundle.offlineMode,
      });
      return {
        ok: true,
        mode: 'download',
        files: fileNames,
        message: `ব্যাকআপ ফাইল (${fileNames.join(', ')}) আপনার ডিভাইসে ডাউনলোড হয়েছে`,
      };
    }

    return { ok: false, message: 'ফোল্ডার নির্বাচন বা অনুমতি প্রয়োজন' };
  } finally {
    activeBackupInProgress = false;
    emitBackupChanged(scope);
  }
}

export async function downloadBackupFiles(options: {
  snapshot?: Partial<LocalBackupSnapshotInput>;
  formats?: Partial<BackupFormatSelection>;
}): Promise<{ ok: boolean; files: string[]; message: string }> {
  const scope = (options.snapshot?.scope || '').trim() || getActiveOfflineScope();
  const config = getLocalBackupConfig(scope);
  const activeFormats = normalizeFormats(options.formats || config.backupFormats);

  const { jsonContent, stats, now, bundle } = buildFullBackupBundle(options.snapshot);
  const { jsonFile, excelFile } = getDailyBackupFileNames(now, activeFormats);

  const filesToDownload: Array<{ name: string; blob: Blob }> = [];
  let totalBytes = 0;

  if (jsonFile) {
    const jsonBlob = new Blob([jsonContent], { type: 'application/json;charset=utf-8;' });
    filesToDownload.push({ name: jsonFile, blob: jsonBlob });
    totalBytes += jsonBlob.size;
  }

  if (excelFile) {
    const xlsxBytes = buildExcelBackupBytes(bundle);
    const xlsxBuffer = xlsxBytes.buffer.slice(
      xlsxBytes.byteOffset,
      xlsxBytes.byteOffset + xlsxBytes.byteLength
    ) as ArrayBuffer;
    const xlsxBlob = new Blob([xlsxBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    filesToDownload.push({ name: excelFile, blob: xlsxBlob });
    totalBytes += xlsxBlob.size;
  }

  filesToDownload.forEach((f, idx) => {
    setTimeout(() => {
      triggerBrowserBlobDownload(f.name, f.blob);
    }, idx * 180);
  });

  const fileNames = filesToDownload.map((f) => f.name);
  recordBackupResult({
    scope,
    folderName: config.folderName,
    trigger: 'manual',
    mode: 'download',
    files: fileNames,
    stats: { ...stats, fileSizeBytes: totalBytes },
    now,
    offlineMode: bundle.offlineMode,
  });
  emitBackupChanged(scope);

  return {
    ok: true,
    files: fileNames,
    message: `ব্যাকআপ ফাইল (${fileNames.join(', ')}) ডাউনলোড শুরু হয়েছে`,
  };
}

export async function pickBackupFolderAndSave(
  snapshot?: Partial<LocalBackupSnapshotInput>
): Promise<{ ok: boolean; folderName?: string; iframeBlocked?: boolean; message: string }> {
  const scope = (snapshot?.scope || '').trim() || getActiveOfflineScope();

  if (!isFileSystemAccessSupported()) {
    return {
      ok: false,
      message:
        'এই ব্রাউজার সরাসরি ফোল্ডার নির্বাচন সমর্থন করে না। Chrome বা Edge ব্যবহার করুন অথবা ফাইল ডাউনলোড করুন।',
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
        ? `"${folderName}" ফোল্ডার যুক্ত হয়েছে ও আজকের ব্যাকআপ সংরক্ষিত হয়েছে`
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
          'এমবেডেড প্রিভিউ উইন্ডোতে ব্রাউজার ফোল্ডার অ্যাক্সেস সীমাবদ্ধ রাখে। মূল ব্রাউজার ট্যাব বা ইনস্টল করা অ্যাপ থেকে ফোল্ডার নির্বাচন কাজ করবে, অথবা ডাউনলোড বাটনে ফাইল নামিয়ে নিতে পারবেন।',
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
    let perm: string =
      typeof record.handle.queryPermission === 'function'
        ? await record.handle.queryPermission({ mode: 'readwrite' })
        : 'granted';

    if (perm !== 'granted' && typeof record.handle.requestPermission === 'function') {
      perm = await record.handle.requestPermission({ mode: 'readwrite' });
    }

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

export function setAutoBackupIntervalMinutes(minutes: number, scope?: string): number {
  const cleanScope = (scope || '').trim() || getActiveOfflineScope();
  const clamped = Math.min(1440, Math.max(1, Math.round(Number(minutes) || 15)));
  const prev = getLocalBackupConfig(cleanScope);
  saveLocalBackupConfig(
    {
      ...prev,
      autoBackupIntervalMinutes: clamped,
    },
    cleanScope
  );
  emitBackupChanged(cleanScope);
  return clamped;
}

export function setBackupFormats(formats: BackupFormatSelection, scope?: string): BackupFormatSelection {
  const cleanScope = (scope || '').trim() || getActiveOfflineScope();
  const prev = getLocalBackupConfig(cleanScope);
  const normalized = normalizeFormats(formats);
  saveLocalBackupConfig(
    {
      ...prev,
      backupFormats: normalized,
    },
    cleanScope
  );
  emitBackupChanged(cleanScope);
  return normalized;
}
