import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Database,
  RefreshCw,
  Download,
  RotateCcw,
  Trash2,
  Play,
  AlertTriangle,
  X,
} from 'lucide-react';
import { api, invalidateClientCache } from '../../services/api';
import { subscribeToRealtimeEvent } from '../../services/socket';

interface AdminBackupsScreenProps {
  searchQuery?: string;
  onShowToast?: (msg: string, type?: 'success' | 'danger') => void;
  onAlertsChanged?: () => void;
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
  storeId: string;
  storeName: string;
  trigger: 'manual' | 'auto';
  source: 'owner' | 'admin' | 'system';
  status: 'success' | 'failed';
  createdByName: string;
  fileName: string;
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
  const [tab, setTab] = useState<'shops' | 'logs'>('shops');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [shopFilter, setShopFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'failed'>('all');
  const [triggerFilter, setTriggerFilter] = useState<'all' | 'manual' | 'auto'>('all');
  const [settings, setSettings] = useState<{
    globalAutoBackupEnabled: boolean;
    intervalHours: number;
    retentionCountPerShop: number;
    lastAutoRunAt: string | null;
  }>({
    globalAutoBackupEnabled: true,
    intervalHours: 24,
    retentionCountPerShop: 15,
    lastAutoRunAt: null,
  });
  const [summary, setSummary] = useState({
    totalShops: 0,
    shopsCoveredCount: 0,
    totalBackups: 0,
    failedCount: 0,
    totalSizeBytes: 0,
    lastBackupAt: null as string | null,
  });
  const [shops, setShops] = useState<ShopBackupRow[]>([]);
  const [logs, setLogs] = useState<BackupLogRow[]>([]);
  const [restoreRow, setRestoreRow] = useState<BackupLogRow | null>(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.getAdminBackups({
        storeId: shopFilter,
        status: statusFilter,
        trigger: triggerFilter,
        limit: 120,
      });
      if (!res) return;
      if (res.settings) setSettings(res.settings);
      if (res.summary) setSummary(res.summary);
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
    const refresh = () => {
      invalidateClientCache('/api/admin/backups');
      loadData();
      onAlertsChanged?.();
    };
    const u1 = subscribeToRealtimeEvent('BACKUP_UPDATED', refresh);
    const u2 = subscribeToRealtimeEvent('BACKUP_FAILED', refresh);
    return () => {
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

  const handleBackupAll = async () => {
    if (busy) return;
    setBusy('all');
    try {
      const res = await api.adminRunBackup({ all: true });
      const sum = res?.summary;
      onShowToast?.(
        sum ? `Backed up ${sum.succeeded}/${sum.total} shops` : 'Backups completed',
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
      await api.adminRunBackup({ storeId });
      onShowToast?.(`Backed up ${storeName}`, 'success');
      await loadData();
      onAlertsChanged?.();
    } catch (err: any) {
      onShowToast?.(err?.message || 'Backup failed.', 'danger');
    } finally {
      setBusy(null);
    }
  };

  const handleDownload = async (backupId: string) => {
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

  const handleConfirmRestore = async () => {
    if (!restoreRow || busy) return;
    setBusy('restore');
    try {
      await api.adminRestoreBackup(restoreRow._id);
      setRestoreRow(null);
      onShowToast?.(`Restored ${restoreRow.storeName}`, 'success');
      await loadData();
    } catch (err: any) {
      onShowToast?.(err?.message || 'Restore failed.', 'danger');
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async (id: string) => {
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

        <div className="flex flex-wrap items-center gap-2.5">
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
              title="Backup interval"
            >
              <option value={6}>6h</option>
              <option value={12}>12h</option>
              <option value={24}>24h</option>
              <option value={48}>48h</option>
            </select>
          </div>

          <button
            type="button"
            onClick={handleBackupAll}
            disabled={Boolean(busy)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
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
          <span className="text-xs text-slate-500 font-medium">Total Backups</span>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {summary.totalBackups}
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

      {/* Main Panel */}
      <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden">
        {/* Toolbar */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setTab('shops')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                tab === 'shops' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Shops
            </button>
            <button
              type="button"
              onClick={() => setTab('logs')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                tab === 'logs' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              History & Logs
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

        {/* Shops View */}
        {tab === 'shops' ? (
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
                    <th className="py-2.5 px-4 font-semibold text-right">Count</th>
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
                              onClick={() => handleDownload(s.lastBackupId!)}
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
        ) : (
          /* Logs View */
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
                      <span className="truncate max-w-[260px]">{l.fileName}</span>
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
                          onClick={() => handleDownload(l._id)}
                          disabled={Boolean(busy)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setRestoreRow(l)}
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
                      onClick={() => handleDelete(l._id)}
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

      {/* Restore Confirmation Modal */}
      {restoreRow && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-sm p-5 space-y-4 shadow-lg">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-sm font-bold text-slate-900">Restore {restoreRow.storeName}?</h3>
              <button
                type="button"
                onClick={() => setRestoreRow(null)}
                disabled={busy === 'restore'}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-600 space-y-1.5">
              <p className="font-mono tabular-nums text-slate-900 truncate">{restoreRow.fileName}</p>
              <p className="font-mono tabular-nums text-[11px] text-slate-500">
                {formatTime(restoreRow.createdAt)} · {restoreRow.counts?.products ?? 0} পণ্য · {restoreRow.counts?.sales ?? 0} সেলস
              </p>
              <p className="text-rose-600 pt-1">
                বর্তমান ডেটা এই ব্যাকআপ দিয়ে প্রতিস্থাপন হবে।
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRestoreRow(null)}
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
