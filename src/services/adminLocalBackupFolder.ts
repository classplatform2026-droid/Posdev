import { api } from './api';

export type AdminFolderPermissionState =
  | 'connected'
  | 'needs_permission'
  | 'not_configured'
  | 'unsupported'
  | 'iframe_blocked';

export interface AdminLocalFolderState {
  supported: boolean;
  permissionState: AdminFolderPermissionState;
  folderName: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
}

const IDB_NAME = 'shoppos_admin_backup_folder_db';
const IDB_VERSION = 1;
const IDB_STORE = 'handles';
const HANDLE_KEY = 'admin_backup_root';
const META_KEY = 'shoppos_admin_backup_folder_meta';
const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

interface StoredMeta {
  folderName: string | null;
  lastSyncedAt: string | null;
}

let cachedHandle: any = null;

function isSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as any).showDirectoryPicker === 'function'
  );
}

function isIframeError(err: any): boolean {
  const name = String(err?.name || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    name === 'SecurityError' ||
    msg.includes('cross origin sub frames') ||
    msg.includes('cross-origin') ||
    msg.includes('sub frame')
  );
}

function sanitizeSlug(raw: string): string {
  return (
    (raw || 'shop')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'shop'
  );
}

function getShopFileName(storeName: string, storeId: string): string {
  const nameSlug = sanitizeSlug(storeName);
  const idSlug = sanitizeSlug(storeId).slice(-12) || 'store';
  return `shop-${nameSlug}-${idSlug}.json`;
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
  const cutoff = new Date(Date.now() - (days - 1) * 24 * 60 * 60 * 1000);
  return getDhakaDateSlug(cutoff);
}

function readMeta(): StoredMeta {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return { folderName: null, lastSyncedAt: null };
    const parsed = JSON.parse(raw);
    return {
      folderName: typeof parsed?.folderName === 'string' ? parsed.folderName : null,
      lastSyncedAt: typeof parsed?.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
    };
  } catch {
    return { folderName: null, lastSyncedAt: null };
  }
}

function writeMeta(meta: StoredMeta): void {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {}
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

async function saveHandle(handle: any): Promise<void> {
  cachedHandle = handle;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(handle, HANDLE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to store folder handle'));
  });
  db.close();
}

async function loadHandle(): Promise<any | null> {
  if (cachedHandle) return cachedHandle;
  try {
    const db = await openDb();
    const handle = await new Promise<any>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(HANDLE_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error('Failed to load folder handle'));
    });
    db.close();
    cachedHandle = handle || null;
    return cachedHandle;
  } catch {
    return null;
  }
}

async function deleteHandle(): Promise<void> {
  cachedHandle = null;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {}
}

async function queryPermission(handle: any): Promise<'granted' | 'prompt' | 'denied'> {
  try {
    if (typeof handle?.queryPermission === 'function') {
      return await handle.queryPermission({ mode: 'readwrite' });
    }
    return 'granted';
  } catch {
    return 'prompt';
  }
}

async function requestPermission(handle: any): Promise<boolean> {
  try {
    const current = await queryPermission(handle);
    if (current === 'granted') return true;
    if (typeof handle?.requestPermission === 'function') {
      const result = await handle.requestPermission({ mode: 'readwrite' });
      return result === 'granted';
    }
    return true;
  } catch {
    return false;
  }
}

async function writeTextFile(dirHandle: any, fileName: string, content: string): Promise<void> {
  const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
}

async function pruneOldLocalDateFolders(rootHandle: any, retentionDays: number): Promise<number> {
  let removed = 0;
  try {
    if (typeof rootHandle?.entries !== 'function' || typeof rootHandle?.removeEntry !== 'function') {
      return 0;
    }
    const cutoff = getCutoffDateKey(retentionDays);
    const toRemove: string[] = [];
    for await (const [name, entry] of rootHandle.entries()) {
      if (entry?.kind === 'directory' && DATE_KEY_REGEX.test(name) && name < cutoff) {
        toRemove.push(name);
      }
    }
    for (const name of toRemove) {
      await rootHandle.removeEntry(name, { recursive: true });
      removed++;
    }
  } catch {}
  return removed;
}

