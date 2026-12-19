import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  getDbContext,
  buildIdQuery,
  buildStoreQuery,
  normalizeDoc,
  StoreRepo,
  AuditRepo,
} from '../db.ts';
import { cache } from '../cache.ts';
import { emitBackupUpdated, emitBackupFailed, emitStoreUpdated } from '../socket.ts';

export type BackupTriggerType = 'manual' | 'auto';
export type BackupSourceType = 'owner' | 'admin' | 'system';
export type BackupStatusType = 'success' | 'failed';

export interface BackupCounts {
  categories: number;
  products: number;
  sales: number;
  customers: number;
}

export interface BackupSnapshotPayload {
  backupFormat: 'shoppos-backup-v1';
  createdAt: string;
  localDate: string;
  storeId: string;
  storeName: string;
  summary: BackupCounts;
  data: {
    storeInfo: Record<string, any>;
    categories: any[];
    products: any[];
    sales: any[];
    customers: any[];
  };
}

export interface BackupRecordDoc {
  _id: string;
  dateKey?: string;
  storeId: string;
  storeName: string;
  trigger: BackupTriggerType;
  source: BackupSourceType;
  status: BackupStatusType;
  createdById: string;
  createdByName: string;
  fileName: string;
  sizeBytes: number;
  counts: BackupCounts;
  errorMessage?: string | null;
  snapshot?: BackupSnapshotPayload;
  createdAt: string;
}

export interface BackupSettingsDoc {
  _id: string;
  globalAutoBackupEnabled: boolean;
  intervalHours: number;
  retentionDays: number;
  retentionCountPerShop: number;
  disabledStoreIds: string[];
  lastAutoRunAt: string | null;
  updatedAt: string;
}

export interface BackupFolderFileEntry {
  backupId: string;
  storeId: string;
  storeName: string;
  fileName: string;
  sizeBytes: number;
  counts: BackupCounts;
  status: BackupStatusType;
  trigger: BackupTriggerType;
  errorMessage?: string | null;
  createdAt: string;
  onDisk: boolean;
}

export interface BackupFolderEntry {
  dateKey: string;
  shopsCount: number;
  successCount: number;
  failedCount: number;
  totalSizeBytes: number;
  onDisk: boolean;
  updatedAt: string;
  files: BackupFolderFileEntry[];
}

const BACKUP_COLLECTION = 'shop_backups';
const SETTINGS_DOC_ID = 'backup_settings_default';
const BACKUP_ROOT_DIR = path.resolve(process.cwd(), 'data', 'backups');
const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const DEFAULT_BACKUP_SETTINGS: BackupSettingsDoc = {
  _id: SETTINGS_DOC_ID,
  globalAutoBackupEnabled: true,
  intervalHours: 24,
  retentionDays: 7,
  retentionCountPerShop: 7,
  disabledStoreIds: [],
  lastAutoRunAt: null,
  updatedAt: new Date().toISOString(),
};

const MAX_RESTORE_ITEMS = 25000;
const SAFE_STORE_FIELDS = [
  'name',
  'branch',
  'tagline',
  'phone',
  'address',
  'currency',
  'taxRate',
  'receiptFooter',
  'printerSize',
  'storeType',
  'logoUrl',
] as const;

function sanitizeSlug(raw: string): string {
  return (raw || 'shop')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'shop';
}

function sanitizeFileSegment(raw: string): string {
  return String(raw || 'file')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 80);
}

export function isValidDateKey(value: unknown): value is string {
  return typeof value === 'string' && DATE_KEY_REGEX.test(value.trim());
}

function assertInsideDir(baseDir: string, targetPath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Invalid backup path.');
  }
  return resolvedTarget;
}

function ensureBackupRootDir(): void {
  if (!fs.existsSync(BACKUP_ROOT_DIR)) {
    fs.mkdirSync(BACKUP_ROOT_DIR, { recursive: true });
  }
}

function getDateFolderPath(dateKey: string): string {
  if (!isValidDateKey(dateKey)) {
    throw new Error('Invalid backup date folder.');
  }
  return assertInsideDir(BACKUP_ROOT_DIR, path.join(BACKUP_ROOT_DIR, dateKey));
}

