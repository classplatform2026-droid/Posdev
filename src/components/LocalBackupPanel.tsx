import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  Cloud,
  HardDrive,
  Download,
  RotateCcw,
  Upload,
  Trash2,
  FolderOpen,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  X,
  ShieldCheck,
  FolderX,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { api } from '../services/api';
import { subscribeToRealtimeEvent } from '../services/socket';
import {
  BackupFormatSelection,
  LocalBackupState,
  downloadBackupFiles,
  getLocalBackupState,
  pickBackupFolderAndSave,
  reauthorizeBackupFolder,
  disconnectBackupFolder,
  runLocalBackup,
  setAutoBackupEnabled,
  setAutoBackupIntervalMinutes,
  setBackupFormats,
  getSingleAutoBackupFileName,
  subscribeToLocalBackupChanges,
} from '../services/localBackup';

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

interface CloudBackupItem {
  _id: string;
  fileName: string;
  trigger: 'manual' | 'auto';
  source: 'owner' | 'admin' | 'system';
  status: 'success' | 'failed';
  sizeBytes: number;
  counts?: {
    categories: number;
    products: number;
    sales: number;
    customers: number;
  };
  errorMessage?: string | null;
  createdAt: string;
}

type RestoreTarget =
  | { kind: 'cloud'; backup: CloudBackupItem }
  | { kind: 'file'; fileName: string; payload: any; counts: { products: number; sales: number; customers: number } };

