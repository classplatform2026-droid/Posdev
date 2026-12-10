import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  UserPlus,
  Search,
  RefreshCw,
  CheckCircle2,
  Clock,
  PhoneCall,
  XCircle,
  MessageCircle,
  Store,
  Trash2,
  X,
  Copy,
  Check,
  Eye,
  EyeOff,
  ExternalLink,
  AlertCircle,
  FileText,
  Crown,
  RotateCcw,
} from 'lucide-react';
import { api, invalidateClientCache } from '../../services/api';
import { subscribeToRealtimeEvent } from '../../services/socket';
import { AdminAccountRequestItem } from '../types';

interface AdminRequestsScreenProps {
  searchQuery?: string;
  initialSelectedRequestId?: string | null;
  onClearSelectedRequest?: () => void;
  onNavigateToShop?: (shopId: string) => void;
  onShowToast?: (msg: string, type?: 'success' | 'danger') => void;
  onAlertsChanged?: () => void;
}

const BANGLA_DIGIT_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

function normalizeBdPhoneInput(raw: string): string {
  const ascii = (raw || '').replace(/[০-৯]/g, (ch) => BANGLA_DIGIT_MAP[ch] ?? ch);
  const cleaned = ascii.trim().replace(/[\s\-()]/g, '').replace(/^\+?88/, '');
  if (/^1[3-9]\d{8}$/.test(cleaned)) return `0${cleaned}`;
  return cleaned;
}

function mapStoreTypeOption(rawType: string): string {
  const lower = (rawType || '').toLowerCase();
  if (lower.includes('ফার্মেসি') || lower.includes('মেডিকেল') || lower.includes('pharmacy') || lower.includes('medical')) return 'pharmacy';
  if (lower.includes('ফ্যাশন') || lower.includes('গার্মেন্টস') || lower.includes('fashion')) return 'fashion';
  if (lower.includes('ইলেকট্রনিক্স') || lower.includes('মোবাইল') || lower.includes('electronics')) return 'electronics';
  if (lower.includes('রেস্টুরেন্ট') || lower.includes('ক্যাফে') || lower.includes('restaurant') || lower.includes('cafe')) return 'restaurant';
  if (lower.includes('মুদি') || lower.includes('grocery')) return 'grocery';
  return 'general';
}

function buildDirectWhatsappUrl(phone: string, shopName: string): string {
  const normalized = normalizeBdPhoneInput(phone);
  const digits = normalized.replace(/[^\d]/g, '');
  const waNumber = digits.startsWith('880')
    ? digits
    : digits.startsWith('0')
    ? `88${digits}`
    : `880${digits}`;
  const text = encodeURIComponent(
    `আসসালামু আলাইকুম, আপনার "${shopName}" দোকানের ShopPOS অ্যাকাউন্ট রিকোয়েস্টের বিষয়ে যোগাযোগ করছি।`
  );
  return `https://wa.me/${waNumber}?text=${text}`;
}