function getDhakaDateSlug(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function getCutoffDateKey(retentionDays: number): string {
  const days = Math.max(1, Math.min(30, Math.round(retentionDays || 7)));
  // Keep latest N calendar days including today (e.g. 7 days => today minus 6 days)
  const cutoff = new Date(Date.now() - (days - 1) * 24 * 60 * 60 * 1000);
  return getDhakaDateSlug(cutoff);
}

function getShopBackupFileName(storeName: string, storeId: string): string {
  const nameSlug = sanitizeSlug(storeName);
  const idSlug = sanitizeSlug(storeId).slice(-12) || 'store';
  return `shop-${nameSlug}-${idSlug}.json`;
}

function deriveDateKey(doc: Pick<BackupRecordDoc, 'dateKey' | 'createdAt'>): string {
  if (doc.dateKey && isValidDateKey(doc.dateKey)) return doc.dateKey;
  const parsed = doc.createdAt ? new Date(doc.createdAt) : new Date();
  return getDhakaDateSlug(isNaN(parsed.getTime()) ? new Date() : parsed);
}

function generateBackupId(): string {
  return `bkp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function getLocalBackupsArray(): BackupRecordDoc[] {
  const ctx = getDbContext();
  const db = ctx.localDb as any;
  if (!Array.isArray(db.shop_backups)) {
    db.shop_backups = [];
  }
  return db.shop_backups as BackupRecordDoc[];
}

function stripSnapshot(doc: BackupRecordDoc): Omit<BackupRecordDoc, 'snapshot'> {
  const { snapshot: _omitted, ...meta } = doc;
  return {
    ...meta,
    dateKey: deriveDateKey(doc),
  };
}

function sanitizeIdField(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value && typeof (value as any).toString === 'function') return String((value as any).toString()).trim();
  return '';
}

function writeShopSnapshotToDisk(dateKey: string, fileName: string, serialized: string): void {
  try {
    ensureBackupRootDir();
    const folderPath = getDateFolderPath(dateKey);
    if (!fs.existsSync(folderPath)) {
      fs.mkdirSync(folderPath, { recursive: true });
    }
    const safeFile = sanitizeFileSegment(fileName);
    const fullPath = assertInsideDir(folderPath, path.join(folderPath, safeFile));
    fs.writeFileSync(fullPath, serialized, 'utf8');
  } catch (err) {
    console.warn('[BackupService] Disk write warning:', err);
  }
}

async function writeManifestForDate(dateKey: string): Promise<void> {
  try {
    if (!isValidDateKey(dateKey)) return;
    ensureBackupRootDir();
    const folderPath = getDateFolderPath(dateKey);
    if (!fs.existsSync(folderPath)) {
      fs.mkdirSync(folderPath, { recursive: true });
    }
    const records = await listBackups({ dateKey, limit: 500 });
    const latestByStore = new Map<string, Omit<BackupRecordDoc, 'snapshot'>>();
    for (const r of records) {
      if (!latestByStore.has(r.storeId)) {
        latestByStore.set(r.storeId, r);
      }
    }
    const manifest = {
      dateKey,
      updatedAt: new Date().toISOString(),
      shopsCount: latestByStore.size,
      files: Array.from(latestByStore.values()).map((r) => ({
        backupId: r._id,
        storeId: r.storeId,
        storeName: r.storeName,
        fileName: r.fileName,
        sizeBytes: r.sizeBytes,
        counts: r.counts,
        status: r.status,
        trigger: r.trigger,
        errorMessage: r.errorMessage || null,
        createdAt: r.createdAt,
      })),
    };
    const manifestPath = assertInsideDir(folderPath, path.join(folderPath, 'manifest.json'));
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  } catch (err) {
    console.warn('[BackupService] Manifest write warning:', err);
  }
}

function normalizeRestoredDoc(raw: any, targetStoreId: string, fallbackPrefix: string, index: number): Record<string, any> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const copy: Record<string, any> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k.startsWith('$')) continue;
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    copy[k] = v;
  }
  const existingId = sanitizeIdField(copy._id || copy.id);
  const finalId = existingId || `${fallbackPrefix}_${Date.now()}_${index}_${crypto.randomBytes(3).toString('hex')}`;
  copy._id = finalId;
  if ('id' in copy) {
    copy.id = finalId;
  }
  copy.storeId = targetStoreId;
  return copy;
}

export async function getBackupSettings(): Promise<BackupSettingsDoc> {
  const { nativeDb, isUsingRemoteMongo, localDb } = getDbContext();
  if (isUsingRemoteMongo && nativeDb) {
    const doc = await nativeDb.collection<any>('settings').findOne({ _id: SETTINGS_DOC_ID });
    if (doc) {
      return {
        ...DEFAULT_BACKUP_SETTINGS,
        ...normalizeDoc<Partial<BackupSettingsDoc>>(doc),
        _id: SETTINGS_DOC_ID,
        retentionDays: Math.min(30, Math.max(1, Math.round(Number(doc.retentionDays) || 7))),
        disabledStoreIds: Array.isArray(doc.disabledStoreIds) ? doc.disabledStoreIds.filter((x: any) => typeof x === 'string') : [],
      };
    }
    return { ...DEFAULT_BACKUP_SETTINGS };
  }

  const saved = (localDb as any).backup_settings;
  if (saved && typeof saved === 'object') {
    return {
      ...DEFAULT_BACKUP_SETTINGS,
      ...saved,
      _id: SETTINGS_DOC_ID,
      retentionDays: Math.min(30, Math.max(1, Math.round(Number(saved.retentionDays) || 7))),
      disabledStoreIds: Array.isArray(saved.disabledStoreIds) ? saved.disabledStoreIds.filter((x: any) => typeof x === 'string') : [],
    };
  }
  return { ...DEFAULT_BACKUP_SETTINGS };
}

export async function updateBackupSettings(updates: {
  globalAutoBackupEnabled?: boolean;
  intervalHours?: number;
  retentionDays?: number;
  retentionCountPerShop?: number;
  storeId?: string;
  storeAutoBackupEnabled?: boolean;
  lastAutoRunAt?: string | null;
}): Promise<BackupSettingsDoc> {
  const current = await getBackupSettings();
  const next: BackupSettingsDoc = {
    ...current,
    updatedAt: new Date().toISOString(),
  };

  if (typeof updates.globalAutoBackupEnabled === 'boolean') {
    next.globalAutoBackupEnabled = updates.globalAutoBackupEnabled;
  }
  if (updates.intervalHours !== undefined) {
    const parsed = Number(updates.intervalHours);
    if (Number.isFinite(parsed)) {
      next.intervalHours = Math.min(168, Math.max(1, Math.round(parsed)));
    }
  }
  if (updates.retentionDays !== undefined) {
    const parsed = Number(updates.retentionDays);
    if (Number.isFinite(parsed)) {
      next.retentionDays = Math.min(30, Math.max(1, Math.round(parsed)));
    }
  }
  if (updates.retentionCountPerShop !== undefined) {
    const parsed = Number(updates.retentionCountPerShop);
    if (Number.isFinite(parsed)) {
      next.retentionCountPerShop = Math.min(50, Math.max(3, Math.round(parsed)));
    }
  }
  if (updates.lastAutoRunAt !== undefined) {
    next.lastAutoRunAt = updates.lastAutoRunAt;
  }
  if (typeof updates.storeId === 'string' && updates.storeId.trim() && typeof updates.storeAutoBackupEnabled === 'boolean') {
    const sid = updates.storeId.trim();
    const set = new Set(next.disabledStoreIds || []);
    if (updates.storeAutoBackupEnabled) {
      set.delete(sid);
    } else {
      set.add(sid);
    }
    next.disabledStoreIds = Array.from(set);
  }

  const { nativeDb, isUsingRemoteMongo, localDb, saveLocalDb } = getDbContext();
  if (isUsingRemoteMongo && nativeDb) {
    await nativeDb.collection<any>('settings').updateOne(
      { _id: SETTINGS_DOC_ID },
      { $set: next },
      { upsert: true }
    );
  } else {
    (localDb as any).backup_settings = next;
    saveLocalDb();
  }
  return next;
}

async function fetchStoreCollectionsRaw(storeId: string) {
  const { nativeDb, isUsingRemoteMongo, localDb } = getDbContext();
  const store = await StoreRepo.getStore(storeId);
  if (!store) {
    throw new Error('Store not found.');
  }

  if (isUsingRemoteMongo && nativeDb) {
    const sq = buildStoreQuery(storeId);
    const [categories, products, sales, customers] = await Promise.all([
      nativeDb.collection<any>('categories').find(sq).toArray(),
      nativeDb.collection<any>('products').find(sq).toArray(),
      nativeDb.collection<any>('sales').find(sq).toArray(),
      nativeDb.collection<any>('customers').find(sq).toArray(),
    ]);
    return {
      store,
      categories: categories.map((d) => normalizeDoc<any>(d)),
      products: products.map((d) => normalizeDoc<any>(d)),
      sales: sales.map((d) => normalizeDoc<any>(d)),
      customers: customers.map((d) => normalizeDoc<any>(d)),
    };
  }

  const sid = String(storeId);
  const categories = (localDb.categories || []).filter((c: any) => String(c.storeId) === sid);
  const products = (localDb.products || []).filter((p: any) => String(p.storeId) === sid);
  const sales = (localDb.sales || []).filter((s: any) => String(s.storeId) === sid);
  const customers = (localDb.customers || []).filter((c: any) => String(c.storeId) === sid);
  return { store, categories, products, sales, customers };
}

async function upsertDailySuccessBackup(record: Omit<BackupRecordDoc, 'snapshot'>): Promise<Omit<BackupRecordDoc, 'snapshot'>> {
  const dateKey = deriveDateKey(record);
  const { nativeDb, isUsingRemoteMongo, saveLocalDb } = getDbContext();
  const metaRecord: Omit<BackupRecordDoc, 'snapshot'> = { ...record, dateKey };

  if (isUsingRemoteMongo && nativeDb) {
    const existing = await nativeDb.collection<any>(BACKUP_COLLECTION).findOne(
      { storeId: record.storeId, dateKey, status: 'success', fileName: record.fileName },
      { projection: { _id: 1 } }
    );
    if (existing?._id) {
      metaRecord._id = existing._id;
      await nativeDb.collection<any>(BACKUP_COLLECTION).replaceOne(
        { _id: existing._id },
        metaRecord
      );
    } else {
      await nativeDb.collection<any>(BACKUP_COLLECTION).insertOne(metaRecord);
    }
    return metaRecord;
  }

  const arr = getLocalBackupsArray();
  const idx = arr.findIndex(
    (b) =>
      b.storeId === record.storeId &&
      deriveDateKey(b) === dateKey &&
      b.status === 'success' &&
      b.fileName === record.fileName
  );
  if (idx >= 0) {
    metaRecord._id = arr[idx]._id;
    arr[idx] = metaRecord;
  } else {
    arr.unshift(metaRecord);
  }
  saveLocalDb();
  return metaRecord;
}

async function insertBackupRecord(record: Omit<BackupRecordDoc, 'snapshot'>): Promise<void> {
  const { nativeDb, isUsingRemoteMongo, saveLocalDb } = getDbContext();
  if (isUsingRemoteMongo && nativeDb) {
    await nativeDb.collection<any>(BACKUP_COLLECTION).insertOne(record);
  } else {
    const arr = getLocalBackupsArray();
    arr.unshift(record);
    saveLocalDb();
  }
}

export async function pruneBackupsOlderThanDays(retentionDays = 7): Promise<{
  cutoffDateKey: string;
  deletedFolders: string[];
  deletedRecords: number;
}> {
  const days = Math.max(1, Math.min(30, Math.round(retentionDays || 7)));
  const cutoffDateKey = getCutoffDateKey(days);
  const deletedFolders: string[] = [];
  let deletedRecords = 0;

  // 1. Delete old date folders on disk
  try {
    ensureBackupRootDir();
    const entries = fs.readdirSync(BACKUP_ROOT_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const name = entry.name;
      if (!isValidDateKey(name)) continue;
      if (name < cutoffDateKey) {
        const folderPath = assertInsideDir(BACKUP_ROOT_DIR, path.join(BACKUP_ROOT_DIR, name));
        fs.rmSync(folderPath, { recursive: true, force: true });
        deletedFolders.push(name);
      }
    }
  } catch (err) {
    console.warn('[BackupService] Disk prune warning:', err);
  }

  // 2. Delete old records from DB (strictly keeping latest N days)
  const cutoffIso = `${cutoffDateKey}T00:00:00.000Z`;
  const { nativeDb, isUsingRemoteMongo, saveLocalDb } = getDbContext();
  if (isUsingRemoteMongo && nativeDb) {
    const result = await nativeDb.collection<any>(BACKUP_COLLECTION).deleteMany({
      $or: [
        { dateKey: { $lt: cutoffDateKey } },
        { dateKey: { $exists: false }, createdAt: { $lt: cutoffIso } },
      ],
    });
    deletedRecords = result.deletedCount || 0;
  } else {
    const arr = getLocalBackupsArray();
    const kept = arr.filter((b) => deriveDateKey(b) >= cutoffDateKey);
    deletedRecords = arr.length - kept.length;
    if (deletedRecords > 0) {
      (getDbContext().localDb as any).shop_backups = kept;
      saveLocalDb();
    }
  }

  return { cutoffDateKey, deletedFolders, deletedRecords };
}

export async function createShopBackup(
  storeId: string,
  options: {
    trigger: BackupTriggerType;
    source: BackupSourceType;
    createdById?: string;
    createdByName?: string;
    preserveExistingDaily?: boolean;
  }
): Promise<{ ok: boolean; backup?: Omit<BackupRecordDoc, 'snapshot'>; error?: string }> {
  const now = new Date();
  const createdAt = now.toISOString();
  const dateKey = getDhakaDateSlug(now);
  const cleanStoreId = String(storeId || '').trim();
  let storeName = 'Shop';

  try {
    if (!cleanStoreId) {
      throw new Error('Store ID is required.');
    }

    const { store, categories, products, sales, customers } = await fetchStoreCollectionsRaw(cleanStoreId);
    storeName = store.name || 'Shop';

    const storeInfo: Record<string, any> = {};
    for (const field of SAFE_STORE_FIELDS) {
      if ((store as any)[field] !== undefined) {
        storeInfo[field] = (store as any)[field];
      }
    }

    const counts: BackupCounts = {
      categories: categories.length,
      products: products.length,
      sales: sales.length,
      customers: customers.length,
    };

    const snapshot: BackupSnapshotPayload = {
      backupFormat: 'shoppos-backup-v1',
      createdAt,
      localDate: dateKey,
      storeId: cleanStoreId,
      storeName,
      summary: counts,
      data: {
        storeInfo,
        categories,
        products,
        sales,
        customers,
      },
    };

    const serialized = JSON.stringify(snapshot, null, 2);
    const sizeBytes = Buffer.byteLength(serialized, 'utf8');
    const baseFileName = getShopBackupFileName(storeName, cleanStoreId);
    const fileName = options.preserveExistingDaily
      ? `pre-restore-${sanitizeSlug(storeName)}-${Date.now()}.json`
      : baseFileName;

    // Write full backup snapshot strictly to the 7-day disk folder (no DB mirror copy)
    writeShopSnapshotToDisk(dateKey, fileName, serialized);

    let meta: Omit<BackupRecordDoc, 'snapshot'> = {
      _id: generateBackupId(),
      dateKey,
      storeId: cleanStoreId,
      storeName,
      trigger: options.trigger,
      source: options.source,
      status: 'success',
      createdById: options.createdById || 'system',
      createdByName: options.createdByName || (options.source === 'system' ? 'Auto Backup' : 'User'),
      fileName,
      sizeBytes,
      counts,
      errorMessage: null,
      createdAt,
    };

    if (options.preserveExistingDaily) {
      await insertBackupRecord(meta);
    } else {
      meta = await upsertDailySuccessBackup(meta);
    }
    await writeManifestForDate(dateKey);

    const settings = await getBackupSettings();
    await pruneBackupsOlderThanDays(settings.retentionDays || 7).catch(() => {});

    await AuditRepo.log({
      storeId: cleanStoreId,
      userId: options.createdById || 'system',
      userName: options.createdByName || 'System',
      action: 'BACKUP_CREATED',
      details: `${options.trigger} backup saved in ${dateKey}/${fileName} (${sizeBytes} bytes)`,
    }).catch(() => {});

    emitBackupUpdated(cleanStoreId, { backup: meta, dateKey });

    return { ok: true, backup: meta };
  } catch (err: any) {
    const errorMessage = String(err?.message || 'Backup failed unexpectedly.');
    const failedRecord: BackupRecordDoc = {
      _id: generateBackupId(),
      dateKey,
      storeId: cleanStoreId || 'unknown',
      storeName,
      trigger: options.trigger,
      source: options.source,
      status: 'failed',
      createdById: options.createdById || 'system',
      createdByName: options.createdByName || (options.source === 'system' ? 'Auto Backup' : 'User'),
      fileName: `failed-${sanitizeSlug(storeName)}-${dateKey}.json`,
      sizeBytes: 0,
      counts: { categories: 0, products: 0, sales: 0, customers: 0 },
      errorMessage,
      createdAt,
    };

    await insertBackupRecord(failedRecord).catch(() => {});
    await writeManifestForDate(dateKey).catch(() => {});
    const meta = stripSnapshot(failedRecord);

    emitBackupFailed(cleanStoreId || 'unknown', {
      backup: meta,
      storeName,
      dateKey,
      errorMessage,
    });

    return { ok: false, backup: meta, error: errorMessage };
  }
}

export async function createBackupsForAllShops(options: {
  trigger: BackupTriggerType;
  source: BackupSourceType;
  createdById?: string;
  createdByName?: string;
  respectAutoToggle?: boolean;
}): Promise<{
  dateKey: string;
  total: number;
  succeeded: number;
  failed: number;
  skipped: number;
  prunedFolders: string[];
  results: Array<{ storeId: string; storeName: string; ok: boolean; error?: string }>;
}> {
  const settings = await getBackupSettings();
  const disabledSet = new Set(settings.disabledStoreIds || []);
  const stores = await StoreRepo.getAllStores();
  const dateKey = getDhakaDateSlug(new Date());

  let succeeded = 0;
  let failed = 0;
  let skipped = 0;
  const results: Array<{ storeId: string; storeName: string; ok: boolean; error?: string }> = [];

  for (const store of stores) {
    const sid = store._id;
    if (options.respectAutoToggle && disabledSet.has(sid)) {
      skipped += 1;
      continue;
    }
    const res = await createShopBackup(sid, {
      trigger: options.trigger,
      source: options.source,
      createdById: options.createdById,
      createdByName: options.createdByName,
    });
    if (res.ok) {
      succeeded += 1;
    } else {
      failed += 1;
    }
    results.push({
      storeId: sid,
      storeName: store.name,
      ok: res.ok,
      error: res.error,
    });
  }

  const pruneRes = await pruneBackupsOlderThanDays(settings.retentionDays || 7).catch(() => ({
    cutoffDateKey: dateKey,
    deletedFolders: [] as string[],
    deletedRecords: 0,
  }));

  return {
    dateKey,
    total: stores.length,
    succeeded,
    failed,
    skipped,
    prunedFolders: pruneRes.deletedFolders,
    results,
  };
}

let autoSweepRunning = false;

export async function runAutoBackupSweep(force = false): Promise<{ ran: boolean; summary?: any }> {
  if (autoSweepRunning) return { ran: false };
  const settings = await getBackupSettings();
  if (!settings.globalAutoBackupEnabled && !force) {
    // Still keep 7-day retention clean even if auto backup is paused
    await pruneBackupsOlderThanDays(settings.retentionDays || 7).catch(() => {});
    return { ran: false };
  }

  if (!force && settings.lastAutoRunAt) {
    const elapsedMs = Date.now() - new Date(settings.lastAutoRunAt).getTime();
    const minIntervalMs = Math.max(1, settings.intervalHours || 24) * 60 * 60 * 1000;
    if (Number.isFinite(elapsedMs) && elapsedMs < minIntervalMs) {
      return { ran: false };
    }
  }

  autoSweepRunning = true;
  try {
    const summary = await createBackupsForAllShops({
      trigger: 'auto',
      source: 'system',
      createdById: 'system_auto_backup',
      createdByName: 'Auto Backup',
      respectAutoToggle: true,
    });
    await updateBackupSettings({ lastAutoRunAt: new Date().toISOString() });
    return { ran: true, summary };
  } finally {
    autoSweepRunning = false;
  }
}

export async function listBackups(filters: {
  storeId?: string;
  dateKey?: string;
  status?: 'all' | 'success' | 'failed';
  trigger?: 'all' | 'manual' | 'auto';
  limit?: number;
} = {}): Promise<Array<Omit<BackupRecordDoc, 'snapshot'>>> {
  const limit = Math.min(500, Math.max(1, Math.round(Number(filters.limit) || 50)));
  const { nativeDb, isUsingRemoteMongo } = getDbContext();

  if (isUsingRemoteMongo && nativeDb) {
    const query: Record<string, any> = {};
    if (filters.storeId && filters.storeId !== 'all') {
      query.storeId = String(filters.storeId).trim();
    }
    if (filters.dateKey && isValidDateKey(filters.dateKey)) {
      query.$or = [
        { dateKey: filters.dateKey },
        { dateKey: { $exists: false }, createdAt: { $regex: `^${filters.dateKey}` } },
      ];
    }
    if (filters.status === 'success' || filters.status === 'failed') {
      query.status = filters.status;
    }
    if (filters.trigger === 'manual' || filters.trigger === 'auto') {
      query.trigger = filters.trigger;
    }

    const docs = await nativeDb
      .collection<any>(BACKUP_COLLECTION)
      .find(query, { projection: { snapshot: 0 } })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();
    return docs.map((d) => stripSnapshot(normalizeDoc<BackupRecordDoc>(d)));
  }

  let items = [...getLocalBackupsArray()];
  if (filters.storeId && filters.storeId !== 'all') {
    const sid = String(filters.storeId).trim();
    items = items.filter((b) => b.storeId === sid);
  }
  if (filters.dateKey && isValidDateKey(filters.dateKey)) {
    items = items.filter((b) => deriveDateKey(b) === filters.dateKey);
  }
  if (filters.status === 'success' || filters.status === 'failed') {
    items = items.filter((b) => b.status === filters.status);
  }
  if (filters.trigger === 'manual' || filters.trigger === 'auto') {
    items = items.filter((b) => b.trigger === filters.trigger);
  }
  items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return items.slice(0, limit).map(stripSnapshot);
}

export async function listBackupFolders(): Promise<BackupFolderEntry[]> {
  const settings = await getBackupSettings();
  const cutoffDateKey = getCutoffDateKey(settings.retentionDays || 7);
  const allMeta = await listBackups({ limit: 500 });

  const folderMap = new Map<string, BackupFolderFileEntry[]>();

  // Group DB records by dateKey (latest record per shop inside each date folder)
  const seenKey = new Set<string>();
  for (const rec of allMeta) {
    const dk = deriveDateKey(rec);
    if (dk < cutoffDateKey) continue;
    const shopKey = `${dk}::${rec.storeId}`;
    if (seenKey.has(shopKey) && rec.status === 'success') continue;
    if (rec.status === 'success') seenKey.add(shopKey);

    let onDisk = false;
    try {
      const fp = assertInsideDir(
        getDateFolderPath(dk),
        path.join(getDateFolderPath(dk), sanitizeFileSegment(rec.fileName))
      );
      onDisk = fs.existsSync(fp);
    } catch {
      onDisk = false;
    }

    if (!folderMap.has(dk)) folderMap.set(dk, []);
    folderMap.get(dk)!.push({
      backupId: rec._id,
      storeId: rec.storeId,
      storeName: rec.storeName,
      fileName: rec.fileName,
      sizeBytes: rec.sizeBytes,
      counts: rec.counts || { categories: 0, products: 0, sales: 0, customers: 0 },
      status: rec.status,
      trigger: rec.trigger,
      errorMessage: rec.errorMessage || null,
      createdAt: rec.createdAt,
      onDisk,
    });
  }

  // Also include disk-only folders within 7 days (if any)
  try {
    ensureBackupRootDir();
    const entries = fs.readdirSync(BACKUP_ROOT_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || !isValidDateKey(entry.name)) continue;
      if (entry.name < cutoffDateKey) continue;
      if (!folderMap.has(entry.name)) {
        folderMap.set(entry.name, []);
      }
    }
  } catch {}

  const folders: BackupFolderEntry[] = [];
  for (const [dateKey, rawFiles] of folderMap.entries()) {
    // Deduplicate to latest status per store (keep success if newer or latest failed)
    const files = [...rawFiles].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    let onDisk = false;
    try {
      onDisk = fs.existsSync(getDateFolderPath(dateKey));
    } catch {
      onDisk = false;
    }
    const successFiles = files.filter((f) => f.status === 'success');
    const failedFiles = files.filter((f) => f.status === 'failed');
    const uniqueShops = new Set(files.map((f) => f.storeId)).size;
    const totalSizeBytes = successFiles.reduce((sum, f) => sum + (Number(f.sizeBytes) || 0), 0);
    const updatedAt = files[0]?.createdAt || `${dateKey}T00:00:00.000Z`;

    folders.push({
      dateKey,
      shopsCount: uniqueShops,
      successCount: successFiles.length,
      failedCount: failedFiles.length,
      totalSizeBytes,
      onDisk,
      updatedAt,
      files,
    });
  }

  folders.sort((a, b) => (a.dateKey < b.dateKey ? 1 : -1));
  return folders.slice(0, Math.max(1, settings.retentionDays || 7));
}

export async function getBackupWithSnapshot(
  backupId: string,
  scopedStoreId?: string
): Promise<BackupRecordDoc | null> {
  const cleanId = String(backupId || '').trim();
  if (!cleanId) return null;

  const { nativeDb, isUsingRemoteMongo } = getDbContext();
  let doc: BackupRecordDoc | null = null;

  if (isUsingRemoteMongo && nativeDb) {
    const raw = await nativeDb.collection<any>(BACKUP_COLLECTION).findOne({ _id: cleanId });
    doc = raw ? normalizeDoc<BackupRecordDoc>(raw) : null;
  } else {
    doc = getLocalBackupsArray().find((b) => b._id === cleanId) || null;
  }

  if (!doc) return null;
  if (scopedStoreId && String(doc.storeId) !== String(scopedStoreId)) {
    return null;
  }

  // Read snapshot strictly from the disk folder file (no DB mirror copy)
  if (doc.status === 'success') {
    try {
      const dk = deriveDateKey(doc);
      const fp = assertInsideDir(
        getDateFolderPath(dk),
        path.join(getDateFolderPath(dk), sanitizeFileSegment(doc.fileName))
      );
      if (fs.existsSync(fp)) {
        doc.snapshot = JSON.parse(fs.readFileSync(fp, 'utf8'));
      } else {
        doc.snapshot = undefined;
      }
    } catch {
      doc.snapshot = undefined;
    }
  }

  return doc;
}

export async function getFolderShopSnapshot(
  dateKey: string,
  storeId: string
): Promise<BackupRecordDoc | null> {
  if (!isValidDateKey(dateKey) || !storeId) return null;
  const records = await listBackups({ dateKey, storeId, status: 'success', limit: 5 });
  if (records.length > 0) {
    return getBackupWithSnapshot(records[0]._id);
  }
  return null;
}

export async function buildFolderDownloadBundle(dateKey: string): Promise<{
  fileName: string;
  bundle: Record<string, any>;
} | null> {
  if (!isValidDateKey(dateKey)) return null;
  const records = await listBackups({ dateKey, status: 'success', limit: 500 });
  if (records.length === 0) return null;

  const seenStores = new Set<string>();
  const shops: BackupSnapshotPayload[] = [];
  for (const r of records) {
    if (seenStores.has(r.storeId)) continue;
    const full = await getBackupWithSnapshot(r._id);
    if (full?.snapshot) {
      seenStores.add(r.storeId);
      shops.push(full.snapshot);
    }
  }
  if (shops.length === 0) return null;

  return {
    fileName: `shoppos-system-${dateKey}.json`,
    bundle: {
      bundleFormat: 'shoppos-system-backup-v1',
      dateKey,
      exportedAt: new Date().toISOString(),
      shopsCount: shops.length,
      shops,
    },
  };
}

export async function deleteBackup(
  backupId: string,
  scopedStoreId?: string
): Promise<boolean> {
  const cleanId = String(backupId || '').trim();
  if (!cleanId) return false;

  const existing = await getBackupWithSnapshot(cleanId, scopedStoreId);
  if (!existing) return false;

  const dk = deriveDateKey(existing);
  const { nativeDb, isUsingRemoteMongo, saveLocalDb } = getDbContext();
  let deleted = false;

  if (isUsingRemoteMongo && nativeDb) {
    const result = await nativeDb.collection<any>(BACKUP_COLLECTION).deleteOne({
      _id: cleanId,
      ...(scopedStoreId ? { storeId: scopedStoreId } : {}),
    });
    deleted = (result.deletedCount || 0) > 0;
  } else {
    const arr = getLocalBackupsArray();
    const next = arr.filter((b) => !(b._id === cleanId && (!scopedStoreId || b.storeId === scopedStoreId)));
    if (next.length < arr.length) {
      (getDbContext().localDb as any).shop_backups = next;
      saveLocalDb();
      deleted = true;
    }
  }

  if (deleted) {
    try {
      const fp = assertInsideDir(
        getDateFolderPath(dk),
        path.join(getDateFolderPath(dk), sanitizeFileSegment(existing.fileName))
      );
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
      await writeManifestForDate(dk);
    } catch {}
    emitBackupUpdated(existing.storeId, { deletedId: cleanId, dateKey: dk });
  }
  return deleted;
}

export async function deleteBackupFolder(dateKey: string): Promise<{ deletedRecords: number; deletedDisk: boolean }> {
  if (!isValidDateKey(dateKey)) {
    throw new Error('Invalid date folder.');
  }
  let deletedDisk = false;
  try {
    const folderPath = getDateFolderPath(dateKey);
    if (fs.existsSync(folderPath)) {
      fs.rmSync(folderPath, { recursive: true, force: true });
      deletedDisk = true;
    }
  } catch {}

  let deletedRecords = 0;
  const { nativeDb, isUsingRemoteMongo, saveLocalDb } = getDbContext();
  if (isUsingRemoteMongo && nativeDb) {
    const res = await nativeDb.collection<any>(BACKUP_COLLECTION).deleteMany({
      $or: [
        { dateKey },
        { dateKey: { $exists: false }, createdAt: { $regex: `^${dateKey}` } },
      ],
    });
    deletedRecords = res.deletedCount || 0;
  } else {
    const arr = getLocalBackupsArray();
    const kept = arr.filter((b) => deriveDateKey(b) !== dateKey);
    deletedRecords = arr.length - kept.length;
    if (deletedRecords > 0) {
      (getDbContext().localDb as any).shop_backups = kept;
      saveLocalDb();
    }
  }

  emitBackupUpdated('all', { deletedDateKey: dateKey });
  return { deletedRecords, deletedDisk };
}

function validateSnapshotStructure(rawPayload: any): {
  storeInfo: Record<string, any>;
  categories: any[];
  products: any[];
  sales: any[];
  customers: any[];
} {
  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    throw new Error('Invalid backup file format.');
  }

  const dataNode = rawPayload.data && typeof rawPayload.data === 'object' ? rawPayload.data : rawPayload;

  const categories = Array.isArray(dataNode.categories) ? dataNode.categories : [];
  const products = Array.isArray(dataNode.products) ? dataNode.products : [];
  const sales = Array.isArray(dataNode.sales) ? dataNode.sales : [];
  const customers = Array.isArray(dataNode.customers) ? dataNode.customers : [];
  const storeInfo =
    dataNode.storeInfo && typeof dataNode.storeInfo === 'object' && !Array.isArray(dataNode.storeInfo)
      ? dataNode.storeInfo
      : {};

  if (
    products.length > MAX_RESTORE_ITEMS ||
    sales.length > MAX_RESTORE_ITEMS ||
    customers.length > MAX_RESTORE_ITEMS ||
    categories.length > 5000
  ) {
    throw new Error('Backup file exceeds maximum allowed record limits.');
  }

  if (
    !Array.isArray(dataNode.products) &&
    !Array.isArray(dataNode.sales) &&
    !Array.isArray(dataNode.customers) &&
    !Array.isArray(dataNode.categories)
  ) {
    throw new Error('Backup file does not contain recognizable shop data.');
  }

  return { storeInfo, categories, products, sales, customers };
}

export async function restoreShopFromSnapshot(
  targetStoreId: string,
  rawSnapshotPayload: any,
  actor: { userId: string; userName: string; role: string }
): Promise<{
  ok: boolean;
  storeId: string;
  storeName: string;
  counts: BackupCounts;
  safetyBackupId?: string;
}> {
  const cleanStoreId = String(targetStoreId || '').trim();
  if (!cleanStoreId) {
    throw new Error('Target store is required.');
  }

  const store = await StoreRepo.getStore(cleanStoreId);
  if (!store) {
    throw new Error('Store not found.');
  }

  const parsed = validateSnapshotStructure(rawSnapshotPayload);

  // Create a preserved pre-restore safety snapshot before overwriting current records
  const safety = await createShopBackup(cleanStoreId, {
    trigger: 'auto',
    source: actor.role === 'Admin' || actor.role === 'SuperAdmin' ? 'admin' : 'owner',
    createdById: actor.userId,
    createdByName: `${actor.userName} (Pre-Restore)`,
    preserveExistingDaily: true,
  }).catch(() => ({ ok: false, backup: undefined }));

  const normCategories = parsed.categories
    .map((c, i) => {
      if (typeof c === 'string' && c.trim()) {
        return {
          _id: `cat_${Date.now()}_${i}_${crypto.randomBytes(2).toString('hex')}`,
          storeId: cleanStoreId,
          name: c.trim(),
        };
      }
      return normalizeRestoredDoc(c, cleanStoreId, 'cat', i);
    })
    .filter(Boolean) as Record<string, any>[];

  const normProducts = parsed.products
    .map((p, i) => normalizeRestoredDoc(p, cleanStoreId, 'prod', i))
    .filter(Boolean) as Record<string, any>[];

  const normSales = parsed.sales
    .map((s, i) => normalizeRestoredDoc(s, cleanStoreId, 'sale', i))
    .filter(Boolean) as Record<string, any>[];

  const normCustomers = parsed.customers
    .map((c, i) => normalizeRestoredDoc(c, cleanStoreId, 'cust', i))
    .filter(Boolean) as Record<string, any>[];

  const safeStoreUpdates: Record<string, any> = {};
  for (const field of SAFE_STORE_FIELDS) {
    const val = parsed.storeInfo[field];
    if (val !== undefined && val !== null) {
      safeStoreUpdates[field] = val;
    }
  }

  const { nativeDb, isUsingRemoteMongo, localDb, saveLocalDb } = getDbContext();

  if (isUsingRemoteMongo && nativeDb) {
    const sq = buildStoreQuery(cleanStoreId);

    await Promise.all([
      nativeDb.collection<any>('categories').deleteMany(sq),
      nativeDb.collection<any>('products').deleteMany(sq),
      nativeDb.collection<any>('sales').deleteMany(sq),
      nativeDb.collection<any>('customers').deleteMany(sq),
    ]);

    if (normCategories.length > 0) await nativeDb.collection<any>('categories').insertMany(normCategories);
    if (normProducts.length > 0) await nativeDb.collection<any>('products').insertMany(normProducts);
    if (normSales.length > 0) await nativeDb.collection<any>('sales').insertMany(normSales);
    if (normCustomers.length > 0) await nativeDb.collection<any>('customers').insertMany(normCustomers);

    if (Object.keys(safeStoreUpdates).length > 0) {
      await nativeDb.collection<any>('stores').updateOne(buildIdQuery(cleanStoreId), {
        $set: { ...safeStoreUpdates, updatedAt: new Date().toISOString() },
      });
    }
  } else {
    const sid = String(cleanStoreId);
    localDb.categories = [
      ...(localDb.categories || []).filter((c: any) => String(c.storeId) !== sid),
      ...(normCategories as any[]),
    ];
    localDb.products = [
      ...(localDb.products || []).filter((p: any) => String(p.storeId) !== sid),
      ...(normProducts as any[]),
    ];
    localDb.sales = [
      ...(localDb.sales || []).filter((s: any) => String(s.storeId) !== sid),
      ...(normSales as any[]),
    ];
    localDb.customers = [
      ...(localDb.customers || []).filter((c: any) => String(c.storeId) !== sid),
      ...(normCustomers as any[]),
    ];
    if (Object.keys(safeStoreUpdates).length > 0) {
      const idx = (localDb.stores || []).findIndex((st: any) => String(st._id) === sid);
      if (idx >= 0) {
        localDb.stores[idx] = {
          ...localDb.stores[idx],
          ...safeStoreUpdates,
          updatedAt: new Date().toISOString(),
        };
      }
    }
    saveLocalDb();
  }

  cache.invalidateStores(cleanStoreId);
  cache.invalidateCategories(cleanStoreId);
  cache.invalidateProducts(cleanStoreId);
  cache.invalidateSales(cleanStoreId);
  cache.invalidateCustomers(cleanStoreId);

  const counts: BackupCounts = {
    categories: normCategories.length,
    products: normProducts.length,
    sales: normSales.length,
    customers: normCustomers.length,
  };

  await AuditRepo.log({
    storeId: cleanStoreId,
    userId: actor.userId,
    userName: actor.userName,
    action: 'BACKUP_RESTORED',
    details: `Restored ${counts.products} products, ${counts.sales} sales, ${counts.customers} customers`,
  }).catch(() => {});

  const freshStore = await StoreRepo.getStore(cleanStoreId).catch(() => store);
  emitStoreUpdated(cleanStoreId, freshStore || store);
  emitBackupUpdated(cleanStoreId, { restored: true, counts });

  return {
    ok: true,
    storeId: cleanStoreId,
    storeName: store.name,
    counts,
    safetyBackupId: safety.backup?._id,
  };
}

export async function restoreFullSystemFromDateFolder(
  dateKey: string,
  actor: { userId: string; userName: string; role: string }
): Promise<{
  ok: boolean;
  dateKey: string;
  total: number;
  restored: number;
  failed: number;
  results: Array<{ storeId: string; storeName: string; ok: boolean; error?: string; counts?: BackupCounts }>;
}> {
  if (!isValidDateKey(dateKey)) {
    throw new Error('Invalid date folder.');
  }
  const records = await listBackups({ dateKey, status: 'success', limit: 500 });
  const latestByStore = new Map<string, Omit<BackupRecordDoc, 'snapshot'>>();
  for (const r of records) {
    if (!latestByStore.has(r.storeId)) {
      latestByStore.set(r.storeId, r);
    }
  }
  if (latestByStore.size === 0) {
    throw new Error(`No restorable backups found in folder ${dateKey}.`);
  }

  let restored = 0;
  let failed = 0;
  const results: Array<{ storeId: string; storeName: string; ok: boolean; error?: string; counts?: BackupCounts }> = [];

  for (const meta of latestByStore.values()) {
    try {
      const full = await getBackupWithSnapshot(meta._id);
      if (!full?.snapshot) {
        throw new Error('Snapshot data missing.');
      }
      const res = await restoreShopFromSnapshot(meta.storeId, full.snapshot, actor);
      restored += 1;
      results.push({ storeId: meta.storeId, storeName: meta.storeName, ok: true, counts: res.counts });
    } catch (err: any) {
      failed += 1;
      results.push({
        storeId: meta.storeId,
        storeName: meta.storeName,
        ok: false,
        error: err?.message || 'Restore failed.',
      });
    }
  }

  return {
    ok: restored > 0 && failed === 0,
    dateKey,
    total: latestByStore.size,
    restored,
    failed,
    results,
  };
}

export async function restoreFromUploadedPayload(
  payload: any,
  targetStoreId: string | undefined,
  actor: { userId: string; userName: string; role: string }
): Promise<{
  mode: 'single' | 'system';
  restored: number;
  failed: number;
  results: Array<{ storeId: string; storeName: string; ok: boolean; error?: string }>;
}> {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Invalid backup JSON file.');
  }

  // Case 1: Full-system bundle uploaded by Admin
  if (payload.bundleFormat === 'shoppos-system-backup-v1' && Array.isArray(payload.shops)) {
    let restored = 0;
    let failed = 0;
    const results: Array<{ storeId: string; storeName: string; ok: boolean; error?: string }> = [];
    for (const shopSnap of payload.shops) {
      const sid = String(shopSnap?.storeId || '').trim();
      const sName = String(shopSnap?.storeName || sid || 'Shop');
      try {
        if (!sid) throw new Error('Missing storeId in bundle item.');
        await restoreShopFromSnapshot(sid, shopSnap, actor);
        restored += 1;
        results.push({ storeId: sid, storeName: sName, ok: true });
      } catch (err: any) {
        failed += 1;
        results.push({ storeId: sid, storeName: sName, ok: false, error: err?.message || 'Restore failed.' });
      }
    }
    return { mode: 'system', restored, failed, results };
  }

  // Case 2: Single-shop backup JSON uploaded by Admin
  const resolvedStoreId = (targetStoreId && targetStoreId.trim()) || String(payload.storeId || '').trim();
  if (!resolvedStoreId) {
    throw new Error('Select a target shop to restore this backup.');
  }
  const res = await restoreShopFromSnapshot(resolvedStoreId, payload, actor);
  return {
    mode: 'single',
    restored: 1,
    failed: 0,
    results: [{ storeId: res.storeId, storeName: res.storeName, ok: true }],
  };
}

export async function getAdminBackupsOverview(filters: {
  storeId?: string;
  status?: 'all' | 'success' | 'failed';
  trigger?: 'all' | 'manual' | 'auto';
  limit?: number;
} = {}) {
  const [settings, stores, allMeta, filteredLogs, folders] = await Promise.all([
    getBackupSettings(),
    StoreRepo.getAllStores(),
    listBackups({ limit: 500 }),
    listBackups({
      storeId: filters.storeId,
      status: filters.status,
      trigger: filters.trigger,
      limit: filters.limit || 120,
    }),
    listBackupFolders(),
  ]);

  const disabledSet = new Set(settings.disabledStoreIds || []);
  const byStore = new Map<string, Array<Omit<BackupRecordDoc, 'snapshot'>>>();

  let totalSizeBytes = 0;
  let successCount = 0;
  let failedCount = 0;
  const failedAlerts: Array<Omit<BackupRecordDoc, 'snapshot'>> = [];

  for (const b of allMeta) {
    if (!byStore.has(b.storeId)) byStore.set(b.storeId, []);
    byStore.get(b.storeId)!.push(b);
    if (b.status === 'success') {
      successCount += 1;
      totalSizeBytes += Number(b.sizeBytes || 0);
    } else {
      failedCount += 1;
      if (failedAlerts.length < 15) {
        failedAlerts.push(b);
      }
    }
  }

  let shopsCoveredCount = 0;
  const shops = stores.map((st) => {
    const list = byStore.get(st._id) || [];
    const latest = list[0] || null;
    const latestSuccess = list.find((x) => x.status === 'success') || null;
    if (latestSuccess) shopsCoveredCount += 1;
    return {
      storeId: st._id,
      storeName: st.name,
      ownerName: (st as any).ownerName || 'Owner',
      phone: st.phone || '',
      plan: st.subscription?.plan || 'Free',
      storeStatus: st.status,
      autoBackupEnabled: !disabledSet.has(st._id),
      backupsCount: list.filter((x) => x.status === 'success').length,
      failedCount: list.filter((x) => x.status === 'failed').length,
      lastBackupAt: latest?.createdAt || null,
      lastBackupStatus: latest ? latest.status : 'none',
      lastBackupId: latestSuccess?._id || null,
      lastSizeBytes: latestSuccess?.sizeBytes || 0,
      lastError: latest?.status === 'failed' ? latest.errorMessage || 'Backup failed' : null,
    };
  });

  return {
    success: true,
    settings,
    summary: {
      totalShops: stores.length,
      shopsCoveredCount,
      totalBackups: successCount,
      foldersCount: folders.length,
      failedCount,
      totalSizeBytes,
      lastBackupAt: allMeta.find((b) => b.status === 'success')?.createdAt || null,
    },
    folders,
    shops,
    failedAlerts,
    logs: filteredLogs,
  };
}