export const LocalBackupPanel: React.FC = () => {
  const {
    products,
    sales,
    customers,
    isOnline,
    currentUser,
    getBackupSnapshot,
    refreshAllData,
  } = usePos();

  const canMutate =
    currentUser?.role === 'Owner' ||
    currentUser?.role === 'Admin' ||
    currentUser?.role === 'SuperAdmin';

  const [target, setTarget] = useState<'cloud' | 'local'>('cloud');
  const [localState, setLocalState] = useState<LocalBackupState | null>(null);
  const [cloudBackups, setCloudBackups] = useState<CloudBackupItem[]>([]);
  const [cloudLoading, setCloudLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<RestoreTarget | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadLocal = useCallback(async () => {
    const snap = getBackupSnapshot();
    setLocalState(await getLocalBackupState(snap.scope));
  }, [getBackupSnapshot]);

  const loadCloud = useCallback(async () => {
    try {
      setCloudLoading(true);
      const res = await api.getBackups(30);
      setCloudBackups(Array.isArray(res?.backups) ? res.backups : []);
    } catch {
      setCloudBackups([]);
    } finally {
      setCloudLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLocal();
    loadCloud();
    const onFocus = () => {
      loadLocal();
    };
    window.addEventListener('focus', onFocus);
    const unsubLocal = subscribeToLocalBackupChanges(loadLocal);
    const unsubBackup = subscribeToRealtimeEvent('BACKUP_UPDATED', loadCloud);
    const unsubFail = subscribeToRealtimeEvent('BACKUP_FAILED', loadCloud);
    return () => {
      window.removeEventListener('focus', onFocus);
      unsubLocal();
      unsubBackup();
      unsubFail();
    };
  }, [loadLocal, loadCloud]);

  const notify = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 3500);
  };

  const handleCreateBackup = async () => {
    if (busy) return;
    if (target === 'cloud') {
      setBusy('create');
      try {
        await api.createBackup();
        await loadCloud();
        notify('ok', 'Backup created');
      } catch (err: any) {
        notify('err', err?.message || 'Backup failed');
      } finally {
        setBusy(null);
      }
      return;
    }

    setBusy('create');
    try {
      const snap = getBackupSnapshot();
      if (localState?.permissionState === 'connected') {
        const res = await runLocalBackup({
          trigger: 'manual',
          snapshot: snap,
          allowDownloadFallback: true,
        });
        notify(res.ok ? 'ok' : 'err', res.ok ? 'Saved to folder' : res.message || 'Failed');
      } else {
        const res = await downloadBackupFiles({
          snapshot: snap,
          formats: localState?.config.backupFormats,
        });
        notify(res.ok ? 'ok' : 'err', res.ok ? 'Downloaded' : res.message);
      }
      await loadLocal();
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadCloud = async (b: CloudBackupItem) => {
    if (busy) return;
    setBusy(`dl-${b._id}`);
    try {
      const { blob, fileName } = await api.downloadBackupBlob(b._id, false);
      triggerDownload(blob, fileName);
      notify('ok', 'Downloaded');
    } catch (err: any) {
      notify('err', err?.message || 'Download failed');
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteCloud = async (b: CloudBackupItem) => {
    if (busy) return;
    setBusy(`del-${b._id}`);
    try {
      await api.deleteBackup(b._id);
      await loadCloud();
      notify('ok', 'Deleted');
    } catch (err: any) {
      notify('err', err?.message || 'Delete failed');
    } finally {
      setBusy(null);
    }
  };

  const handlePickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const dataNode = parsed?.data && typeof parsed.data === 'object' ? parsed.data : parsed;
      setRestoreTarget({
        kind: 'file',
        fileName: file.name,
        payload: parsed,
        counts: {
          products: Array.isArray(dataNode?.products) ? dataNode.products.length : 0,
          sales: Array.isArray(dataNode?.sales) ? dataNode.sales.length : 0,
          customers: Array.isArray(dataNode?.customers) ? dataNode.customers.length : 0,
        },
      });
    } catch {
      notify('err', 'Invalid JSON file');
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget || busy) return;
    setBusy('restore');
    try {
      if (restoreTarget.kind === 'cloud') {
        await api.restoreBackup(restoreTarget.backup._id);
      } else {
        await api.restoreBackupFromFile(restoreTarget.payload);
      }
      setRestoreTarget(null);
      await Promise.all([refreshAllData(), loadCloud()]);
      notify('ok', 'Restored');
    } catch (err: any) {
      notify('err', err?.message || 'Restore failed');
    } finally {
      setBusy(null);
    }
  };

  const handlePickFolder = async () => {
    setBusy('folder');
    try {
      const snap = getBackupSnapshot();
      const res = await pickBackupFolderAndSave(snap);
      notify(res.ok ? 'ok' : 'err', res.ok ? `Folder: ${res.folderName}` : res.message);
      await loadLocal();
    } finally {
      setBusy(null);
    }
  };

  const handleReauth = async () => {
    setBusy('folder');
    try {
      const snap = getBackupSnapshot();
      const res = await reauthorizeBackupFolder(snap);
      notify(res.ok ? 'ok' : 'err', res.ok ? 'Folder connected' : res.message);
      await loadLocal();
    } finally {
      setBusy(null);
    }
  };

  const handleDisconnectFolder = async () => {
    const snap = getBackupSnapshot();
    await disconnectBackupFolder(snap.scope);
    await loadLocal();
  };

  const handleToggleFormat = (key: keyof BackupFormatSelection) => {
    const cur = localState?.config.backupFormats || { json: true, excel: false };
    const next: BackupFormatSelection = { ...cur, [key]: !cur[key] };
    if (!next.json && !next.excel) return;
    const snap = getBackupSnapshot();
    setBackupFormats(next, snap.scope);
    loadLocal();
  };

  const handleToggleAutoLocal = () => {
    const snap = getBackupSnapshot();
    setAutoBackupEnabled(!(localState?.config.autoBackupEnabled ?? true), snap.scope);
    loadLocal();
  };

  const handleChangeAutoInterval = (minutes: number) => {
    const snap = getBackupSnapshot();
    setAutoBackupIntervalMinutes(minutes, snap.scope);
    loadLocal();
  };

  const activeFormats = localState?.config.backupFormats || { json: true, excel: false };
  const autoIntervalMinutes = localState?.config.autoBackupIntervalMinutes || 15;
  const singleAutoFile = getSingleAutoBackupFileName();
  const perm = localState?.permissionState ?? 'not_configured';
  const localLogs = localState?.config.recentLogs || [];

  return (
    <div className="bg-white rounded-xl border border-slate-200/80 divide-y divide-slate-100">
      {/* Header */}
      <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-slate-900 tracking-tight">
            Backup & Restore
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
            {products.length} পণ্য · {sales.length} সেলস · {customers.length} বাকি
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {canMutate && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handlePickFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={Boolean(busy)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Restore</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleCreateBackup}
            disabled={Boolean(busy) || (target === 'cloud' && !isOnline)}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {busy === 'create' ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : target === 'cloud' ? (
              <Cloud className="w-3.5 h-3.5" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>Create Backup</span>
          </button>
        </div>
      </div>

      {/* Inline Toast */}
      {toast && (
        <div
          className={`px-5 py-2.5 text-xs font-medium flex items-center gap-2 ${
            toast.type === 'ok'
              ? 'bg-emerald-50/70 text-emerald-800'
              : 'bg-rose-50/70 text-rose-800'
          }`}
        >
          {toast.type === 'ok' ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Destination Switch & Compact Options */}
      <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTarget('cloud')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              target === 'cloud'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Cloud className="w-3.5 h-3.5" />
            <span>Cloud</span>
          </button>
          <button
            type="button"
            onClick={() => setTarget('local')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              target === 'local'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <HardDrive className="w-3.5 h-3.5" />
            <span>Local</span>
          </button>
        </div>

        {target === 'local' ? (
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={activeFormats.json}
                onChange={() => handleToggleFormat('json')}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
              />
              <span className="font-medium">JSON</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={activeFormats.excel}
                onChange={() => handleToggleFormat('excel')}
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 cursor-pointer"
              />
              <span className="font-medium">Excel</span>
            </label>

            {perm === 'needs_permission' ? (
              <div className="inline-flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleReauth}
                  disabled={Boolean(busy)}
                  className="inline-flex items-center gap-1 text-amber-700 font-semibold hover:underline cursor-pointer whitespace-nowrap"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Allow Folder</span>
                </button>
                <button
                  type="button"
                  onClick={handleDisconnectFolder}
                  className="text-slate-400 hover:text-rose-600 cursor-pointer"
                  title="Disconnect"
                >
                  <FolderX className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : localState?.supported && perm !== 'iframe_blocked' ? (
              <div className="inline-flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePickFolder}
                  disabled={Boolean(busy)}
                  className="inline-flex items-center gap-1 text-slate-700 font-medium hover:text-blue-600 cursor-pointer whitespace-nowrap"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>{localState?.folderName || 'Select Folder'}</span>
                </button>
                {localState?.folderName && (
                  <button
                    type="button"
                    onClick={handleDisconnectFolder}
                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    title="Disconnect"
                  >
                    <FolderX className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ) : null}

            <div className="inline-flex items-center gap-2">
              <span className="text-slate-500">Auto</span>
              <button
                type="button"
                role="switch"
                aria-checked={localState?.config.autoBackupEnabled ?? true}
                onClick={handleToggleAutoLocal}
                className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer ${
                  localState?.config.autoBackupEnabled ?? true ? 'bg-blue-600' : 'bg-slate-200'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 mt-0.5 rounded-full bg-white shadow-xs transition-transform ${
                    localState?.config.autoBackupEnabled ?? true ? 'translate-x-4.5' : 'translate-x-0.5'
                  }`}
                />
              </button>
              <select
                value={autoIntervalMinutes}
                onChange={(e) => handleChangeAutoInterval(Number(e.target.value))}
                disabled={!(localState?.config.autoBackupEnabled ?? true)}
                className="bg-transparent border border-slate-200 rounded-md px-1.5 py-0.5 text-[11px] font-mono text-slate-700 focus:outline-none cursor-pointer disabled:opacity-40"
                title="Auto backup interval"
              >
                <option value={5}>5m</option>
                <option value={15}>15m</option>
                <option value={30}>30m</option>
                <option value={60}>1h</option>
                <option value={360}>6h</option>
                <option value={1440}>24h</option>
              </select>
            </div>
            <span className="text-[11px] font-mono text-slate-400">
              {singleAutoFile}
            </span>
          </div>
        ) : (
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {isOnline ? `${cloudBackups.filter((b) => b.status === 'success').length} saved` : 'Offline'}
          </div>
        )}
      </div>

      {target === 'local' && perm === 'needs_permission' && (
        <div className="px-5 py-2 text-[11px] text-amber-700 bg-amber-50/60">
          Chrome-এ একবার &ldquo;Allow on every visit&rdquo; সিলেক্ট করলে আর বারবার অনুমতি চাইবে না। Cloud ব্যাকআপ অনুমতি ছাড়াই চলে।
        </div>
      )}

      {/* History */}
      <div>
        <div className="px-5 py-3 flex items-center justify-between bg-slate-50/50 border-b border-slate-100">
          <span className="text-xs font-semibold text-slate-700">History</span>
          {target === 'cloud' && (
            <button
              type="button"
              onClick={loadCloud}
              disabled={cloudLoading}
              className="text-slate-400 hover:text-slate-700 cursor-pointer disabled:opacity-50"
              title="Refresh"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${cloudLoading ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>

        {target === 'cloud' ? (
          cloudLoading && cloudBackups.length === 0 ? (
            <div className="p-5 space-y-3">
              {[1, 2, 3].map((k) => (
                <div key={k} className="h-9 bg-slate-100 rounded-md animate-pulse" />
              ))}
            </div>
          ) : cloudBackups.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No backups yet
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {cloudBackups.map((b) => (
                <div
                  key={b._id}
                  className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-slate-50/60 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-mono tabular-nums text-slate-900 font-medium">
                      <span className="truncate">{b.fileName}</span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className={b.status === 'success' ? 'text-emerald-700' : 'text-rose-600'}>
                        {b.status === 'success' ? 'Success' : 'Failed'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums flex items-center gap-1.5 flex-wrap">
                      <span>{formatTime(b.createdAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{b.trigger === 'auto' ? 'Auto' : 'Manual'}</span>
                      {b.status === 'success' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{formatBytes(b.sizeBytes)}</span>
                        </>
                      )}
                      {b.status === 'failed' && b.errorMessage && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-rose-600 truncate max-w-[260px]">{b.errorMessage}</span>
                        </>
                      )}
                    </div>
                  </div>

                  {b.status === 'success' && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleDownloadCloud(b)}
                        disabled={Boolean(busy)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                        title="Download"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download</span>
                      </button>
                      {canMutate && (
                        <>
                          <button
                            type="button"
                            onClick={() => setRestoreTarget({ kind: 'cloud', backup: b })}
                            disabled={Boolean(busy)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-blue-600 hover:bg-blue-50 cursor-pointer disabled:opacity-50"
                            title="Restore"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Restore</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCloud(b)}
                            disabled={Boolean(busy)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )
        ) : localLogs.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">
            No local backups yet
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {localLogs.map((entry) => (
              <div
                key={entry.id}
                className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-mono tabular-nums text-slate-900 font-medium truncate">
                    {entry.files.join(', ')}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                    {formatTime(entry.at)} · {entry.trigger === 'auto' ? 'Auto' : 'Manual'} · {entry.mode === 'folder' ? 'Folder' : 'Download'}
                  </div>
                </div>
                <span className="font-mono tabular-nums text-slate-700 shrink-0">
                  {formatBytes(entry.sizeBytes)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Restore Confirmation Modal */}
      {restoreTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-sm p-5 space-y-4 shadow-lg">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-sm font-bold text-slate-900">Restore Backup?</h3>
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                disabled={busy === 'restore'}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-slate-600 space-y-1.5">
              <p className="font-mono tabular-nums text-slate-900 truncate">
                {restoreTarget.kind === 'cloud'
                  ? restoreTarget.backup.fileName
                  : restoreTarget.fileName}
              </p>
              <p className="font-mono tabular-nums text-[11px] text-slate-500">
                {restoreTarget.kind === 'cloud'
                  ? `${restoreTarget.backup.counts?.products ?? 0} পণ্য · ${restoreTarget.backup.counts?.sales ?? 0} সেলস · ${restoreTarget.backup.counts?.customers ?? 0} বাকি`
                  : `${restoreTarget.counts.products} পণ্য · ${restoreTarget.counts.sales} সেলস · ${restoreTarget.counts.customers} বাকি`}
              </p>
              <p className="text-rose-600 pt-1">
                বর্তমান ডেটা এই ব্যাকআপ দিয়ে প্রতিস্থাপন হবে।
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                disabled={busy === 'restore'}
                className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmRestore}
                disabled={busy === 'restore'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busy === 'restore' && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>Confirm Restore</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
