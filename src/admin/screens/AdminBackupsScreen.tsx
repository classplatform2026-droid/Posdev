import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Database,
  Folder,
  FolderOpen,
  FileJson,
  RefreshCw,
  Download,
  RotateCcw,
  Trash2,
  Play,
  Upload,
  AlertTriangle,
  ChevronRight,
  ChevronDown,
  X,
} from 'lucide-react';
import { api, invalidateClientCache } from '../../services/api';
import { subscribeToRealtimeEvent } from '../../services/socket';
import {
  AdminLocalFolderState,
  getAdminLocalFolderState,
  pickAdminBackupFolder,
  clearAdminBackupFolder,
  syncDateFolderToAdminLocal,
  syncAllFoldersToAdminLocal,
  syncSingleShopBackupToAdminLocal,
} from '../../services/adminLocalBackupFolder';

interface AdminBackupsScreenProps {
  searchQuery?: string;
  onShowToast?: (msg: string, type?: 'success' | 'danger') => void;
  onAlertsChanged?: () => void;
}

interface BackupCounts {
  categories: number;
  products: number;
  sales: number;
  customers: number;
}

interface FolderFileRow {
  backupId: string;
  storeId: string;
  storeName: string;
  fileName: string;
  sizeBytes: number;
  counts: BackupCounts;
  status: 'success' | 'failed';
  trigger: 'manual' | 'auto';
  errorMessage?: string | null;
  createdAt: string;
  onDisk: boolean;
}

interface FolderRow {
  dateKey: string;
  shopsCount: number;
  successCount: number;
  failedCount: number;
  totalSizeBytes: number;
  onDisk: boolean;
  updatedAt: string;
  files: FolderFileRow[];
}

interface ShopBackupRow {
  storeId: string;
  storeName: string;
  ownerName: string;
  phone: string;
  plan: string;
  storeStatus: string;
  autoBackupEnabled: boolean;
  backupsCount: number;
  failedCount: number;
  lastBackupAt: string | null;
  lastBackupStatus: 'success' | 'failed' | 'none';
  lastBackupId: string | null;
  lastSizeBytes: number;
  lastError: string | null;
}

interface BackupLogRow {
  _id: string;
  dateKey?: string;
  storeId: string;
  storeName: string;
  trigger: 'manual' | 'auto';
  source: 'owner' | 'admin' | 'system';
  status: 'success' | 'failed';
  createdByName: string;
  fileName: string;
  sizeBytes: number;
  counts?: BackupCounts;
  errorMessage?: string | null;
  createdAt: string;
}

