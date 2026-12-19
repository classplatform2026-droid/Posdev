import crypto from 'crypto';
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
  retentionCountPerShop: number;
  disabledStoreIds: string[];
  lastAutoRunAt: string | null;
  updatedAt: string;
}

const BACKUP_COLLECTION = 'shop_backups';
const SETTINGS_DOC_ID = 'backup_settings_default';

const DEFAULT_BACKUP_SETTINGS: BackupSettingsDoc = {
  _id: SETTINGS_DOC_ID,
  globalAutoBackupEnabled: true,
  intervalHours: 24,
  retentionCountPerShop: 15,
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
  return meta;
}

function sanitizeIdField(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value && typeof (value as any).toString === 'function') return String((value as any).toString()).trim();
  return '';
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
  // Always pin restored records to target storeId to prevent cross-tenant writes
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
      disabledStoreIds: Array.isArray(saved.disabledStoreIds) ? saved.disabledStoreIds.filter((x: any) => typeof x === 'string') : [],
    };
  }
  return { ...DEFAULT_BACKUP_SETTINGS };
}

export async function updateBackupSettings(updates: {
  globalAutoBackupEnabled?: boolean;
  intervalHours?: number;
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

async function insertBackupRecord(record: BackupRecordDoc): Promise<void> {
  const { nativeDb, isUsingRemoteMongo, saveLocalDb } = getDbContext();
  if (isUsingRemoteMongo && nativeDb) {
    await nativeDb.collection<any>(BACKUP_COLLECTION).insertOne(record);
  } else {
    const arr = getLocalBackupsArray();
    arr.unshift(record);
    saveLocalDb();
  }
}

async function pruneOldShopBackups(storeId: string, keepCount: number): Promise<void> {
  const limit = Math.max(3, Math.min(50, keepCount));
  const { nativeDb, isUsingRemoteMongo, saveLocalDb } = getDbContext();

  if (isUsingRemoteMongo && nativeDb) {
    const docs = await nativeDb
      .collection<any>(BACKUP_COLLECTION)
      .find({ storeId, status: 'success' }, { projection: { _id: 1, createdAt: 1 } })
      .sort({ createdAt: -1 })
      .toArray();
    if (docs.length > limit) {
      const toDeleteIds = docs.slice(limit).map((d) => d._id);
      if (toDeleteIds.length > 0) {
        await nativeDb.collection<any>(BACKUP_COLLECTION).deleteMany({ _id: { $in: toDeleteIds } });
      }
    }
    return;
  }

  const arr = getLocalBackupsArray();
  let seenSuccess = 0;
  const keepIds = new Set<string>();
  const sorted = [...arr].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  for (const item of sorted) {
    if (item.storeId === storeId && item.status === 'success') {
      seenSuccess += 1;
      if (seenSuccess <= limit) {
        keepIds.add(item._id);
      }
    } else {
      keepIds.add(item._id);
    }
  }
  if (keepIds.size < arr.length) {
    (getDbContext().localDb as any).shop_backups = arr.filter((r) => keepIds.has(r._id));
    saveLocalDb();
  }
}

export async function createShopBackup(
  storeId: string,
  options: {
    trigger: BackupTriggerType;
    source: BackupSourceType;
    createdById?: string;
    createdByName?: string;
  }
): Promise<{ ok: boolean; backup?: Omit<BackupRecordDoc, 'snapshot'>; error?: string }> {
  const now = new Date();
  const createdAt = now.toISOString();
  const dateSlug = getDhakaDateSlug(now);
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
      localDate: dateSlug,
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

    const serialized = JSON.stringify(snapshot);
    const sizeBytes = Buffer.byteLength(serialized, 'utf8');
    const fileName = `shoppos-${sanitizeSlug(storeName)}-${dateSlug}.json`;

    const record: BackupRecordDoc = {
      _id: generateBackupId(),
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
      snapshot,
      createdAt,
    };

    await insertBackupRecord(record);

    const settings = await getBackupSettings();
    await pruneOldShopBackups(cleanStoreId, settings.retentionCountPerShop).catch(() => {});

    const meta = stripSnapshot(record);

    await AuditRepo.log({
      storeId: cleanStoreId,
      userId: options.createdById || 'system',
      userName: options.createdByName || 'System',
      action: 'BACKUP_CREATED',
      details: `${options.trigger} backup created (${fileName}, ${sizeBytes} bytes)`,
    }).catch(() => {});

    emitBackupUpdated(cleanStoreId, { backup: meta });

    return { ok: true, backup: meta };
  } catch (err: any) {
    const errorMessage = String(err?.message || 'Backup failed unexpectedly.');
    const failedRecord: BackupRecordDoc = {
      _id: generateBackupId(),
      storeId: cleanStoreId || 'unknown',
      storeName,
      trigger: options.trigger,
      source: options.source,
      status: 'failed',
      createdById: options.createdById || 'system',
      createdByName: options.createdByName || (options.source === 'system' ? 'Auto Backup' : 'User'),
      fileName: `failed-${dateSlug}.json`,
      sizeBytes: 0,
      counts: { categories: 0, products: 0, sales: 0, customers: 0 },
      errorMessage,
      createdAt,
    };

    await insertBackupRecord(failedRecord).catch(() => {});
    const meta = stripSnapshot(failedRecord);

    emitBackupFailed(cleanStoreId || 'unknown', {
      backup: meta,
      storeName,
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
  total: number;
  succeeded: number;
  failed: number;
  skipped: number;
  results: Array<{ storeId: string; storeName: string; ok: boolean; error?: string }>;
}> {
  const settings = await getBackupSettings();
  const disabledSet = new Set(settings.disabledStoreIds || []);
  const stores = await StoreRepo.getAllStores();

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

  return {
    total: stores.length,
    succeeded,
    failed,
    skipped,
    results,
  };
}

let autoSweepRunning = false;

export async function runAutoBackupSweep(force = false): Promise<{ ran: boolean; summary?: any }> {
  if (autoSweepRunning) return { ran: false };
  const settings = await getBackupSettings();
  if (!settings.globalAutoBackupEnabled && !force) {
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
  status?: 'all' | 'success' | 'failed';
  trigger?: 'all' | 'manual' | 'auto';
  limit?: number;
} = {}): Promise<Array<Omit<BackupRecordDoc, 'snapshot'>>> {
  const limit = Math.min(200, Math.max(1, Math.round(Number(filters.limit) || 50)));
  const { nativeDb, isUsingRemoteMongo } = getDbContext();

  if (isUsingRemoteMongo && nativeDb) {
    const query: Record<string, any> = {};
    if (filters.storeId && filters.storeId !== 'all') {
      query.storeId = String(filters.storeId).trim();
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
    return docs.map((d) => normalizeDoc<Omit<BackupRecordDoc, 'snapshot'>>(d));
  }

  let items = [...getLocalBackupsArray()];
  if (filters.storeId && filters.storeId !== 'all') {
    const sid = String(filters.storeId).trim();
    items = items.filter((b) => b.storeId === sid);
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
  return doc;
}

export async function deleteBackup(
  backupId: string,
  scopedStoreId?: string
): Promise<boolean> {
  const cleanId = String(backupId || '').trim();
  if (!cleanId) return false;

  const existing = await getBackupWithSnapshot(cleanId, scopedStoreId);
  if (!existing) return false;

  const { nativeDb, isUsingRemoteMongo, saveLocalDb } = getDbContext();
  if (isUsingRemoteMongo && nativeDb) {
    const result = await nativeDb.collection<any>(BACKUP_COLLECTION).deleteOne({
      _id: cleanId,
      ...(scopedStoreId ? { storeId: scopedStoreId } : {}),
    });
    if (result.deletedCount > 0) {
      emitBackupUpdated(existing.storeId, { deletedId: cleanId });
      return true;
    }
    return false;
  }

  const arr = getLocalBackupsArray();
  const next = arr.filter((b) => !(b._id === cleanId && (!scopedStoreId || b.storeId === scopedStoreId)));
  if (next.length < arr.length) {
    (getDbContext().localDb as any).shop_backups = next;
    saveLocalDb();
    emitBackupUpdated(existing.storeId, { deletedId: cleanId });
    return true;
  }
  return false;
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

  // Create a safety backup before overwriting current records
  const safety = await createShopBackup(cleanStoreId, {
    trigger: 'auto',
    source: actor.role === 'Admin' || actor.role === 'SuperAdmin' ? 'admin' : 'owner',
    createdById: actor.userId,
    createdByName: `${actor.userName} (Pre-Restore)`,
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

    if (normCategories.length > 0) {
      await nativeDb.collection<any>('categories').insertMany(normCategories);
    }
    if (normProducts.length > 0) {
      await nativeDb.collection<any>('products').insertMany(normProducts);
    }
    if (normSales.length > 0) {
      await nativeDb.collection<any>('sales').insertMany(normSales);
    }
    if (normCustomers.length > 0) {
      await nativeDb.collection<any>('customers').insertMany(normCustomers);
    }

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
    counts,
    safetyBackupId: safety.backup?._id,
  };
}

export async function getAdminBackupsOverview(filters: {
  storeId?: string;
  status?: 'all' | 'success' | 'failed';
  trigger?: 'all' | 'manual' | 'auto';
  limit?: number;
} = {}) {
  const [settings, stores, allMeta, filteredLogs] = await Promise.all([
    getBackupSettings(),
    StoreRepo.getAllStores(),
    listBackups({ limit: 200 }),
    listBackups({
      storeId: filters.storeId,
      status: filters.status,
      trigger: filters.trigger,
      limit: filters.limit || 100,
    }),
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
      failedCount,
      totalSizeBytes,
      lastBackupAt: allMeta.find((b) => b.status === 'success')?.createdAt || null,
    },
    shops,
    failedAlerts,
    logs: filteredLogs,
  };
}