export async function getAdminLocalFolderState(): Promise<AdminLocalFolderState> {
  const meta = readMeta();
  if (!isSupported()) {
    return {
      supported: false,
      permissionState: 'unsupported',
      folderName: meta.folderName,
      lastSyncedAt: meta.lastSyncedAt,
      lastError: null,
    };
  }
  const handle = await loadHandle();
  if (!handle) {
    return {
      supported: true,
      permissionState: 'not_configured',
      folderName: null,
      lastSyncedAt: meta.lastSyncedAt,
      lastError: null,
    };
  }
  const perm = await queryPermission(handle);
  const folderName = handle.name || meta.folderName || 'Backup Folder';
  return {
    supported: true,
    permissionState: perm === 'granted' ? 'connected' : 'needs_permission',
    folderName,
    lastSyncedAt: meta.lastSyncedAt,
    lastError: null,
  };
}

export async function pickAdminBackupFolder(): Promise<{
  state: AdminLocalFolderState;
  cancelled?: boolean;
}> {
  if (!isSupported()) {
    return {
      state: {
        supported: false,
        permissionState: 'unsupported',
        folderName: null,
        lastSyncedAt: null,
        lastError: 'এই ব্রাউজারে ফোল্ডার সিলেক্ট সাপোর্ট করে না। Chrome বা Edge ব্যবহার করুন।',
      },
    };
  }

  try {
    const handle = await (window as any).showDirectoryPicker({
      id: 'shoppos-admin-backups',
      mode: 'readwrite',
    });
    let perm = await queryPermission(handle);
    if (perm !== 'granted') {
      perm = (await requestPermission(handle)) ? 'granted' : 'prompt';
    }
    const folderName = handle.name || 'Backup Folder';
    const meta = { folderName, lastSyncedAt: readMeta().lastSyncedAt };
    await saveHandle(handle);
    writeMeta(meta);
    return {
      state: {
        supported: true,
        permissionState: perm === 'granted' ? 'connected' : 'needs_permission',
        folderName,
        lastSyncedAt: meta.lastSyncedAt,
        lastError: null,
      },
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { state: await getAdminLocalFolderState(), cancelled: true };
    }
    if (isIframeError(err)) {
      return {
        state: {
          supported: true,
          permissionState: 'iframe_blocked',
          folderName: readMeta().folderName,
          lastSyncedAt: readMeta().lastSyncedAt,
          lastError: 'নতুন ট্যাবে অ্যাপটি ওপেন করে ফোল্ডার সিলেক্ট করুন।',
        },
      };
    }
    return {
      state: {
        ...(await getAdminLocalFolderState()),
        lastError: err?.message || 'ফোল্ডার সিলেক্ট করা যায়নি।',
      },
    };
  }
}

export async function grantAdminBackupFolderPermission(): Promise<AdminLocalFolderState> {
  const handle = await loadHandle();
  if (!handle) return getAdminLocalFolderState();
  const granted = await requestPermission(handle);
  return {
    supported: true,
    permissionState: granted ? 'connected' : 'needs_permission',
    folderName: handle.name || readMeta().folderName || 'Backup Folder',
    lastSyncedAt: readMeta().lastSyncedAt,
    lastError: granted ? null : 'ফোল্ডারে লেখার অনুমতি পাওয়া যায়নি।',
  };
}

export async function clearAdminBackupFolder(): Promise<AdminLocalFolderState> {
  await deleteHandle();
  writeMeta({ folderName: null, lastSyncedAt: null });
  return {
    supported: isSupported(),
    permissionState: isSupported() ? 'not_configured' : 'unsupported',
    folderName: null,
    lastSyncedAt: null,
    lastError: null,
  };
}