type ConfirmAction =
  | { kind: 'restore_shop'; dateKey: string; storeId: string; storeName: string; fileName: string; counts?: BackupCounts }
  | { kind: 'restore_all'; dateKey: string; shopsCount: number }
  | { kind: 'restore_log'; log: BackupLogRow }
  | { kind: 'delete_folder'; dateKey: string; shopsCount: number }
  | {
      kind: 'restore_upload';
      fileName: string;
      payload: any;
      isSystemBundle: boolean;
      bundleShopsCount: number;
      inferredStoreId: string;
    };

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function formatTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const AdminBackupsScreen: React.FC<AdminBackupsScreenProps> = ({
  searchQuery = '',
  onShowToast,
  onAlertsChanged,
}) => {
  const [tab, setTab] = useState<'folders' | 'shops' | 'logs'>('folders');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [expandedDate, setExpandedDate] = useState<string | null>(null);
  const [shopFilter, setShopFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'failed'>('all');
  const [triggerFilter, setTriggerFilter] = useState<'all' | 'manual' | 'auto'>('all');
  const [settings, setSettings] = useState({
    globalAutoBackupEnabled: true,
    intervalHours: 24,
    retentionDays: 7,
    lastAutoRunAt: null as string | null,
  });
  const [summary, setSummary] = useState({
    totalShops: 0,
    shopsCoveredCount: 0,
    totalBackups: 0,
    foldersCount: 0,
    failedCount: 0,
    totalSizeBytes: 0,
    lastBackupAt: null as string | null,
  });
  const [folders, setFolders] = useState<FolderRow[]>([]);
  const [shops, setShops] = useState<ShopBackupRow[]>([]);
  const [logs, setLogs] = useState<BackupLogRow[]>([]);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [uploadTargetStoreId, setUploadTargetStoreId] = useState<string>('');
  const [localFolder, setLocalFolder] = useState<AdminLocalFolderState>({
    supported: true,
    permissionState: 'not_configured',
    folderName: null,
    lastSyncedAt: null,
    lastError: null,
  });
  const localFolderRef = useRef(localFolder);
  localFolderRef.current = localFolder;
  const retentionDaysRef = useRef(settings.retentionDays || 7);
  retentionDaysRef.current = settings.retentionDays || 7;
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    getAdminLocalFolderState().then(setLocalFolder).catch(() => {});
  }, []);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.getAdminBackups({
        storeId: shopFilter,
        status: statusFilter,
        trigger: triggerFilter,
        limit: 150,
      });
      if (!res) return;
      if (res.settings) setSettings(res.settings);
      if (res.summary) setSummary(res.summary);
      const nextFolders: FolderRow[] = Array.isArray(res.folders) ? res.folders : [];
      setFolders(nextFolders);
      setExpandedDate((prev) => {
        if (prev && nextFolders.some((f) => f.dateKey === prev)) return prev;
        return nextFolders[0]?.dateKey || null;
      });
      setShops(Array.isArray(res.shops) ? res.shops : []);
      setLogs(Array.isArray(res.logs) ? res.logs : []);
    } catch (err: any) {
      onShowToast?.(err?.message || 'Failed to load backups.', 'danger');
    } finally {
      setLoading(false);
    }
  }, [shopFilter, statusFilter, triggerFilter, onShowToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const refresh = async (payload?: any) => {
      invalidateClientCache('/api/admin/backups');
      await loadData();
      onAlertsChanged?.();
      if (
        payload?.dateKey &&
        localFolderRef.current.permissionState === 'connected'
      ) {
        const synced = await syncDateFolderToAdminLocal(payload.dateKey, {
          retentionDays: retentionDaysRef.current,
          promptPermission: false,
        });
        if (synced.ok) {
          getAdminLocalFolderState().then(setLocalFolder).catch(() => {});
        }
      }
    };
    const onFocus = () => {
      getAdminLocalFolderState().then(setLocalFolder).catch(() => {});
    };
    window.addEventListener('focus', onFocus);
    const u1 = subscribeToRealtimeEvent('BACKUP_UPDATED', refresh);
    const u2 = subscribeToRealtimeEvent('BACKUP_FAILED', () => refresh());
    return () => {
      window.removeEventListener('focus', onFocus);
      u1();
      u2();
    };
  }, [loadData, onAlertsChanged]);

  const handleToggleGlobalAuto = async () => {
    if (busy) return;
    setBusy('global-auto');
    try {
      const next = !settings.globalAutoBackupEnabled;
      await api.adminUpdateBackupSettings({ globalAutoBackupEnabled: next });
      setSettings((s) => ({ ...s, globalAutoBackupEnabled: next }));
      onShowToast?.(next ? 'Auto backup enabled.' : 'Auto backup paused.', 'success');
    } catch (err: any) {
      onShowToast?.(err?.message || 'Update failed.', 'danger');
    } finally {
      setBusy(null);
    }
  };

  const handleIntervalChange = async (hours: number) => {
    try {
      await api.adminUpdateBackupSettings({ intervalHours: hours });
      setSettings((s) => ({ ...s, intervalHours: hours }));
      onShowToast?.(`Interval set to ${hours}h.`, 'success');
    } catch (err: any) {
      onShowToast?.(err?.message || 'Update failed.', 'danger');
    }
  };

  const handleToggleShopAuto = async (shop: ShopBackupRow) => {
    if (busy) return;
    setBusy(`auto-${shop.storeId}`);
    try {
      const next = !shop.autoBackupEnabled;
      await api.adminUpdateBackupSettings({
        storeId: shop.storeId,
        storeAutoBackupEnabled: next,
      });
      setShops((prev) =>
        prev.map((s) => (s.storeId === shop.storeId ? { ...s, autoBackupEnabled: next } : s))
      );
    } catch (err: any) {
      onShowToast?.(err?.message || 'Update failed.', 'danger');
    } finally {
      setBusy(null);
    }
  };

  const handleSelectFolder = async () => {
    if (busy) return;
    setBusy('pick-folder');
    try {
      const { state, cancelled } = await pickAdminBackupFolder();
      setLocalFolder(state);
      if (cancelled) return;
      if (state.lastError) {
        onShowToast?.(state.lastError, 'danger');
        return;
      }
      if (state.permissionState === 'connected') {
        const dateKeys = folders.filter((f) => f.successCount > 0).map((f) => f.dateKey);
        if (dateKeys.length > 0) {
          const synced = await syncAllFoldersToAdminLocal(dateKeys, settings.retentionDays || 7, false);
          if (synced.ok) {
            onShowToast?.(
              `Folder "${state.folderName}" ready · ${synced.foldersSynced} folder(s) saved`,
              'success'
            );
            setLocalFolder(await getAdminLocalFolderState());
            return;
          }
        }
        onShowToast?.(`Backup folder set: ${state.folderName}`, 'success');
      }
    } finally {
      setBusy(null);
    }
  };

  const handleSyncLocalFolder = async () => {
    if (busy) return;
    setBusy('sync-folder');
    try {
      const dateKeys = folders.filter((f) => f.successCount > 0).map((f) => f.dateKey);
      const res = await syncAllFoldersToAdminLocal(dateKeys, settings.retentionDays || 7, true);
      const updated = await getAdminLocalFolderState();
      setLocalFolder(updated);
      if (res.ok) {
        onShowToast?.(
          `Saved ${res.foldersSynced} folder(s) (${res.filesWritten} files) to ${updated.folderName || 'folder'}`,
          'success'
        );
      } else {
        onShowToast?.(res.error || 'Folder sync failed.', 'danger');
      }
    } finally {
      setBusy(null);
    }
  };

  const handleDisconnectFolder = async () => {
    if (busy) return;
    const next = await clearAdminBackupFolder();
    setLocalFolder(next);
    onShowToast?.('Local folder disconnected.', 'success');
  };

  const handleBackupAll = async () => {
    if (busy) return;
    setBusy('all');
    try {
      const res = await api.adminRunBackup({ all: true });
      const sum = res?.summary;
      let localNote = '';
      if (sum?.dateKey && localFolderRef.current.folderName) {
        const liveState = await getAdminLocalFolderState();
        setLocalFolder(liveState);
        if (liveState.permissionState === 'connected') {
          const synced = await syncDateFolderToAdminLocal(sum.dateKey, {
            retentionDays: settings.retentionDays || 7,
            promptPermission: false,
          });
          if (synced.ok) {
            localNote = ` → ${liveState.folderName}`;
            getAdminLocalFolderState().then(setLocalFolder).catch(() => {});
          }
        }
      }
      onShowToast?.(
        sum ? `Saved ${sum.succeeded}/${sum.total} shops in ${sum.dateKey}${localNote}` : 'Backups completed',
        sum?.failed > 0 ? 'danger' : 'success'
      );
      await loadData();
      onAlertsChanged?.();
    } catch (err: any) {
      onShowToast?.(err?.message || 'Backup failed.', 'danger');
    } finally {
      setBusy(null);
    }
  };

  const handleBackupShop = async (storeId: string, storeName: string) => {
    if (busy) return;
    setBusy(`run-${storeId}`);
    try {
      const res = await api.adminRunBackup({ storeId });
      const bkp = res?.backup;
      let localNote = '';
      if (bkp?._id && bkp?.dateKey && localFolderRef.current.folderName) {
        const liveState = await getAdminLocalFolderState();
        setLocalFolder(liveState);
        if (liveState.permissionState === 'connected') {
          const saved = await syncSingleShopBackupToAdminLocal(bkp._id, bkp.dateKey, storeName, storeId);
          if (saved.ok) {
            localNote = ` → ${liveState.folderName}`;
            getAdminLocalFolderState().then(setLocalFolder).catch(() => {});
          }
        }
      }
      onShowToast?.(`Backed up ${storeName}${localNote}`, 'success');
      await loadData();
      onAlertsChanged?.();
    } catch (err: any) {
      onShowToast?.(err?.message || 'Backup failed.', 'danger');
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadFile = async (backupId: string) => {
    if (busy) return;
    setBusy(`dl-${backupId}`);
    try {
      const { blob, fileName } = await api.downloadBackupBlob(backupId, true);
      triggerDownload(blob, fileName);
    } catch (err: any) {
      onShowToast?.(err?.message || 'Download failed.', 'danger');
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadFolder = async (dateKey: string) => {
    if (busy) return;
    setBusy(`dl-folder-${dateKey}`);
    try {
      const { blob, fileName } = await api.adminDownloadBackupFolderBlob(dateKey);
      triggerDownload(blob, fileName);
    } catch (err: any) {
      onShowToast?.(err?.message || 'Folder download failed.', 'danger');
    } finally {
      setBusy(null);
    }
  };

  const handleUploadPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const isSystemBundle =
        parsed?.bundleFormat === 'shoppos-system-backup-v1' && Array.isArray(parsed?.shops);
      const inferredStoreId = !isSystemBundle && typeof parsed?.storeId === 'string' ? parsed.storeId : '';
      setUploadTargetStoreId(inferredStoreId || shops[0]?.storeId || '');
      setConfirmAction({
        kind: 'restore_upload',
        fileName: file.name,
        payload: parsed,
        isSystemBundle,
        bundleShopsCount: isSystemBundle ? parsed.shops.length : 1,
        inferredStoreId,
      });
    } catch {
      onShowToast?.('Invalid JSON backup file.', 'danger');
    }
  };

  const handleExecuteConfirm = async () => {
    if (!confirmAction || busy) return;
    setBusy('confirm');
    try {
      if (confirmAction.kind === 'restore_shop') {
        await api.adminRestoreFolderShop(confirmAction.dateKey, confirmAction.storeId);
        onShowToast?.(`Restored ${confirmAction.storeName}`, 'success');
      } else if (confirmAction.kind === 'restore_all') {
        const res = await api.adminRestoreFolderAll(confirmAction.dateKey);
        onShowToast?.(
          `Restored ${res.restored}/${res.total} shops from ${confirmAction.dateKey}`,
          res.failed > 0 ? 'danger' : 'success'
        );
      } else if (confirmAction.kind === 'restore_log') {
        await api.adminRestoreBackup(confirmAction.log._id);
        onShowToast?.(`Restored ${confirmAction.log.storeName}`, 'success');
      } else if (confirmAction.kind === 'delete_folder') {
        await api.adminDeleteBackupFolder(confirmAction.dateKey);
        onShowToast?.(`Deleted folder ${confirmAction.dateKey}`, 'success');
      } else if (confirmAction.kind === 'restore_upload') {
        const target = confirmAction.isSystemBundle ? undefined : uploadTargetStoreId;
        const res = await api.adminRestoreUpload(confirmAction.payload, target);
        onShowToast?.(
          res.mode === 'system'
            ? `Restored ${res.restored} shops`
            : `Restored ${res.results?.[0]?.storeName || 'shop'}`,
          res.failed > 0 ? 'danger' : 'success'
        );
      }
      setConfirmAction(null);
      await loadData();
      onAlertsChanged?.();
    } catch (err: any) {
      onShowToast?.(err?.message || 'Action failed.', 'danger');
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteLog = async (id: string) => {
    if (busy) return;
    setBusy(`del-${id}`);
    try {
      await api.adminDeleteBackup(id);
      await loadData();
      onAlertsChanged?.();
    } catch (err: any) {
      onShowToast?.(err?.message || 'Delete failed.', 'danger');
    } finally {
      setBusy(null);
    }
  };

  const todayKey = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dhaka',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  }, []);

  const filteredFolders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return folders;
    return folders
      .map((f) => {
        if (f.dateKey.includes(q)) return f;
        const matched = f.files.filter(
          (file) =>
            file.storeName.toLowerCase().includes(q) ||
            file.fileName.toLowerCase().includes(q)
        );
        return matched.length > 0 ? { ...f, files: matched } : null;
      })
      .filter(Boolean) as FolderRow[];
  }, [folders, searchQuery]);

  const filteredShops = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return shops;
    return shops.filter(
      (s) =>
        s.storeName.toLowerCase().includes(q) ||
        s.ownerName.toLowerCase().includes(q) ||
        s.phone.includes(q)
    );
  }, [shops, searchQuery]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.storeName.toLowerCase().includes(q) ||
        l.fileName.toLowerCase().includes(q) ||
        (l.errorMessage || '').toLowerCase().includes(q)
    );
  }, [logs, searchQuery]);

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
          Backups
        </h1>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-white border border-slate-200/80 rounded-lg text-xs">
            <span className="text-slate-600 font-medium">Auto</span>
            <button
              type="button"
              role="switch"
              aria-checked={settings.globalAutoBackupEnabled}
              onClick={handleToggleGlobalAuto}
              disabled={busy === 'global-auto'}
              className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer ${
                settings.globalAutoBackupEnabled ? 'bg-blue-600' : 'bg-slate-200'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 mt-0.5 rounded-full bg-white shadow-xs transition-transform ${
                  settings.globalAutoBackupEnabled ? 'translate-x-4.5' : 'translate-x-0.5'
                }`}
              />
            </button>
            <select
              value={settings.intervalHours}
              onChange={(e) => handleIntervalChange(Number(e.target.value))}
              className="bg-transparent text-xs font-mono font-medium text-slate-700 focus:outline-none cursor-pointer"
              title="Auto backup interval"
            >
              <option value={6}>6h</option>
              <option value={12}>12h</option>
              <option value={24}>24h</option>
              <option value={48}>48h</option>
            </select>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleUploadPick}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={Boolean(busy)}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200/80 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Restore File</span>
          </button>

          <button
            type="button"
            onClick={handleBackupAll}
            disabled={Boolean(busy)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {busy === 'all' ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span>Backup All</span>
          </button>

          <button
            type="button"
            onClick={() => {
              invalidateClientCache('/api/admin/backups');
              loadData();
            }}
            disabled={loading}
            className="p-2 bg-white hover:bg-slate-50 border border-slate-200/80 rounded-lg text-slate-500 hover:text-slate-800 cursor-pointer disabled:opacity-50"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-blue-600' : ''}`} />
          </button>
        </div>
      </div>

      {/* 4-Column Flat KPI Strip */}
      <div className="bg-white border border-slate-200/80 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
        <div className="p-4">
          <span className="text-xs text-slate-500 font-medium">Folders (7d)</span>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {folders.length}/{settings.retentionDays || 7}
          </div>
        </div>
        <div className="p-4">
          <span className="text-xs text-slate-500 font-medium">Shops Covered</span>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {summary.shopsCoveredCount}/{summary.totalShops}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setTab('logs');
            setStatusFilter(summary.failedCount > 0 ? 'failed' : 'all');
          }}
          className="p-4 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
        >
          <span className="text-xs text-slate-500 font-medium">Failed</span>
          <div className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${
            summary.failedCount > 0 ? 'text-rose-600' : 'text-slate-900'
          }`}>
            {summary.failedCount}
          </div>
        </button>
        <div className="p-4">
          <span className="text-xs text-slate-500 font-medium">Storage</span>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {formatBytes(summary.totalSizeBytes)}
          </div>
        </div>
      </div>

      {/* Local Backup Folder Bar */}
      <div className="bg-white border border-slate-200/80 rounded-xl px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
              localFolder.permissionState === 'connected'
                ? 'bg-emerald-50 text-emerald-600'
                : localFolder.permissionState === 'needs_permission'
                ? 'bg-amber-50 text-amber-600'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            {localFolder.permissionState === 'connected' ? (
              <FolderOpen className="w-4 h-4" />
            ) : (
              <Folder className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold text-slate-900">Backup Folder</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span
                className={`text-xs font-mono truncate ${
                  localFolder.folderName ? 'text-slate-800 font-medium' : 'text-slate-400'
                }`}
              >
                {localFolder.folderName || 'Not selected'}
              </span>
            </div>
            {localFolder.permissionState === 'needs_permission' && !localFolder.lastError && (
              <p className="text-[11px] text-amber-700 mt-0.5">
                সার্ভার ব্যাকআপ অনুমতি ছাড়াই চলছে। পিসির ফোল্ডারের জন্য Chrome-এ &ldquo;Allow on every visit&rdquo; সিলেক্ট করুন।
              </p>
            )}
            {localFolder.lastError && (
              <p className="text-[11px] text-rose-600 mt-0.5">{localFolder.lastError}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {localFolder.permissionState === 'connected' && localFolder.folderName ? (
            <>
              <button
                type="button"
                onClick={handleSyncLocalFolder}
                disabled={Boolean(busy)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy === 'sync-folder' ? 'animate-spin' : ''}`} />
                <span>Sync</span>
              </button>
              <button
                type="button"
                onClick={handleSelectFolder}
                disabled={Boolean(busy)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Change Folder</span>
              </button>
              <button
                type="button"
                onClick={handleDisconnectFolder}
                disabled={Boolean(busy)}
                title="Disconnect folder"
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </>
          ) : localFolder.permissionState === 'needs_permission' && localFolder.folderName ? (
            <>
              <button
                type="button"
                onClick={handleSyncLocalFolder}
                disabled={Boolean(busy)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Allow Access</span>
              </button>
              <button
                type="button"
                onClick={handleSelectFolder}
                disabled={Boolean(busy)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <span>Change</span>
              </button>
              <button
                type="button"
                onClick={handleDisconnectFolder}
                disabled={Boolean(busy)}
                title="Disconnect folder"
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleSelectFolder}
              disabled={Boolean(busy)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>{busy === 'pick-folder' ? 'Selecting...' : 'Select Folder'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Panel */}
      <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden">
        {/* Toolbar */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setTab('folders')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'folders' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              7-Day Folders
            </button>
            <button
              type="button"
              onClick={() => setTab('shops')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'shops' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Shops
            </button>
            <button
              type="button"
              onClick={() => setTab('logs')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'logs' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Logs
            </button>
          </div>

          {tab === 'logs' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={shopFilter}
                onChange={(e) => setShopFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none cursor-pointer"
              >
                <option value="all">All Shops</option>
                {shops.map((s) => (
                  <option key={s.storeId} value={s.storeId}>
                    {s.storeName}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none cursor-pointer"
              >
                <option value="all">All Status</option>
                <option value="success">Success</option>
                <option value="failed">Failed</option>
              </select>
              <select
                value={triggerFilter}
                onChange={(e) => setTriggerFilter(e.target.value as any)}
                className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none cursor-pointer"
              >
                <option value="all">All Types</option>
                <option value="manual">Manual</option>
                <option value="auto">Auto</option>
              </select>
            </div>
          )}
        </div>

        {/* 7-Day Folders View */}
        {tab === 'folders' && (
          loading && folders.length === 0 ? (
            <div className="p-5 space-y-3">
              {[1, 2, 3].map((k) => (
                <div key={k} className="h-12 bg-slate-100 rounded-md animate-pulse" />
              ))}
            </div>
          ) : filteredFolders.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-xs text-slate-400">No daily folders yet</p>
              <button
                type="button"
                onClick={handleBackupAll}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white rounded-lg text-xs font-semibold cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Create Today&apos;s Backup</span>
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredFolders.map((folder) => {
                const isOpen = expandedDate === folder.dateKey;
                const isToday = folder.dateKey === todayKey;
                return (
                  <div key={folder.dateKey}>
                    {/* Folder Row */}
                    <div className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/70 transition-colors">
                      <button
                        type="button"
                        onClick={() => setExpandedDate(isOpen ? null : folder.dateKey)}
                        className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer flex-1"
                      >
                        {isOpen ? (
                          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                        {isOpen ? (
                          <FolderOpen className="w-4 h-4 text-blue-600 shrink-0" />
                        ) : (
                          <Folder className="w-4 h-4 text-slate-500 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 font-mono tabular-nums text-sm font-semibold text-slate-900">
                            <span>{folder.dateKey}</span>
                            {isToday && (
                              <span className="text-[11px] font-sans font-medium text-blue-600">
                                Today
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono tabular-nums flex items-center gap-1.5 flex-wrap">
                            <span>{folder.successCount} shops</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatBytes(folder.totalSizeBytes)}</span>
                            {folder.failedCount > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-rose-600">{folder.failedCount} failed</span>
                              </>
                            )}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0 pl-6 sm:pl-0">
                        {folder.successCount > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleDownloadFolder(folder.dateKey)}
                              disabled={Boolean(busy)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmAction({
                                  kind: 'restore_all',
                                  dateKey: folder.dateKey,
                                  shopsCount: folder.successCount,
                                })
                              }
                              disabled={Boolean(busy)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Restore All</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmAction({
                              kind: 'delete_folder',
                              dateKey: folder.dateKey,
                              shopsCount: folder.shopsCount,
                            })
                          }
                          disabled={Boolean(busy)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                          title="Delete folder"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Inside Folder: Individual Shop Files */}
                    {isOpen && (
                      <div className="bg-slate-50/50 border-t border-slate-100 divide-y divide-slate-100 pl-8 sm:pl-12 pr-4 sm:pr-5">
                        {folder.files.length === 0 ? (
                          <div className="py-4 text-xs text-slate-400">Empty folder</div>
                        ) : (
                          folder.files.map((file) => (
                            <div
                              key={`${folder.dateKey}-${file.backupId}`}
                              className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                            >
                              <div className="flex items-start gap-2 min-w-0">
                                <FileJson
                                  className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                                    file.status === 'success' ? 'text-blue-600' : 'text-rose-600'
                                  }`}
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-semibold text-slate-900">
                                      {file.storeName}
                                    </span>
                                    <span aria-hidden="true" className="text-slate-300">·</span>
                                    <span className={file.status === 'success' ? 'text-emerald-700' : 'text-rose-600'}>
                                      {file.status === 'success' ? 'Success' : 'Failed'}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-500 font-mono tabular-nums flex items-center gap-1.5 flex-wrap">
                                    <span className="truncate max-w-[240px]">{file.fileName}</span>
                                    {file.status === 'success' ? (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span>{formatBytes(file.sizeBytes)}</span>
                                        <span aria-hidden="true">·</span>
                                        <span>
                                          {file.counts.products}p / {file.counts.sales}s / {file.counts.customers}c
                                        </span>
                                      </>
                                    ) : (
                                      file.errorMessage && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="text-rose-600">{file.errorMessage}</span>
                                        </>
                                      )
                                    )}
                                  </div>
                                </div>
                              </div>

                              {file.status === 'success' && (
                                <div className="flex items-center gap-1 shrink-0 pl-5 sm:pl-0">
                                  <button
                                    type="button"
                                    onClick={() => handleDownloadFile(file.backupId)}
                                    disabled={Boolean(busy)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-slate-700 hover:bg-white cursor-pointer disabled:opacity-50"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    <span>File</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmAction({
                                        kind: 'restore_shop',
                                        dateKey: folder.dateKey,
                                        storeId: file.storeId,
                                        storeName: file.storeName,
                                        fileName: file.fileName,
                                        counts: file.counts,
                                      })
                                    }
                                    disabled={Boolean(busy)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-blue-600 hover:bg-blue-50 font-semibold cursor-pointer disabled:opacity-50"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>Restore</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )
        )}

        {/* Shops View */}
        {tab === 'shops' && (
          loading && shops.length === 0 ? (
            <div className="p-5 space-y-3">
              {[1, 2, 3, 4].map((k) => (
                <div key={k} className="h-10 bg-slate-100 rounded-md animate-pulse" />
              ))}
            </div>
          ) : filteredShops.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">No shops found</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50/70 text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Shop</th>
                    <th className="py-2.5 px-4 font-semibold">Last Backup</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Files</th>
                    <th className="py-2.5 px-4 font-semibold">Status</th>
                    <th className="py-2.5 px-4 font-semibold">Auto</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredShops.map((s) => (
                    <tr key={s.storeId} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{s.storeName}</div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {s.ownerName} · {s.phone || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600">
                        <div>{formatTime(s.lastBackupAt)}</div>
                        {s.lastSizeBytes > 0 && (
                          <div className="text-[11px] text-slate-400">
                            {formatBytes(s.lastSizeBytes)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {s.backupsCount}
                      </td>
                      <td className="py-3 px-4 font-medium">
                        {s.lastBackupStatus === 'success' ? (
                          <span className="text-emerald-700">Success</span>
                        ) : s.lastBackupStatus === 'failed' ? (
                          <span className="text-rose-600 inline-flex items-center gap-1" title={s.lastError || ''}>
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Failed</span>
                          </span>
                        ) : (
                          <span className="text-slate-400">None</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={s.autoBackupEnabled}
                          onClick={() => handleToggleShopAuto(s)}
                          disabled={busy === `auto-${s.storeId}`}
                          className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer ${
                            s.autoBackupEnabled ? 'bg-blue-600' : 'bg-slate-200'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 mt-0.5 rounded-full bg-white shadow-xs transition-transform ${
                              s.autoBackupEnabled ? 'translate-x-4.5' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleBackupShop(s.storeId, s.storeName)}
                            disabled={Boolean(busy)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {busy === `run-${s.storeId}` ? (
                              <RefreshCw className="w-3 h-3 animate-spin" />
                            ) : (
                              <Database className="w-3 h-3" />
                            )}
                            <span>Backup</span>
                          </button>
                          {s.lastBackupId && (
                            <button
                              type="button"
                              onClick={() => handleDownloadFile(s.lastBackupId!)}
                              disabled={Boolean(busy)}
                              className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                              title="Download latest"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setShopFilter(s.storeId);
                              setTab('logs');
                            }}
                            className="px-2 py-1.5 rounded-md text-slate-600 hover:bg-slate-100 font-medium cursor-pointer"
                          >
                            Logs
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {/* Logs View */}
        {tab === 'logs' && (
          loading && logs.length === 0 ? (
            <div className="p-5 space-y-3">
              {[1, 2, 3, 4].map((k) => (
                <div key={k} className="h-10 bg-slate-100 rounded-md animate-pulse" />
              ))}
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">No backup logs found</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredLogs.map((l) => (
                <div
                  key={l._id}
                  className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-slate-50/60"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-slate-900">{l.storeName}</span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className={l.status === 'success' ? 'text-emerald-700 font-medium' : 'text-rose-600 font-medium'}>
                        {l.status === 'success' ? 'Success' : 'Failed'}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="text-slate-500">{l.trigger === 'auto' ? 'Auto' : 'Manual'}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5 flex items-center gap-1.5 flex-wrap">
                      <span>{formatTime(l.createdAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate max-w-[260px]">
                        {l.dateKey ? `${l.dateKey}/${l.fileName}` : l.fileName}
                      </span>
                      {l.status === 'success' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{formatBytes(l.sizeBytes)}</span>
                        </>
                      )}
                      {l.status === 'failed' && l.errorMessage && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-rose-600">{l.errorMessage}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {l.status === 'success' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDownloadFile(l._id)}
                          disabled={Boolean(busy)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ kind: 'restore_log', log: l })}
                          disabled={Boolean(busy)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-blue-600 hover:bg-blue-50 cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Restore</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteLog(l._id)}
                      disabled={Boolean(busy)}
                      className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )
        )}
      </div>

      {/* Confirm Modal */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-sm p-5 space-y-4 shadow-lg">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-sm font-bold text-slate-900">
                {confirmAction.kind === 'restore_all'
                  ? `Restore All (${confirmAction.dateKey})?`
                  : confirmAction.kind === 'delete_folder'
                  ? `Delete Folder (${confirmAction.dateKey})?`
                  : confirmAction.kind === 'restore_upload'
                  ? confirmAction.isSystemBundle
                    ? 'Restore System Bundle?'
                    : 'Restore Uploaded File?'
                  : confirmAction.kind === 'restore_shop'
                  ? `Restore ${confirmAction.storeName}?`
                  : `Restore ${confirmAction.log.storeName}?`}
              </h3>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                disabled={busy === 'confirm'}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-slate-600 space-y-2">
              {confirmAction.kind === 'restore_all' && (
                <>
                  <p className="font-mono tabular-nums text-slate-900">
                    {confirmAction.shopsCount} shops · {confirmAction.dateKey}
                  </p>
                  <p className="text-rose-600">
                    সব দোকানের বর্তমান ডেটা এই তারিখের ব্যাকআপ দিয়ে প্রতিস্থাপন হবে।
                  </p>
                </>
              )}

              {confirmAction.kind === 'restore_shop' && (
                <>
                  <p className="font-mono tabular-nums text-slate-900 truncate">
                    {confirmAction.dateKey}/{confirmAction.fileName}
                  </p>
                  {confirmAction.counts && (
                    <p className="font-mono tabular-nums text-[11px] text-slate-500">
                      {confirmAction.counts.products} পণ্য · {confirmAction.counts.sales} সেলস · {confirmAction.counts.customers} বাকি
                    </p>
                  )}
                  <p className="text-rose-600">
                    বর্তমান ডেটা এই ব্যাকআপ দিয়ে প্রতিস্থাপন হবে।
                  </p>
                </>
              )}

              {confirmAction.kind === 'restore_log' && (
                <>
                  <p className="font-mono tabular-nums text-slate-900 truncate">
                    {confirmAction.log.fileName}
                  </p>
                  <p className="font-mono tabular-nums text-[11px] text-slate-500">
                    {formatTime(confirmAction.log.createdAt)} · {confirmAction.log.counts?.products ?? 0} পণ্য · {confirmAction.log.counts?.sales ?? 0} সেলস
                  </p>
                  <p className="text-rose-600">
                    বর্তমান ডেটা এই ব্যাকআপ দিয়ে প্রতিস্থাপন হবে।
                  </p>
                </>
              )}

              {confirmAction.kind === 'delete_folder' && (
                <p className="text-rose-600">
                  {confirmAction.dateKey} ফোল্ডার ({confirmAction.shopsCount} shops) স্থায়ীভাবে ডিলিট হবে।
                </p>
              )}

              {confirmAction.kind === 'restore_upload' && (
                <>
                  <p className="font-mono tabular-nums text-slate-900 truncate">
                    {confirmAction.fileName}
                  </p>
                  {confirmAction.isSystemBundle ? (
                    <p className="text-slate-600 font-mono tabular-nums">
                      System bundle · {confirmAction.bundleShopsCount} shops
                    </p>
                  ) : (
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-slate-500 block">
                        Target Shop
                      </label>
                      <select
                        value={uploadTargetStoreId}
                        onChange={(e) => setUploadTargetStoreId(e.target.value)}
                        className="w-full px-2.5 py-2 border border-slate-200 rounded-lg text-xs text-slate-800 bg-white"
                      >
                        {shops.map((s) => (
                          <option key={s.storeId} value={s.storeId}>
                            {s.storeName}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <p className="text-rose-600">
                    বর্তমান ডেটা এই ফাইল দিয়ে প্রতিস্থাপন হবে।
                  </p>
                </>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                disabled={busy === 'confirm'}
                className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteConfirm}
                disabled={
                  busy === 'confirm' ||
                  (confirmAction.kind === 'restore_upload' && !confirmAction.isSystemBundle && !uploadTargetStoreId)
                }
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                  confirmAction.kind === 'delete_folder'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {busy === 'confirm' && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {confirmAction.kind === 'delete_folder' ? 'Delete' : 'Confirm Restore'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