export const AdminRequestsScreen: React.FC<AdminRequestsScreenProps> = ({
  searchQuery = '',
  initialSelectedRequestId = null,
  onClearSelectedRequest,
  onNavigateToShop,
  onShowToast,
  onAlertsChanged,
}) => {
  const [requests, setRequests] = useState<AdminAccountRequestItem[]>([]);
  const [counts, setCounts] = useState({
    total: 0,
    pending: 0,
    contacted: 0,
    approved: 0,
    rejected: 0,
  });
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'contacted' | 'approved' | 'rejected'>('all');
  const [planFilter, setPlanFilter] = useState<'all' | 'free' | 'standard'>('all');
  const [localSearch, setLocalSearch] = useState('');

  // Approve & Create Account modal state
  const [approveTarget, setApproveTarget] = useState<AdminAccountRequestItem | null>(null);
  const [approveForm, setApproveForm] = useState({
    shopName: '',
    branch: 'Main Branch',
    ownerName: '',
    ownerPhone: '',
    ownerEmail: '',
    ownerPassword: '',
    pin: '1234',
    storeType: 'grocery',
    plan: 'Free' as 'Free' | 'Standard',
    seedProducts: true,
    adminNote: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [approving, setApproving] = useState(false);
  const [approveError, setApproveError] = useState<string | null>(null);
  const [provisionedResult, setProvisionedResult] = useState<{
    credentials: {
      shopId: string;
      shopName: string;
      branch: string;
      ownerName: string;
      loginPhone: string;
      loginPassword: string;
      pin: string;
      plan: string;
    };
    whatsappShareUrl: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Note / Reject modal state
  const [noteModalTarget, setNoteModalTarget] = useState<AdminAccountRequestItem | null>(null);
  const [noteModalMode, setNoteModalMode] = useState<'note' | 'reject'>('note');
  const [noteInput, setNoteInput] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // Delete confirm modal state
  const [deleteTarget, setDeleteTarget] = useState<AdminAccountRequestItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const onShowToastRef = useRef(onShowToast);
  const onAlertsChangedRef = useRef(onAlertsChanged);
  const onClearSelectedRequestRef = useRef(onClearSelectedRequest);
  const fetchSeqRef = useRef(0);

  useEffect(() => {
    onShowToastRef.current = onShowToast;
  }, [onShowToast]);

  useEffect(() => {
    onAlertsChangedRef.current = onAlertsChanged;
  }, [onAlertsChanged]);

  useEffect(() => {
    onClearSelectedRequestRef.current = onClearSelectedRequest;
  }, [onClearSelectedRequest]);

  const combinedSearch = [searchQuery.trim(), localSearch.trim()].filter(Boolean).join(' ').trim();
  const [debouncedSearch, setDebouncedSearch] = useState(combinedSearch);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(combinedSearch);
    }, 200);
    return () => clearTimeout(timer);
  }, [combinedSearch]);

  const fetchRequests = useCallback(async () => {
    const reqId = ++fetchSeqRef.current;
    try {
      setLoading(true);
      setFetchError(null);
      const res = await api.getAdminAccountRequests({
        status: statusFilter,
        plan: planFilter,
        search: debouncedSearch,
      });
      if (reqId !== fetchSeqRef.current) return;
      if (res?.requests) setRequests(res.requests);
      if (res?.counts) setCounts(res.counts);
    } catch (err: any) {
      if (reqId !== fetchSeqRef.current) return;
      const msg = err?.message || 'Failed to load account requests.';
      setFetchError(msg);
      onShowToastRef.current?.(msg, 'danger');
    } finally {
      if (reqId === fetchSeqRef.current) {
        setLoading(false);
      }
    }
  }, [statusFilter, planFilter, debouncedSearch]);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  useEffect(() => {
    const handleRealtime = () => {
      invalidateClientCache('/api/admin');
      fetchRequests();
      onAlertsChangedRef.current?.();
    };
    const unsubCreated = subscribeToRealtimeEvent('ACCOUNT_REQUEST_CREATED', handleRealtime);
    const unsubUpdated = subscribeToRealtimeEvent('ACCOUNT_REQUEST_UPDATED', handleRealtime);
    return () => {
      unsubCreated();
      unsubUpdated();
    };
  }, [fetchRequests]);

  const openApproveModal = useCallback((reqItem: AdminAccountRequestItem) => {
    setApproveTarget(reqItem);
    setProvisionedResult(null);
    setApproveError(null);
    setCopiedCreds(false);
    const randomPass = `sp${Math.floor(1000 + Math.random() * 9000)}`;
    setApproveForm({
      shopName: reqItem.shopName || '',
      branch: 'Main Branch',
      ownerName: reqItem.ownerName || reqItem.shopName || '',
      ownerPhone: reqItem.ownerPhone || '',
      ownerEmail: '',
      ownerPassword: randomPass,
      pin: '1234',
      storeType: mapStoreTypeOption(reqItem.storeType),
      plan: reqItem.preferredPlan === 'standard' ? 'Standard' : 'Free',
      seedProducts: true,
      adminNote: reqItem.adminNote || '',
    });
  }, []);

  useEffect(() => {
    if (!initialSelectedRequestId || loading) return;

    const match = requests.find((r) => r._id === initialSelectedRequestId);
    if (match) {
      if (match.status !== 'approved') {
        openApproveModal(match);
      } else {
        onShowToastRef.current?.('This request has already been approved.', 'success');
      }
      onClearSelectedRequestRef.current?.();
      return;
    }

    if (statusFilter !== 'all' || planFilter !== 'all' || localSearch.trim() !== '') {
      setStatusFilter('all');
      setPlanFilter('all');
      setLocalSearch('');
      setDebouncedSearch('');
      return;
    }

    if (!searchQuery.trim() && !fetchError) {
      onShowToastRef.current?.('Requested account inquiry was not found.', 'danger');
      onClearSelectedRequestRef.current?.();
    }
  }, [
    initialSelectedRequestId,
    loading,
    requests,
    statusFilter,
    planFilter,
    localSearch,
    searchQuery,
    fetchError,
    openApproveModal,
  ]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (deleteTarget && !deleting) {
        setDeleteTarget(null);
      } else if (noteModalTarget && !savingNote) {
        setNoteModalTarget(null);
      } else if (approveTarget && !approving) {
        setApproveTarget(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [approveTarget, approving, noteModalTarget, savingNote, deleteTarget, deleting]);

  const handleMarkStatus = async (
    reqItem: AdminAccountRequestItem,
    nextStatus: 'pending' | 'contacted' | 'rejected',
    noteOverride?: string
  ) => {
    try {
      await api.updateAdminAccountRequest(reqItem._id, {
        status: nextStatus,
        ...(noteOverride !== undefined ? { adminNote: noteOverride } : {}),
      });
      onShowToastRef.current?.(`Request marked as ${nextStatus}.`, 'success');
      invalidateClientCache('/api/admin');
      await fetchRequests();
      onAlertsChangedRef.current?.();
    } catch (err: any) {
      onShowToastRef.current?.(err?.message || 'Failed to update status.', 'danger');
    }
  };

  const handleSaveNoteOrReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteModalTarget) return;
    setSavingNote(true);
    try {
      await api.updateAdminAccountRequest(noteModalTarget._id, {
        ...(noteModalMode === 'reject' ? { status: 'rejected' } : {}),
        adminNote: noteInput.trim(),
      });
      onShowToastRef.current?.(
        noteModalMode === 'reject' ? 'Request rejected.' : 'Admin note saved.',
        'success'
      );
      setNoteModalTarget(null);
      setNoteInput('');
      invalidateClientCache('/api/admin');
      await fetchRequests();
      onAlertsChangedRef.current?.();
    } catch (err: any) {
      onShowToastRef.current?.(err?.message || 'Failed to save changes.', 'danger');
    } finally {
      setSavingNote(false);
    }
  };

  const handleApproveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approveTarget) return;
    setApproveError(null);

    const cleanShop = approveForm.shopName.trim();
    const cleanOwner = approveForm.ownerName.trim();
    const normalizedPhone = normalizeBdPhoneInput(approveForm.ownerPhone);
    const cleanPass = approveForm.ownerPassword.trim();
    const cleanPin = approveForm.pin.trim();

    if (cleanShop.length < 2 || !cleanOwner) {
      setApproveError('Valid shop name and owner name are required.');
      return;
    }
    if (!/^01[3-9]\d{8}$/.test(normalizedPhone)) {
      setApproveError('Valid 11-digit mobile number (01XXXXXXXXX) is required.');
      return;
    }
    if (cleanPass.length < 4) {
      setApproveError('Password must be at least 4 characters.');
      return;
    }
    if (cleanPin.length > 0 && cleanPin.length < 4) {
      setApproveError('Staff PIN must be at least 4 characters.');
      return;
    }

    setApproving(true);
    try {
      const res = await api.approveAdminAccountRequest(approveTarget._id, {
        shopName: cleanShop,
        branch: approveForm.branch.trim() || 'Main Branch',
        ownerName: cleanOwner,
        ownerPhone: normalizedPhone,
        ownerEmail: approveForm.ownerEmail.trim() || undefined,
        ownerPassword: cleanPass,
        pin: cleanPin || '1234',
        storeType: approveForm.storeType,
        plan: approveForm.plan,
        seedProducts: approveForm.seedProducts,
        adminNote: approveForm.adminNote.trim() || undefined,
      });

      setProvisionedResult({
        credentials: res.credentials,
        whatsappShareUrl: res.whatsappShareUrl,
      });
      onShowToastRef.current?.(res.message || 'Account created successfully.', 'success');
      invalidateClientCache('/api/admin');
      await fetchRequests();
      onAlertsChangedRef.current?.();
    } catch (err: any) {
      setApproveError(err?.message || 'Failed to approve request.');
    } finally {
      setApproving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteAdminAccountRequest(deleteTarget._id);
      onShowToastRef.current?.('Account request deleted.', 'success');
      setDeleteTarget(null);
      invalidateClientCache('/api/admin');
      await fetchRequests();
      onAlertsChangedRef.current?.();
    } catch (err: any) {
      onShowToastRef.current?.(err?.message || 'Failed to delete request.', 'danger');
    } finally {
      setDeleting(false);
    }
  };

  const handleCopyCredentials = async () => {
    if (!provisionedResult) return;
    const c = provisionedResult.credentials;
    const text = [
      `ShopPOS Login Details (${c.plan} Plan)`,
      `Shop: ${c.shopName} (${c.branch})`,
      `Owner: ${c.ownerName}`,
      `Mobile: ${c.loginPhone}`,
      `Password: ${c.loginPassword}`,
      `Staff PIN: ${c.pin}`,
    ].join('\n');

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedCreds(true);
        setTimeout(() => setCopiedCreds(false), 2000);
        return;
      }
    } catch {
      // Fallback below
    }

    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopiedCreds(true);
      setTimeout(() => setCopiedCreds(false), 2000);
    } catch {
      onShowToastRef.current?.('Could not copy automatically. Please copy manually.', 'danger');
    }
  };

  const formatDateTime = (iso?: string) => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return iso;
    }
  };

  const renderStatus = (status: AdminAccountRequestItem['status']) => {
    switch (status) {
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>Approved</span>
          </span>
        );
      case 'contacted':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700">
            <PhoneCall className="w-3.5 h-3.5 shrink-0" />
            <span>Contacted</span>
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700">
            <XCircle className="w-3.5 h-3.5 shrink-0" />
            <span>Rejected</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>Pending</span>
          </span>
        );
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Account & Demo Requests
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Review free and standard account requests from the landing page and create shops in 1 click
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            invalidateClientCache('/api/admin/account-requests');
            fetchRequests();
          }}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200/80 rounded-lg text-xs font-semibold text-slate-700 cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-600' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200/80 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Pending Review</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {counts.pending}
          </p>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Contacted</span>
            <PhoneCall className="w-4 h-4 text-blue-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {counts.contacted}
          </p>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Accounts Created</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {counts.approved}
          </p>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Total Requests</span>
            <UserPlus className="w-4 h-4 text-slate-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {counts.total}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200/80 rounded-xl p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-xs font-medium overflow-x-auto">
          {[
            { id: 'all' as const, label: `All (${counts.total})` },
            { id: 'pending' as const, label: `Pending (${counts.pending})` },
            { id: 'contacted' as const, label: `Contacted (${counts.contacted})` },
            { id: 'approved' as const, label: `Approved (${counts.approved})` },
            { id: 'rejected' as const, label: `Rejected (${counts.rejected})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-2.5 py-1.5 rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={planFilter}
            onChange={(e) => setPlanFilter(e.target.value as any)}
            aria-label="Filter by plan"
            className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:bg-white focus:outline-none focus:border-blue-500"
          >
            <option value="all">All Plans</option>
            <option value="free">Free Plan (৳0)</option>
            <option value="standard">Standard Plan (৳399)</option>
          </select>

          <div className="relative min-w-[210px] flex-1 sm:flex-initial">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Search shop, phone, type..."
              className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>
      </div>

      {/* Table / Request List */}
      <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden">
        {loading && requests.length === 0 ? (
          <div className="divide-y divide-slate-100">
            {[1, 2, 3].map((i) => (
              <div key={i} className="p-4 flex items-center justify-between gap-4 animate-pulse">
                <div className="space-y-2 flex-1">
                  <div className="h-3.5 w-40 bg-slate-200 rounded" />
                  <div className="h-3 w-64 bg-slate-100 rounded" />
                </div>
                <div className="h-8 w-28 bg-slate-200 rounded-lg" />
              </div>
            ))}
          </div>
        ) : fetchError && requests.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-rose-400 mx-auto" />
            <div>
              <p className="text-sm font-semibold text-slate-800">Could not load account requests</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">{fetchError}</p>
            </div>
            <button
              type="button"
              onClick={() => fetchRequests()}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : requests.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2">
            <UserPlus className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-800">No account requests found</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              When visitors submit the demo or free account request form on the landing page, their requests will appear here for 1-click approval.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200/80 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  <th className="py-3 px-4">Ref & Time</th>
                  <th className="py-3 px-4">Shop & Category</th>
                  <th className="py-3 px-4">Phone / WhatsApp</th>
                  <th className="py-3 px-4">Requested Plan</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {requests.map((reqItem) => (
                  <tr key={reqItem._id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3.5 px-4 whitespace-nowrap align-top">
                      <p className="font-mono tabular-nums font-semibold text-blue-700">
                        #{reqItem._id.slice(-6).toUpperCase()}
                      </p>
                      <p className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                        {formatDateTime(reqItem.createdAt)}
                      </p>
                    </td>

                    <td className="py-3.5 px-4 align-top">
                      <p className="font-semibold text-slate-900 text-sm">{reqItem.shopName}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {reqItem.ownerName && reqItem.ownerName !== reqItem.shopName
                          ? `${reqItem.ownerName} · `
                          : ''}
                        {reqItem.storeType}
                      </p>
                      {reqItem.adminNote && (
                        <p className="mt-1 text-[11px] text-slate-600 bg-slate-100/80 px-2 py-1 rounded inline-block">
                          Note: {reqItem.adminNote}
                        </p>
                      )}
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap align-top">
                      <div className="flex items-center gap-2">
                        <span className="font-mono tabular-nums font-semibold text-slate-800">
                          {reqItem.ownerPhone}
                        </span>
                        <a
                          href={buildDirectWhatsappUrl(reqItem.ownerPhone, reqItem.shopName)}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Open WhatsApp chat"
                          className="p-1 rounded-md bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap align-top">
                      {reqItem.preferredPlan === 'standard' ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                          <Crown className="w-3.5 h-3.5" />
                          <span>Standard · ৳399</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                          <Store className="w-3.5 h-3.5 text-slate-500" />
                          <span>Free · ৳0</span>
                        </span>
                      )}
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap align-top">
                      {renderStatus(reqItem.status)}
                      {reqItem.reviewedBy && (
                        <p className="text-[10px] text-slate-400 mt-0.5">by {reqItem.reviewedBy}</p>
                      )}
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap align-top text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {reqItem.status !== 'approved' ? (
                          <>
                            <button
                              type="button"
                              onClick={() => openApproveModal(reqItem)}
                              className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <UserPlus className="w-3.5 h-3.5" />
                              <span>Approve & Create</span>
                            </button>

                            {reqItem.status === 'pending' && (
                              <button
                                type="button"
                                onClick={() => handleMarkStatus(reqItem, 'contacted')}
                                title="Mark as contacted"
                                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold cursor-pointer transition-colors"
                              >
                                Contacted
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                setNoteModalTarget(reqItem);
                                setNoteModalMode('note');
                                setNoteInput(reqItem.adminNote || '');
                              }}
                              title="Add note"
                              className="p-1.5 border border-slate-200 hover:bg-slate-50 text-slate-600 rounded-lg cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                            </button>

                            {reqItem.status === 'rejected' && (
                              <button
                                type="button"
                                onClick={() => handleMarkStatus(reqItem, 'pending')}
                                title="Reopen to pending"
                                className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-700 rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Reopen</span>
                              </button>
                            )}

                            {reqItem.status !== 'rejected' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setNoteModalTarget(reqItem);
                                  setNoteModalMode('reject');
                                  setNoteInput(reqItem.adminNote || '');
                                }}
                                title="Reject request"
                                className="p-1.5 border border-rose-200 hover:bg-rose-50 text-rose-600 rounded-lg cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
                        ) : reqItem.createdStoreId && reqItem.createdStoreExists === false ? (
                          <span className="px-2.5 py-1.5 bg-slate-100 text-slate-500 rounded-lg font-medium">
                            Shop deleted
                          </span>
                        ) : (
                          reqItem.createdStoreId &&
                          onNavigateToShop && (
                            <button
                              type="button"
                              onClick={() => onNavigateToShop(reqItem.createdStoreId!)}
                              className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Open Shop</span>
                            </button>
                          )
                        )}

                        <button
                          type="button"
                          onClick={() => setDeleteTarget(reqItem)}
                          title="Delete request"
                          className="p-1.5 border border-slate-200 hover:border-rose-300 hover:bg-rose-50 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* APPROVE & PROVISION ACCOUNT MODAL */}
      {approveTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-lg w-full overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  {provisionedResult ? 'Account Provisioned' : 'Approve & Create Store Account'}
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Request #{approveTarget._id.slice(-6).toUpperCase()} · {approveTarget.ownerPhone}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setApproveTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {provisionedResult ? (
              <div className="p-5 space-y-4 overflow-y-auto text-xs">
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-emerald-900 text-sm">
                      Store & Owner Account Ready!
                    </p>
                    <p className="text-emerald-700 mt-0.5">
                      Share these login credentials with the shopkeeper via WhatsApp or copy them below.
                    </p>
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Shop Name</span>
                    <span className="font-semibold text-slate-900">{provisionedResult.credentials.shopName}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Plan</span>
                    <span className="font-semibold text-blue-700">{provisionedResult.credentials.plan}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Login Mobile</span>
                    <span className="font-mono tabular-nums font-bold text-slate-900">
                      {provisionedResult.credentials.loginPhone}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Password</span>
                    <span className="font-mono tabular-nums font-bold text-slate-900">
                      {provisionedResult.credentials.loginPassword}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Staff PIN</span>
                    <span className="font-mono tabular-nums font-bold text-slate-900">
                      {provisionedResult.credentials.pin}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-2">
                  <a
                    href={provisionedResult.whatsappShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Send Credentials on WhatsApp</span>
                  </a>

                  <button
                    type="button"
                    onClick={handleCopyCredentials}
                    className="py-2.5 px-3.5 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedCreds ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                    <span>{copiedCreds ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                <div className="flex justify-between items-center pt-3 border-t border-slate-100">
                  {onNavigateToShop && (
                    <button
                      type="button"
                      onClick={() => {
                        const sid = provisionedResult.credentials.shopId;
                        setApproveTarget(null);
                        onNavigateToShop(sid);
                      }}
                      className="text-blue-600 hover:underline font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open Shop Details</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setApproveTarget(null)}
                    className="ml-auto px-4 py-2 bg-slate-900 text-white rounded-lg font-semibold cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleApproveSubmit} className="p-5 space-y-3.5 overflow-y-auto text-xs">
                {approveError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{approveError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Shop Name *</label>
                    <input
                      type="text"
                      required
                      value={approveForm.shopName}
                      onChange={(e) => setApproveForm({ ...approveForm, shopName: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Branch</label>
                    <input
                      type="text"
                      value={approveForm.branch}
                      onChange={(e) => setApproveForm({ ...approveForm, branch: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Owner Name *</label>
                    <input
                      type="text"
                      required
                      value={approveForm.ownerName}
                      onChange={(e) => setApproveForm({ ...approveForm, ownerName: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Login Mobile *</label>
                    <input
                      type="tel"
                      required
                      value={approveForm.ownerPhone}
                      onChange={(e) => setApproveForm({ ...approveForm, ownerPhone: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums focus:bg-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Initial Password *</label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={approveForm.ownerPassword}
                        onChange={(e) => setApproveForm({ ...approveForm, ownerPassword: e.target.value })}
                        className="w-full pl-3 pr-9 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono focus:bg-white focus:outline-none focus:border-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Staff PIN</label>
                    <input
                      type="text"
                      value={approveForm.pin}
                      onChange={(e) => setApproveForm({ ...approveForm, pin: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums focus:bg-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Store Category</label>
                    <select
                      value={approveForm.storeType}
                      onChange={(e) => setApproveForm({ ...approveForm, storeType: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-blue-500"
                    >
                      <option value="grocery">Grocery / General</option>
                      <option value="pharmacy">Pharmacy / Medical</option>
                      <option value="fashion">Fashion / Garments</option>
                      <option value="electronics">Electronics / Mobile</option>
                      <option value="restaurant">Restaurant / Cafe</option>
                      <option value="general">Hardware / Other</option>
                    </select>
                  </div>

                  <div>
                    <span className="block font-semibold text-slate-700 mb-1">Subscription Plan</span>
                    <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setApproveForm({ ...approveForm, plan: 'Free' })}
                        className={`py-1.5 rounded-md font-semibold cursor-pointer ${
                          approveForm.plan === 'Free' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                        }`}
                      >
                        Free (৳0)
                      </button>
                      <button
                        type="button"
                        onClick={() => setApproveForm({ ...approveForm, plan: 'Standard' })}
                        className={`py-1.5 rounded-md font-semibold cursor-pointer ${
                          approveForm.plan === 'Standard' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600'
                        }`}
                      >
                        Standard (৳399)
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Admin Note (Optional)</label>
                  <input
                    type="text"
                    value={approveForm.adminNote}
                    onChange={(e) => setApproveForm({ ...approveForm, adminNote: e.target.value })}
                    placeholder="e.g. Demo completed over WhatsApp"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-blue-500"
                  />
                </div>

                <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={approveForm.seedProducts}
                    onChange={(e) => setApproveForm({ ...approveForm, seedProducts: e.target.checked })}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span className="text-slate-700 font-medium">Include starter sample products for quick demo</span>
                </label>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setApproveTarget(null)}
                    className="px-4 py-2 border border-slate-200 rounded-lg font-semibold text-slate-600 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={approving}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{approving ? 'Creating Account...' : 'Create Store & Account'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* NOTE / REJECT MODAL */}
      {noteModalTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {noteModalMode === 'reject' ? 'Reject Account Request' : 'Update Admin Note'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {noteModalTarget.shopName} · {noteModalTarget.ownerPhone}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNoteModalTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveNoteOrReject} className="space-y-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {noteModalMode === 'reject' ? 'Rejection Reason / Note' : 'Internal Admin Note'}
                </label>
                <textarea
                  rows={3}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder={
                    noteModalMode === 'reject'
                      ? 'e.g. Unreachable number or duplicate request'
                      : 'e.g. Called owner, requested follow-up tomorrow'
                  }
                  className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg resize-none focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setNoteModalTarget(null)}
                  className="px-3.5 py-2 border border-slate-200 rounded-lg font-semibold text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingNote}
                  className={`px-4 py-2 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50 ${
                    noteModalMode === 'reject'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-blue-600 hover:bg-blue-700'
                  }`}
                >
                  {savingNote ? 'Saving...' : noteModalMode === 'reject' ? 'Confirm Reject' : 'Save Note'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CONFIRM MODAL */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-sm w-full p-5 space-y-4 text-xs">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Delete Request?</h3>
                <p className="text-slate-600 mt-1 leading-relaxed">
                  Remove the request from <strong>{deleteTarget.shopName}</strong> ({deleteTarget.ownerPhone})?
                  {deleteTarget.status === 'approved' && ' The created store account will remain active.'}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 border border-slate-200 rounded-lg font-semibold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeleteConfirm}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-lg font-semibold cursor-pointer"
              >
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