export async function syncDateFolderToAdminLocal(
  dateKey: string,
  options?: { retentionDays?: number; promptPermission?: boolean }
): Promise<{ ok: boolean; filesWritten: number; error?: string }> {
  if (!DATE_KEY_REGEX.test(dateKey)) {
    return { ok: false, filesWritten: 0, error: 'Invalid date folder.' };
  }
  const handle = await loadHandle();
  if (!handle) return { ok: false, filesWritten: 0, error: 'No folder selected.' };

  let perm = await queryPermission(handle);
  if (perm !== 'granted') {
    if (options?.promptPermission) {
      const ok = await requestPermission(handle);
      if (!ok) return { ok: false, filesWritten: 0, error: 'Folder write permission denied.' };
      perm = 'granted';
    } else {
      return { ok: false, filesWritten: 0, error: 'Folder permission required.' };
    }
  }

  try {
    const { blob } = await api.adminDownloadBackupFolderBlob(dateKey);
    const parsed = JSON.parse(await blob.text());
    const shops: any[] = Array.isArray(parsed?.shops) ? parsed.shops : [];
    if (shops.length === 0) {
      return { ok: true, filesWritten: 0 };
    }

    const dayDir = await handle.getDirectoryHandle(dateKey, { create: true });
    const manifestFiles: Array<{
      storeId: string;
      storeName: string;
      fileName: string;
      sizeBytes: number;
      counts: any;
      createdAt: string;
    }> = [];

    for (const snap of shops) {
      const storeId = String(snap?.storeId || 'store');
      const storeName = String(snap?.storeName || 'Shop');
      const fileName = getShopFileName(storeName, storeId);
      const jsonText = JSON.stringify(snap, null, 2);
      await writeTextFile(dayDir, fileName, jsonText);
      manifestFiles.push({
        storeId,
        storeName,
        fileName,
        sizeBytes: new Blob([jsonText]).size,
        counts: snap?.summary || {},
        createdAt: snap?.createdAt || new Date().toISOString(),
      });
    }

    await writeTextFile(
      dayDir,
      'manifest.json',
      JSON.stringify(
        {
          dateKey,
          updatedAt: new Date().toISOString(),
          shopsCount: manifestFiles.length,
          files: manifestFiles,
        },
        null,
        2
      )
    );

    if (options?.retentionDays) {
      await pruneOldLocalDateFolders(handle, options.retentionDays);
    }

    const nowIso = new Date().toISOString();
    writeMeta({ folderName: handle.name || readMeta().folderName, lastSyncedAt: nowIso });
    return { ok: true, filesWritten: manifestFiles.length };
  } catch (err: any) {
    return { ok: false, filesWritten: 0, error: err?.message || 'Folder sync failed.' };
  }
}

export async function syncAllFoldersToAdminLocal(
  dateKeys: string[],
  retentionDays = 7,
  promptPermission = false
): Promise<{ ok: boolean; foldersSynced: number; filesWritten: number; pruned: number; error?: string }> {
  const handle = await loadHandle();
  if (!handle) {
    return { ok: false, foldersSynced: 0, filesWritten: 0, pruned: 0, error: 'No folder selected.' };
  }
  const perm = await queryPermission(handle);
  if (perm !== 'granted') {
    if (promptPermission) {
      const ok = await requestPermission(handle);
      if (!ok) {
        return { ok: false, foldersSynced: 0, filesWritten: 0, pruned: 0, error: 'Folder write permission denied.' };
      }
    } else {
      return { ok: false, foldersSynced: 0, filesWritten: 0, pruned: 0, error: 'Folder permission required.' };
    }
  }

  let foldersSynced = 0;
  let filesWritten = 0;
  for (const dk of dateKeys) {
    if (!DATE_KEY_REGEX.test(dk)) continue;
    const res = await syncDateFolderToAdminLocal(dk, { promptPermission: false });
    if (res.ok && res.filesWritten > 0) {
      foldersSynced++;
      filesWritten += res.filesWritten;
    }
  }
  const pruned = await pruneOldLocalDateFolders(handle, retentionDays);
  const nowIso = new Date().toISOString();
  writeMeta({ folderName: handle.name || readMeta().folderName, lastSyncedAt: nowIso });
  return { ok: true, foldersSynced, filesWritten, pruned };
}

export async function syncSingleShopBackupToAdminLocal(
  backupId: string,
  dateKey: string,
  storeName: string,
  storeId: string
): Promise<{ ok: boolean; fileName?: string; error?: string }> {
  if (!DATE_KEY_REGEX.test(dateKey)) return { ok: false, error: 'Invalid date folder.' };
  const handle = await loadHandle();
  if (!handle) return { ok: false, error: 'No folder selected.' };
  const perm = await queryPermission(handle);
  if (perm !== 'granted') return { ok: false, error: 'Folder permission required.' };

  try {
    const { blob } = await api.downloadBackupBlob(backupId, true);
    const text = await blob.text();
    const dayDir = await handle.getDirectoryHandle(dateKey, { create: true });
    const fileName = getShopFileName(storeName, storeId);
    await writeTextFile(dayDir, fileName, text);
    writeMeta({ folderName: handle.name || readMeta().folderName, lastSyncedAt: new Date().toISOString() });
    return { ok: true, fileName };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to save backup file to folder.' };
  }
}
