import React, { useEffect, useState, useCallback } from 'react';
import {
  FolderOpen,
  Download,
  HardDrive,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  RefreshCw,
  FolderX,
  FileJson,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import {
  LocalBackupState,
  getBackupFileNames,
  getLocalBackupState,
  pickBackupFolderAndSave,
  reauthorizeBackupFolder,
  disconnectBackupFolder,
  runLocalBackup,
  setAutoBackupEnabled,
  subscribeToLocalBackupChanges,
} from '../services/localBackup';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return 'এখনো নেওয়া হয়নি';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return String(iso);
  }
}

export const LocalBackupPanel: React.FC = () => {
  const {
    products,
    sales,
    customers,
    categories,
    pendingOfflineCount,
    isOnline,
    getBackupSnapshot,
  } = usePos();

  const [backupState, setBackupState] = useState<LocalBackupState | null>(null);
  const [busyAction, setBusyAction] = useState<'pick' | 'manual' | 'reauth' | 'disconnect' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  const loadState = useCallback(async () => {
    const snap = getBackupSnapshot();
    const state = await getLocalBackupState(snap.scope);
    setBackupState(state);
  }, [getBackupSnapshot]);

  useEffect(() => {
    loadState();
    const unsub = subscribeToLocalBackupChanges(() => {
      loadState();
    });
    return unsub;
  }, [loadState]);

  const handlePickFolder = async () => {
    setFeedback(null);
    setBusyAction('pick');
    try {
      const snap = getBackupSnapshot();
      const res = await pickBackupFolderAndSave(snap);
      setFeedback({
        type: res.ok ? 'success' : res.iframeBlocked ? 'info' : 'error',
        message: res.message,
      });
    } finally {
      setBusyAction(null);
      await loadState();
    }
  };

  const handleReauthorize = async () => {
    setFeedback(null);
    setBusyAction('reauth');
    try {
      const snap = getBackupSnapshot();
      const res = await reauthorizeBackupFolder(snap);
      setFeedback({
        type: res.ok ? 'success' : 'error',
        message: res.message,
      });
    } finally {
      setBusyAction(null);
      await loadState();
    }
  };

  const handleManualBackup = async () => {
    setFeedback(null);
    setBusyAction('manual');
    try {
      const snap = getBackupSnapshot();
      const res = await runLocalBackup({
        trigger: 'manual',
        snapshot: snap,
        allowDownloadFallback: true,
      });
      setFeedback({
        type: res.ok ? 'success' : 'error',
        message: res.message || (res.ok ? 'ব্যাকআপ সম্পন্ন হয়েছে' : 'ব্যাকআপ করা যায়নি'),
      });
    } finally {
      setBusyAction(null);
      await loadState();
    }
  };

  const handleDisconnect = async () => {
    setFeedback(null);
    setBusyAction('disconnect');
    try {
      const snap = getBackupSnapshot();
      await disconnectBackupFolder(snap.scope);
      setFeedback({
        type: 'info',
        message: 'নির্বাচিত ফোল্ডারের সংযোগ বিচ্ছিন্ন করা হয়েছে',
      });
    } finally {
      setBusyAction(null);
      await loadState();
    }
  };

  const handleToggleAuto = (nextVal: boolean) => {
    const snap = getBackupSnapshot();
    setAutoBackupEnabled(nextVal, snap.scope);
    setFeedback({
      type: 'info',
      message: nextVal
        ? 'অটোমেটিক ব্যাকআপ চালু করা হয়েছে'
        : 'অটোমেটিক ব্যাকআপ বন্ধ রাখা হয়েছে (ম্যানুয়াল ব্যাকআপ সচল)',
    });
  };

  const { datedFile, latestFile } = getBackupFileNames();
  const perm = backupState?.permissionState ?? 'not_configured';
  const cfg = backupState?.config;
  const folderName = backupState?.folderName;
  const isBusy = busyAction !== null || Boolean(backupState?.isBackingUp);

  const statusText =
    perm === 'connected'
      ? 'ফোল্ডার সংযুক্ত ও সক্রিয়'
      : perm === 'needs_permission'
      ? 'পুনরায় অনুমোদন প্রয়োজন'
      : perm === 'iframe_blocked'
      ? 'ডাউনলোড মোড (প্রিভিউ সীমাবদ্ধতা)'
      : perm === 'unsupported'
      ? 'ডাউনলোড মোড (ব্রাউজার সরাসরি ফোল্ডার সমর্থন করে না)'
      : 'কোনো ফোল্ডার নির্বাচিত নয়';

  const statusColorClass =
    perm === 'connected'
      ? 'text-emerald-700'
      : perm === 'needs_permission'
      ? 'text-amber-700'
      : perm === 'iframe_blocked' || perm === 'unsupported'
      ? 'text-slate-600'
      : 'text-slate-500';

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-bold text-slate-900">
            লোকাল ফোল্ডার ব্যাকআপ
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
            <span>কম্পিউটারের নির্দিষ্ট ফোল্ডারে পূর্ণাঙ্গ ডেটা ব্যাকআপ রাখুন</span>
            <span aria-hidden="true">·</span>
            <span>{isOnline ? 'অনলাইন ও অফলাইনে সচল' : 'অফলাইন মোডেও সচল'}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={handleManualBackup}
          disabled={isBusy}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          {busyAction === 'manual' || backupState?.isBackingUp ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          ) : perm === 'connected' ? (
            <HardDrive className="w-3.5 h-3.5" />
          ) : (
            <Download className="w-3.5 h-3.5" />
          )}
          <span>
            {busyAction === 'manual'
              ? 'ব্যাকআপ হচ্ছে...'
              : perm === 'connected'
              ? 'এখনই ব্যাকআপ নিন'
              : 'এখনই ব্যাকআপ সেভ/ডাউনলোড'}
          </span>
        </button>
      </div>

      {/* Inline Action Feedback */}
      {(feedback || cfg?.lastBackupError) && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs flex items-start gap-2.5 ${
            feedback?.type === 'error' || (!feedback && cfg?.lastBackupError)
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : feedback?.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          {feedback?.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                feedback?.type === 'error' || (!feedback && cfg?.lastBackupError)
                  ? 'text-rose-600'
                  : 'text-slate-500'
              }`}
            />
          )}
          <span className="leading-relaxed">
            {feedback?.message || cfg?.lastBackupError}
          </span>
        </div>
      )}

      {/* Section 1: Selected Folder & Permission Controls */}
      <div className="pt-5 border-t border-slate-100 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <span className="text-xs font-semibold text-slate-700 block">
              নির্বাচিত ব্যাকআপ ফোল্ডার
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              <FolderOpen
                className={`w-4 h-4 shrink-0 ${
                  perm === 'connected' ? 'text-blue-600' : 'text-slate-400'
                }`}
              />
              <span className="text-sm font-bold text-slate-900 truncate">
                {folderName || 'কোনো ফোল্ডার নির্বাচিত নেই'}
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className={`text-xs font-semibold ${statusColorClass}`}>
                {statusText}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {perm === 'needs_permission' && (
              <button
                type="button"
                onClick={handleReauthorize}
                disabled={isBusy}
                className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>ফোল্ডার অনুমোদন দিন</span>
              </button>
            )}

            {backupState?.supported && perm !== 'iframe_blocked' && (
              <button
                type="button"
                onClick={handlePickFolder}
                disabled={isBusy}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                  perm === 'not_configured'
                    ? 'bg-slate-900 hover:bg-slate-800 text-white'
                    : 'bg-white hover:bg-slate-50 border border-slate-200 text-slate-700'
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>{folderName ? 'ফোল্ডার পরিবর্তন' : 'ফোল্ডার নির্বাচন করুন'}</span>
              </button>
            )}

            {folderName && (
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={isBusy}
                className="px-3 py-2 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-600 hover:text-rose-600 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
                title="ফোল্ডার সংযোগ বিচ্ছিন্ন করুন"
              >
                <FolderX className="w-3.5 h-3.5" />
                <span>বিচ্ছিন্ন</span>
              </button>
            )}
          </div>
        </div>

        {(perm === 'unsupported' || perm === 'iframe_blocked') && (
          <p className="text-xs text-slate-500 leading-relaxed">
            {perm === 'iframe_blocked'
              ? 'এমবেডেড প্রিভিউ ফ্রেমের ভেতর ব্রাউজার সরাসরি কম্পিউটারের ফোল্ডারে অটো-রাইট অনুমোদন দেয় না। মূল ব্রাউজার ট্যাব বা ইনস্টল করা Desktop অ্যাপ থেকে ফোল্ডার সেট করতে পারবেন; তবে এখানেও "এখনই ব্যাকআপ সেভ/ডাউনলোড" বাটনে ক্লিক করে অফলাইনেই পূর্ণাঙ্গ ব্যাকআপ ফাইল নামিয়ে নিতে পারবেন।'
              : 'এই ব্রাউজারে নির্দিষ্ট ফোল্ডারে অটো-রাইট সুবিধা উপলব্ধ নয়। অটো-ফোল্ডার ব্যাকআপের জন্য Chrome বা Edge ব্যবহার করুন, অথবা ওপরের বাটন থেকে সরাসরি ম্যানুয়াল ব্যাকআপ ফাইল ডাউনলোড করুন।'}
          </p>
        )}

        {perm === 'needs_permission' && (
          <p className="text-xs text-amber-700 leading-relaxed">
            ব্রাউজার নতুন করে খোলার পর নিরাপত্তার জন্য "{folderName}" ফোল্ডারে লেখার অনুমতি একবার পুনরায় নিশ্চিত করতে হয়। ওপরে "ফোল্ডার অনুমোদন দিন" বাটনে ক্লিক করলেই অটো-ব্যাকআপ আবার চালু হয়ে যাবে।
          </p>
        )}
      </div>

      {/* Section 2: Auto-Backup Toggle & Backup Scope */}
      <div className="pt-5 border-t border-slate-100 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-xs sm:text-sm font-bold text-slate-900">
              অটোমেটিক ব্যাকআপ (বিক্রি ও পরিবর্তনের পর)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              নতুন বিক্রি, রিফান্ড/এক্সচেঞ্জ, পণ্য বা বাকি খাতা আপডেটের পর স্বয়ংক্রিয়ভাবে ফোল্ডারে সেভ হবে
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={cfg?.autoBackupEnabled ?? true}
            onClick={() => handleToggleAuto(!(cfg?.autoBackupEnabled ?? true))}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/30 ${
              cfg?.autoBackupEnabled ?? true ? 'bg-blue-600' : 'bg-slate-200'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                cfg?.autoBackupEnabled ?? true ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-100 pt-2">
          <div className="pb-4 md:pb-0 md:pr-6 space-y-1.5">
            <span className="text-[11px] font-semibold text-slate-500 block">
              ফোল্ডারে যেভাবে ফাইল সেভ হবে
            </span>
            <div className="space-y-1 text-xs text-slate-700">
              <div className="flex items-center gap-2">
                <FileJson className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span className="font-mono tabular-nums truncate">{datedFile}</span>
                <span className="text-[11px] text-slate-400 shrink-0">(তারিখ অনুযায়ী)</span>
              </div>
              <div className="flex items-center gap-2">
                <FileJson className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="font-mono tabular-nums truncate">{latestFile}</span>
                <span className="text-[11px] text-slate-400 shrink-0">(সর্বশেষ কপি)</span>
              </div>
            </div>
          </div>

          <div className="pt-4 md:pt-0 md:pl-6 space-y-1.5">
            <span className="text-[11px] font-semibold text-slate-500 block">
              বর্তমান ব্যাকআপের অন্তর্ভুক্ত ডেটা
            </span>
            <p className="text-xs text-slate-700 font-mono tabular-nums leading-relaxed">
              পণ্য {products.length} · সেলস {sales.length} · বাকি খাতা {customers.length} · ক্যাটাগরি {categories.length}
              {pendingOfflineCount > 0 ? ` · অফলাইন কিউ ${pendingOfflineCount}` : ''}
            </p>
            <p className="text-[11px] text-slate-400">
              দোকানের তথ্য, প্রিন্টার ও ভ্যাট সেটিংসসহ সম্পূর্ণ JSON স্ন্যাপশট
            </p>
          </div>
        </div>
      </div>

      {/* Section 3: Last Backup & Recent Logs */}
      <div className="pt-5 border-t border-slate-100 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="text-xs sm:text-sm font-bold text-slate-900">
            সাম্প্রতিক ব্যাকআপ লগ
          </h3>
          <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono tabular-nums flex-wrap">
            <span>সর্বশেষ: {formatDateTime(cfg?.lastBackupAt)}</span>
            {cfg?.lastBackupStats && (
              <>
                <span aria-hidden="true">·</span>
                <span>{formatBytes(cfg.lastBackupStats.fileSizeBytes)}</span>
              </>
            )}
          </div>
        </div>

        {!cfg?.recentLogs || cfg.recentLogs.length === 0 ? (
          <p className="text-xs text-slate-400 py-4">
            এখনো কোনো লোকাল ব্যাকআপ তৈরি হয়নি। ফোল্ডার নির্বাচন করুন অথবা ওপরে "এখনই ব্যাকআপ" বাটনে ক্লিক করুন।
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {cfg.recentLogs.map((entry) => (
              <div
                key={entry.id}
                className="py-2.5 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800 flex-wrap">
                    <span>
                      {entry.trigger === 'auto' ? 'অটোমেটিক ব্যাকআপ' : 'ম্যানুয়াল ব্যাকআপ'}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className={entry.mode === 'folder' ? 'text-emerald-700' : 'text-blue-600'}>
                      {entry.mode === 'folder' ? 'ফোল্ডারে সেভ' : 'ডাউনলোড'}
                    </span>
                    {entry.offlineMode && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-amber-700">অফলাইন</span>
                      </>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 font-mono tabular-nums truncate mt-0.5">
                    {entry.files.join(', ')}
                  </p>
                </div>

                <div className="text-right shrink-0 font-mono tabular-nums">
                  <span className="text-slate-700 font-semibold block">
                    {formatBytes(entry.sizeBytes)}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {formatDateTime(entry.at)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
