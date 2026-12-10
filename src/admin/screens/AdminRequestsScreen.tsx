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
  Users,
  Globe,
  Smartphone,
  Monitor,
  Tablet,
  Download,
  Activity,
  MapPin,
} from 'lucide-react';
import { api, invalidateClientCache } from '../../services/api';
import { subscribeToRealtimeEvent } from '../../services/socket';
import { downloadXlsxWorkbook, buildSimpleExcelSheet } from '../../utils/excelExport';
import {
  AdminAccountRequestItem,
  LandingVisitorItem,
  LandingVisitorsSummary,
} from '../types';

interface AdminRequestsScreenProps {
  searchQuery?: string;
  initialSubTab?: 'requests' | 'visitors';
  onSubTabChange?: (tab: 'requests' | 'visitors') => void;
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
  initialSubTab = 'requests',
  onSubTabChange,
  initialSelectedRequestId = null,
  onClearSelectedRequest,
  onNavigateToShop,
  onShowToast,
  onAlertsChanged,
}) => {
  const [activeSubTab, setActiveSubTabState] = useState<'requests' | 'visitors'>(initialSubTab);

  useEffect(() => {
    setActiveSubTabState(initialSubTab);
  }, [initialSubTab]);

  const setActiveSubTab = useCallback(
    (next: 'requests' | 'visitors') => {
      setActiveSubTabState(next);
      onSubTabChange?.(next);
    },
    [onSubTabChange]
  );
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

  // Landing Visitors state
  const [visitors, setVisitors] = useState<LandingVisitorItem[]>([]);
  const [visitorSummary, setVisitorSummary] = useState<LandingVisitorsSummary>({
    totalAllTime: 0,
    totalSessions: 0,
    uniqueVisitors: 0,
    todaySessions: 0,
    convertedCount: 0,
    whatsappClicksCount: 0,
    conversionRate: 0,
    mobileSharePercent: 0,
    avgDurationSeconds: 0,
    avgScrollPercent: 0,
    topSources: [],
    planInterest: { free: 0, standard: 0 },
  });
  const [visitorsLoading, setVisitorsLoading] = useState(false);
  const [visitorsError, setVisitorsError] = useState<string | null>(null);
  const [visitorRange, setVisitorRange] = useState<'today' | '7d' | '30d' | 'all'>('30d');
  const [visitorDevice, setVisitorDevice] = useState<'all' | 'mobile' | 'tablet' | 'desktop'>('all');
  const [visitorConversion, setVisitorConversion] = useState<'all' | 'converted' | 'whatsapp' | 'engaged' | 'bounced'>('all');
  const [visitorSearch, setVisitorSearch] = useState('');
  const [selectedVisitor, setSelectedVisitor] = useState<LandingVisitorItem | null>(null);
  const [deleteVisitorTarget, setDeleteVisitorTarget] = useState<LandingVisitorItem | null>(null);
  const [deletingVisitor, setDeletingVisitor] = useState(false);
  const [purgeModalOpen, setPurgeModalOpen] = useState(false);
  const [purgingVisitors, setPurgingVisitors] = useState(false);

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

  const visitorsFetchSeqRef = useRef(0);
  const combinedVisitorSearch = [searchQuery.trim(), visitorSearch.trim()].filter(Boolean).join(' ').trim();
  const [debouncedVisitorSearch, setDebouncedVisitorSearch] = useState(combinedVisitorSearch);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedVisitorSearch(combinedVisitorSearch);
    }, 200);
    return () => clearTimeout(timer);
  }, [combinedVisitorSearch]);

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

  const fetchVisitors = useCallback(async () => {
    const seqId = ++visitorsFetchSeqRef.current;
    try {
      setVisitorsLoading(true);
      setVisitorsError(null);
      const res = await api.getAdminVisitors({
        range: visitorRange,
        device: visitorDevice,
        conversion: visitorConversion,
        search: debouncedVisitorSearch,
        limit: 500,
      });
      if (seqId !== visitorsFetchSeqRef.current) return;
      if (res?.summary) setVisitorSummary(res.summary);
      if (Array.isArray(res?.visitors)) {
        setVisitors(res.visitors);
      }
    } catch (err: any) {
      if (seqId !== visitorsFetchSeqRef.current) return;
      const msg = err?.message || 'Failed to load landing visitor logs.';
      setVisitorsError(msg);
    } finally {
      if (seqId === visitorsFetchSeqRef.current) {
        setVisitorsLoading(false);
      }
    }
  }, [visitorRange, visitorDevice, visitorConversion, debouncedVisitorSearch]);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  useEffect(() => {
    fetchVisitors();
  }, [fetchVisitors]);

  useEffect(() => {
    const handleRealtime = () => {
      invalidateClientCache('/api/admin');
      fetchRequests();
      onAlertsChangedRef.current?.();
    };
    const handleVisitorRealtime = () => {
      invalidateClientCache('/api/admin/visitors');
      invalidateClientCache('/api/admin/metrics');
      fetchVisitors();
    };
    const unsubCreated = subscribeToRealtimeEvent('ACCOUNT_REQUEST_CREATED', handleRealtime);
    const unsubUpdated = subscribeToRealtimeEvent('ACCOUNT_REQUEST_UPDATED', handleRealtime);
    const unsubVisitor = subscribeToRealtimeEvent('LANDING_VISITOR_UPDATED', handleVisitorRealtime);
    return () => {
      unsubCreated();
      unsubUpdated();
      unsubVisitor();
    };
  }, [fetchRequests, fetchVisitors]);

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
    if (activeSubTab !== 'requests') {
      setActiveSubTab('requests');
    }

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
    activeSubTab,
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
      if (purgeModalOpen && !purgingVisitors) {
        setPurgeModalOpen(false);
      } else if (deleteVisitorTarget && !deletingVisitor) {
        setDeleteVisitorTarget(null);
      } else if (selectedVisitor) {
        setSelectedVisitor(null);
      } else if (deleteTarget && !deleting) {
        setDeleteTarget(null);
      } else if (noteModalTarget && !savingNote) {
        setNoteModalTarget(null);
      } else if (approveTarget && !approving) {
        setApproveTarget(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    approveTarget,
    approving,
    noteModalTarget,
    savingNote,
    deleteTarget,
    deleting,
    selectedVisitor,
    deleteVisitorTarget,
    deletingVisitor,
    purgeModalOpen,
    purgingVisitors,
  ]);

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

  const handleDeleteVisitorConfirm = async () => {
    if (!deleteVisitorTarget) return;
    setDeletingVisitor(true);
    try {
      await api.deleteAdminVisitor(deleteVisitorTarget._id);
      onShowToastRef.current?.('Visitor log removed.', 'success');
      if (selectedVisitor?._id === deleteVisitorTarget._id) {
        setSelectedVisitor(null);
      }
      setDeleteVisitorTarget(null);
      invalidateClientCache('/api/admin');
      await fetchVisitors();
    } catch (err: any) {
      onShowToastRef.current?.(err?.message || 'Failed to delete visitor log.', 'danger');
    } finally {
      setDeletingVisitor(false);
    }
  };

  const handlePurgeVisitors = async (olderThanDays?: number) => {
    setPurgingVisitors(true);
    try {
      const res = await api.purgeAdminVisitors(olderThanDays);
      onShowToastRef.current?.(res.message || 'Visitor logs cleared.', 'success');
      setPurgeModalOpen(false);
      invalidateClientCache('/api/admin');
      await fetchVisitors();
    } catch (err: any) {
      onShowToastRef.current?.(err?.message || 'Failed to clear visitor logs.', 'danger');
    } finally {
      setPurgingVisitors(false);
    }
  };

  const handleExportVisitorsExcel = () => {
    if (visitors.length === 0) {
      onShowToastRef.current?.('No visitor sessions to export for current filter.', 'danger');
      return;
    }
    const headers = [
      'Session Time',
      'Visitor ID',
      'Returning',
      'Referrer Host',
      'UTM Source',
      'UTM Medium',
      'UTM Campaign',
      'Device',
      'OS',
      'Browser',
      'Resolution',
      'IP Address',
      'Location',
      'Timezone',
      'Duration (sec)',
      'Max Scroll (%)',
      'Plan Interest',
      'Clicked WhatsApp',
      'Clicked Call',
      'Clicked Login',
      'Converted Shop',
      'Converted Phone',
      'Actions Count',
    ];
    const rows = visitors.map((v) => [
      v.lastActiveAt || v.firstSeenAt,
      v.visitorId,
      v.isReturning ? `Returning (#${v.visitCount})` : 'New',
      v.referrerHost || 'Direct',
      v.utmSource || '',
      v.utmMedium || '',
      v.utmCampaign || '',
      v.deviceType,
      v.os,
      v.browser,
      v.screenResolution || '',
      v.ipAddress,
      [v.city, v.country].filter(Boolean).join(', ') || '',
      v.timezone || '',
      Number(v.durationSeconds) || 0,
      Number(v.maxScrollPercent) || 0,
      v.selectedPlanInterest || '',
      v.clickedWhatsapp ? 'Yes' : 'No',
      v.clickedCall ? 'Yes' : 'No',
      v.clickedLogin ? 'Yes' : 'No',
      v.convertedShopName || '',
      v.convertedPhone || '',
      v.actions?.length || 0,
    ]);
    const sheet = buildSimpleExcelSheet('Landing Visitors', headers, rows, '0052FF');
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadXlsxWorkbook(`shoppos_landing_visitors_${visitorRange}_${dateStamp}.xlsx`, [sheet], '৳');
    onShowToastRef.current?.(`Exported ${visitors.length} visitor session(s) to Excel.`, 'success');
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

  const formatDurationShort = (sec?: number) => {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    if (s < 60) return `${s}s`;
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    return `${mins}m ${rem}s`;
  };

  const formatActionLabel = (type: string) => {
    switch (type) {
      case 'page_view':
        return 'Visited landing page';
      case 'engagement':
        return 'Active reading milestone';
      case 'clicked_demo_cta':
        return 'Clicked Free Demo CTA';
      case 'clicked_login':
        return 'Clicked Login';
      case 'selected_plan_free':
        return 'Selected Free plan';
      case 'selected_plan_standard':
        return 'Selected Standard plan';
      case 'clicked_whatsapp':
        return 'Opened WhatsApp chat';
      case 'clicked_call':
        return 'Clicked phone call';
      case 'clicked_email':
        return 'Clicked support email';
      case 'opened_refund_modal':
        return 'Viewed 7-day refund policy';
      case 'submitted_demo_request':
        return 'Submitted demo/account form';
      case 'page_exit':
        return 'Left / minimized page';
      default:
        return type;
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
      {/* Header & Segmented Sub-Tab */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            {activeSubTab === 'visitors' ? 'Landing Page Visitors' : 'Account & Demo Requests'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {activeSubTab === 'visitors'
              ? 'Silent visitor telemetry, traffic sources, scroll engagement, and conversion attribution'
              : 'Review free and standard account requests from the landing page and create shops in 1 click'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-xs font-medium">
            <button
              type="button"
              onClick={() => setActiveSubTab('requests')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                activeSubTab === 'requests'
                  ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5 text-blue-600" />
              <span>Requests</span>
              <span className="font-mono tabular-nums text-[11px] text-slate-500">
                ({counts.pending > 0 ? `${counts.pending} pending` : counts.total})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('visitors')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                activeSubTab === 'visitors'
                  ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-3.5 h-3.5 text-emerald-600" />
              <span>Visitors</span>
              <span className="font-mono tabular-nums text-[11px] text-slate-500">
                ({visitorSummary.totalAllTime})
              </span>
            </button>
          </div>

          {activeSubTab === 'visitors' && (
            <>
              <button
                type="button"
                onClick={handleExportVisitorsExcel}
                disabled={visitors.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 disabled:opacity-50 border border-slate-200/80 rounded-lg text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-emerald-600" />
                <span>Export Excel</span>
              </button>
              <button
                type="button"
                onClick={() => setPurgeModalOpen(true)}
                disabled={visitorSummary.totalAllTime === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 disabled:opacity-50 border border-slate-200/80 rounded-lg text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Logs</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              if (activeSubTab === 'visitors') {
                invalidateClientCache('/api/admin/visitors');
                fetchVisitors();
              } else {
                invalidateClientCache('/api/admin/account-requests');
                fetchRequests();
              }
            }}
            disabled={activeSubTab === 'visitors' ? visitorsLoading : loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200/80 rounded-lg text-xs font-semibold text-slate-700 cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                (activeSubTab === 'visitors' ? visitorsLoading : loading) ? 'animate-spin text-blue-600' : ''
              }`}
            />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {activeSubTab === 'requests' ? (
        <>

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
                      {(reqItem.utmSource || reqItem.sourceHost || reqItem.deviceType) && (
                        <p className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                          via {reqItem.utmSource ? `${reqItem.utmSource}${reqItem.utmCampaign ? ` / ${reqItem.utmCampaign}` : ''}` : reqItem.sourceHost || 'Landing'}
                          {reqItem.deviceType ? ` · ${reqItem.deviceType}` : ''}
                        </p>
                      )}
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
        </>
      ) : (
        <div className="space-y-5">
          {/* Unified 4-Column Visitor KPI Strip */}
          <div className="bg-white border border-slate-200/80 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
            <div className="p-4 sm:p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Total Visits</span>
                <Users className="w-4 h-4 text-blue-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {visitorSummary.totalSessions.toLocaleString()}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                {visitorSummary.uniqueVisitors.toLocaleString()} unique visitor(s)
              </p>
            </div>

            <div className="p-4 sm:p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Today&apos;s Visits</span>
                <Clock className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {visitorSummary.todaySessions.toLocaleString()}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                {visitorSummary.totalAllTime.toLocaleString()} all-time recorded
              </p>
            </div>

            <div className="p-4 sm:p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Leads &amp; WhatsApp</span>
                <MessageCircle className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-emerald-700 font-mono tabular-nums">
                {visitorSummary.convertedCount} <span className="text-sm font-semibold text-slate-400">/ {visitorSummary.whatsappClicksCount} WA</span>
              </p>
              <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                {visitorSummary.conversionRate}% form conversion rate
              </p>
            </div>

            <div className="p-4 sm:p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Engagement &amp; Mobile</span>
                <Activity className="w-4 h-4 text-blue-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {formatDurationShort(visitorSummary.avgDurationSeconds)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                {visitorSummary.avgScrollPercent}% avg scroll · {visitorSummary.mobileSharePercent}% mobile
              </p>
            </div>
          </div>

          {/* Sources & Plan Interest Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-8 bg-white border border-slate-200/80 rounded-xl p-4 sm:p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-xs font-semibold text-slate-900">Top Traffic Sources</h2>
                <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                  {visitorSummary.totalSessions} session(s) in range
                </span>
              </div>
              {visitorSummary.topSources.length === 0 ? (
                <p className="text-xs text-slate-400 py-3">No source attribution data recorded for this period yet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5">
                  {visitorSummary.topSources.map((src) => {
                    const pct = visitorSummary.totalSessions > 0
                      ? Math.round((src.count / visitorSummary.totalSessions) * 100)
                      : 0;
                    return (
                      <div key={src.source} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-700 truncate pr-2">{src.source}</span>
                          <span className="font-mono tabular-nums text-slate-500 shrink-0">
                            {src.count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-blue-600 rounded-full"
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="lg:col-span-4 bg-white border border-slate-200/80 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-3">
              <div>
                <h2 className="text-xs font-semibold text-slate-900">Plan Interest Breakdown</h2>
                <p className="text-[11px] text-slate-500 mt-0.5">Clicks on pricing &amp; form toggles</p>
              </div>
              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                    <Crown className="w-3.5 h-3.5 text-blue-600" />
                    <span>Standard Plan (৳399)</span>
                  </span>
                  <span className="font-mono tabular-nums font-bold text-blue-700">
                    {visitorSummary.planInterest.standard}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                    <Store className="w-3.5 h-3.5 text-slate-500" />
                    <span>Free Plan (৳0)</span>
                  </span>
                  <span className="font-mono tabular-nums font-bold text-slate-900">
                    {visitorSummary.planInterest.free}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Visitors Filter Toolbar */}
          <div className="bg-white border border-slate-200/80 rounded-xl p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-xs font-medium overflow-x-auto">
              {[
                { id: 'today' as const, label: 'Today' },
                { id: '7d' as const, label: '7 Days' },
                { id: '30d' as const, label: '30 Days' },
                { id: 'all' as const, label: 'All Time' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setVisitorRange(tab.id)}
                  className={`px-3 py-1.5 rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    visitorRange === tab.id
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
                value={visitorDevice}
                onChange={(e) => setVisitorDevice(e.target.value as any)}
                aria-label="Filter visitors by device"
                className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:bg-white focus:outline-none focus:border-blue-500"
              >
                <option value="all">All Devices</option>
                <option value="mobile">Mobile</option>
                <option value="desktop">Desktop</option>
                <option value="tablet">Tablet</option>
              </select>

              <select
                value={visitorConversion}
                onChange={(e) => setVisitorConversion(e.target.value as any)}
                aria-label="Filter visitors by outcome"
                className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:bg-white focus:outline-none focus:border-blue-500"
              >
                <option value="all">All Outcomes</option>
                <option value="converted">Form Submitted</option>
                <option value="whatsapp">WhatsApp / Call Clicks</option>
                <option value="engaged">Engaged (50%+ / 20s+)</option>
                <option value="bounced">Quick Bounce</option>
              </select>

              <div className="relative min-w-[210px] flex-1 sm:flex-initial">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={visitorSearch}
                  onChange={(e) => setVisitorSearch(e.target.value)}
                  placeholder="Search source, UTM, IP, OS, shop..."
                  className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          {/* Visitors Log Table / Mobile List */}
          <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden">
            {visitorsLoading && visitors.length === 0 ? (
              <div className="divide-y divide-slate-100">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="p-4 flex items-center justify-between gap-4 animate-pulse">
                    <div className="space-y-2 flex-1">
                      <div className="h-3.5 w-44 bg-slate-200 rounded" />
                      <div className="h-3 w-72 bg-slate-100 rounded" />
                    </div>
                    <div className="h-7 w-24 bg-slate-100 rounded-lg" />
                  </div>
                ))}
              </div>
            ) : visitorsError && visitors.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-3">
                <AlertCircle className="w-8 h-8 text-rose-400 mx-auto" />
                <div>
                  <p className="text-sm font-semibold text-slate-800">Could not load landing visitor logs</p>
                  <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">{visitorsError}</p>
                </div>
                <button
                  type="button"
                  onClick={() => fetchVisitors()}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              </div>
            ) : visitors.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2">
                <Globe className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-sm font-semibold text-slate-800">No landing visitors recorded yet</p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Visitor sessions, traffic referrers, device info, scroll depth, and conversion journeys will appear here automatically as people visit the landing page.
                </p>
              </div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50/80 border-b border-slate-200/80 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        <th className="py-3 px-4">Time &amp; Session</th>
                        <th className="py-3 px-4">Source / UTM</th>
                        <th className="py-3 px-4">Device &amp; Browser</th>
                        <th className="py-3 px-4">IP &amp; Location</th>
                        <th className="py-3 px-4">Engagement</th>
                        <th className="py-3 px-4">Interest &amp; Outcome</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visitors.map((v) => {
                        const DeviceIcon = v.deviceType === 'mobile' ? Smartphone : v.deviceType === 'tablet' ? Tablet : Monitor;
                        const loc = [v.city, v.country].filter(Boolean).join(', ');
                        return (
                          <tr
                            key={v._id}
                            onClick={() => setSelectedVisitor(v)}
                            className="hover:bg-slate-50/70 transition-colors cursor-pointer"
                          >
                            <td className="py-3 px-4 whitespace-nowrap align-top">
                              <p className="font-mono tabular-nums font-semibold text-slate-900">
                                {formatDateTime(v.lastActiveAt || v.firstSeenAt)}
                              </p>
                              <p className="text-[11px] mt-0.5 font-mono tabular-nums">
                                <span className={v.isReturning ? 'text-blue-600 font-semibold' : 'text-slate-400'}>
                                  {v.isReturning ? `Returning (#${v.visitCount || 2})` : 'New visitor'}
                                </span>
                                <span className="text-slate-300"> · </span>
                                <span className="text-slate-400">{v.visitorId.slice(0, 10)}</span>
                              </p>
                            </td>

                            <td className="py-3 px-4 align-top max-w-[200px]">
                              <p className="font-semibold text-slate-800 truncate">
                                {v.utmSource || v.referrerHost || 'Direct'}
                              </p>
                              <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                {v.utmCampaign
                                  ? `Campaign: ${v.utmCampaign}`
                                  : v.referrerHost && v.referrerHost !== 'Direct'
                                  ? v.referrerHost
                                  : v.landingPath || '/'}
                              </p>
                            </td>

                            <td className="py-3 px-4 whitespace-nowrap align-top">
                              <div className="flex items-center gap-1.5 font-medium text-slate-800">
                                <DeviceIcon className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                <span className="capitalize">{v.deviceType}</span>
                                <span className="text-slate-300">·</span>
                                <span>{v.os}</span>
                              </div>
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                {v.browser}{v.screenResolution ? ` · ${v.screenResolution}` : ''}
                              </p>
                            </td>

                            <td className="py-3 px-4 whitespace-nowrap align-top">
                              <p className="font-mono tabular-nums text-slate-800">{v.ipAddress}</p>
                              <p className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[160px]">
                                {loc || v.timezone || v.language || '—'}
                              </p>
                            </td>

                            <td className="py-3 px-4 whitespace-nowrap align-top">
                              <p className="font-mono tabular-nums font-semibold text-slate-800">
                                {formatDurationShort(v.durationSeconds)} · {v.maxScrollPercent}% scroll
                              </p>
                              <p className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                                {v.actions?.length || 1} event(s)
                              </p>
                            </td>

                            <td className="py-3 px-4 align-top">
                              {v.convertedRequestId ? (
                                <div>
                                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    <span>Submitted · {v.convertedShopName || 'Lead'}</span>
                                  </span>
                                  {v.convertedPhone && (
                                    <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                                      {v.convertedPhone}
                                    </p>
                                  )}
                                </div>
                              ) : v.clickedWhatsapp ? (
                                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                  <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                                  <span>Clicked WhatsApp</span>
                                </span>
                              ) : v.clickedCall ? (
                                <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                                  <PhoneCall className="w-3.5 h-3.5 shrink-0" />
                                  <span>Clicked Call</span>
                                </span>
                              ) : v.selectedPlanInterest ? (
                                <span className="font-semibold text-blue-700 capitalize">
                                  Interested: {v.selectedPlanInterest}
                                </span>
                              ) : (
                                <span className="text-slate-500">
                                  {v.clickedLogin ? 'Clicked Login' : 'Browsed'}
                                </span>
                              )}
                            </td>

                            <td className="py-3 px-4 whitespace-nowrap align-top text-right" onClick={(e) => e.stopPropagation()}>
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setSelectedVisitor(v)}
                                  className="px-2.5 py-1.5 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg font-semibold cursor-pointer"
                                >
                                  Details
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteVisitorTarget(v)}
                                  title="Delete visitor log"
                                  className="p-1.5 border border-slate-200 hover:border-rose-300 hover:bg-rose-50 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Visitor Cards */}
                <div className="md:hidden divide-y divide-slate-100">
                  {visitors.map((v) => (
                    <div
                      key={v._id}
                      onClick={() => setSelectedVisitor(v)}
                      className="p-4 space-y-2 hover:bg-slate-50/60 cursor-pointer text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-slate-900">
                            {v.utmSource || v.referrerHost || 'Direct'} · <span className="capitalize">{v.deviceType}</span>
                          </p>
                          <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                            {formatDateTime(v.lastActiveAt || v.firstSeenAt)} · {v.os} / {v.browser}
                          </p>
                        </div>
                        <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-700">
                          {formatDurationShort(v.durationSeconds)} · {v.maxScrollPercent}%
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono text-slate-500">
                          {v.ipAddress}
                          {v.country ? ` · ${v.country}` : ''}
                        </span>
                        {v.convertedRequestId ? (
                          <span className="font-semibold text-emerald-700">Submitted: {v.convertedShopName}</span>
                        ) : v.clickedWhatsapp ? (
                          <span className="font-semibold text-emerald-700">WhatsApp Click</span>
                        ) : v.selectedPlanInterest ? (
                          <span className="font-semibold text-blue-700 capitalize">{v.selectedPlanInterest} interest</span>
                        ) : (
                          <span className="text-slate-400">{v.isReturning ? 'Returning' : 'New'}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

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

      {/* VISITOR SESSION DETAIL MODAL */}
      {selectedVisitor && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedVisitor(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-2xl w-full overflow-hidden max-h-[90vh] flex flex-col text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-slate-900">Visitor Session Details</h2>
                  <span
                    className={`text-[11px] font-semibold ${
                      selectedVisitor.isReturning ? 'text-blue-700' : 'text-slate-500'
                    }`}
                  >
                    {selectedVisitor.isReturning
                      ? `Returning Visitor (#${selectedVisitor.visitCount || 2})`
                      : 'First Visit'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                  Session {selectedVisitor.sessionId.slice(0, 14)} · Last active {formatDateTime(selectedVisitor.lastActiveAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedVisitor(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {selectedVisitor.convertedRequestId && (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="font-bold text-emerald-900">Converted to Account Request</p>
                    <p className="text-emerald-700 mt-0.5">
                      Shop: <strong>{selectedVisitor.convertedShopName}</strong> · Phone:{' '}
                      <span className="font-mono tabular-nums">{selectedVisitor.convertedPhone}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const phone = selectedVisitor.convertedPhone || '';
                      setSelectedVisitor(null);
                      setActiveSubTab('requests');
                      setStatusFilter('all');
                      if (phone) setLocalSearch(phone);
                    }}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer self-start sm:self-auto"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>View Request</span>
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-4 space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Traffic &amp; Attribution
                  </p>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Source Host</span>
                    <span className="font-semibold text-slate-900 text-right">{selectedVisitor.referrerHost || 'Direct'}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Landing Path</span>
                    <span className="font-mono text-slate-800 text-right truncate max-w-[180px]">{selectedVisitor.landingPath}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">UTM Source / Med</span>
                    <span className="font-mono text-slate-800 text-right">
                      {[selectedVisitor.utmSource, selectedVisitor.utmMedium].filter(Boolean).join(' / ') || '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">UTM Campaign</span>
                    <span className="font-mono text-slate-800 text-right">{selectedVisitor.utmCampaign || '—'}</span>
                  </div>
                  {selectedVisitor.referrer && selectedVisitor.referrer !== 'Direct' && (
                    <div className="pt-1 border-t border-slate-200/70">
                      <span className="text-slate-500 block mb-0.5">Referrer URL</span>
                      <p className="font-mono text-[11px] text-slate-700 break-all">{selectedVisitor.referrer}</p>
                    </div>
                  )}
                </div>

                <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-4 space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Device, IP &amp; Location
                  </p>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Device / OS</span>
                    <span className="font-semibold text-slate-900 capitalize">
                      {selectedVisitor.deviceType} · {selectedVisitor.os}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Browser</span>
                    <span className="text-slate-800">{selectedVisitor.browser}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Screen / Lang</span>
                    <span className="font-mono text-slate-800">
                      {selectedVisitor.screenResolution || '—'} · {selectedVisitor.language || '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">IP Address</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">{selectedVisitor.ipAddress}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Region / TZ</span>
                    <span className="inline-flex items-center gap-1 text-slate-800 text-right">
                      <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                      <span>
                        {[selectedVisitor.city, selectedVisitor.country].filter(Boolean).join(', ') || selectedVisitor.timezone || 'Unknown'}
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="border border-slate-200/80 rounded-xl p-3">
                  <p className="text-[11px] text-slate-500">Time on Page</p>
                  <p className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">
                    {formatDurationShort(selectedVisitor.durationSeconds)}
                  </p>
                </div>
                <div className="border border-slate-200/80 rounded-xl p-3">
                  <p className="text-[11px] text-slate-500">Max Scroll Depth</p>
                  <p className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">
                    {selectedVisitor.maxScrollPercent}%
                  </p>
                </div>
                <div className="border border-slate-200/80 rounded-xl p-3">
                  <p className="text-[11px] text-slate-500">Plan Interest</p>
                  <p className="mt-1 text-base font-bold capitalize text-blue-700">
                    {selectedVisitor.selectedPlanInterest || 'None yet'}
                  </p>
                </div>
                <div className="border border-slate-200/80 rounded-xl p-3">
                  <p className="text-[11px] text-slate-500">Contact Clicks</p>
                  <p className="mt-1 text-xs font-semibold text-slate-800">
                    {[
                      selectedVisitor.clickedWhatsapp && 'WhatsApp',
                      selectedVisitor.clickedCall && 'Phone',
                      selectedVisitor.clickedLogin && 'Login',
                    ]
                      .filter(Boolean)
                      .join(', ') || 'None'}
                  </p>
                </div>
              </div>

              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2.5">
                  Session Journey Timeline ({selectedVisitor.actions?.length || 0})
                </h3>
                <div className="border border-slate-200/80 rounded-xl divide-y divide-slate-100">
                  {(selectedVisitor.actions || []).slice().reverse().map((act, idx) => {
                    const actTime = act.timestamp || act.at;
                    return (
                      <div key={`${act.type}-${actTime || idx}-${idx}`} className="px-4 py-2.5 flex items-center justify-between gap-3">
                        <div>
                          <p className="font-semibold text-slate-800">{formatActionLabel(act.type)}</p>
                          {act.label && <p className="text-[11px] text-slate-500">{act.label}</p>}
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                          {formatDateTime(actTime)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setDeleteVisitorTarget(selectedVisitor)}
                className="px-3 py-1.5 border border-rose-200 hover:bg-rose-50 text-rose-700 rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Log</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedVisitor(null)}
                className="px-4 py-1.5 bg-slate-900 text-white rounded-lg font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DELETE VISITOR LOG MODAL */}
      {deleteVisitorTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-sm w-full p-5 space-y-4 text-xs">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Delete Visitor Log?</h3>
                <p className="text-slate-600 mt-1 leading-relaxed">
                  Remove session from <strong>{deleteVisitorTarget.referrerHost || 'Direct'}</strong> ({deleteVisitorTarget.ipAddress})?
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeleteVisitorTarget(null)}
                className="px-3.5 py-2 border border-slate-200 rounded-lg font-semibold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingVisitor}
                onClick={handleDeleteVisitorConfirm}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-lg font-semibold cursor-pointer"
              >
                {deletingVisitor ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PURGE VISITOR LOGS MODAL */}
      {purgeModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Clear Visitor Logs</h3>
                <p className="text-[11px] text-slate-500">
                  Choose whether to remove older visitor logs or clear all {visitorSummary.totalAllTime} records.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPurgeModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={purgingVisitors}
                onClick={() => handlePurgeVisitors(30)}
                className="w-full p-3 text-left border border-slate-200 hover:bg-slate-50 rounded-xl flex items-center justify-between cursor-pointer"
              >
                <div>
                  <p className="font-semibold text-slate-900">Clear logs older than 30 days</p>
                  <p className="text-[11px] text-slate-500">Keeps the last 30 days of visitor telemetry</p>
                </div>
                <span className="font-mono text-slate-500">30d+</span>
              </button>

              <button
                type="button"
                disabled={purgingVisitors}
                onClick={() => handlePurgeVisitors(7)}
                className="w-full p-3 text-left border border-slate-200 hover:bg-slate-50 rounded-xl flex items-center justify-between cursor-pointer"
              >
                <div>
                  <p className="font-semibold text-slate-900">Clear logs older than 7 days</p>
                  <p className="text-[11px] text-slate-500">Keeps only the past week</p>
                </div>
                <span className="font-mono text-slate-500">7d+</span>
              </button>

              <button
                type="button"
                disabled={purgingVisitors}
                onClick={() => handlePurgeVisitors(undefined)}
                className="w-full p-3 text-left border border-rose-200 bg-rose-50/50 hover:bg-rose-50 rounded-xl flex items-center justify-between cursor-pointer"
              >
                <div>
                  <p className="font-semibold text-rose-700">Clear all visitor logs</p>
                  <p className="text-[11px] text-rose-600">Removes all {visitorSummary.totalAllTime} visitor sessions (account requests are kept)</p>
                </div>
                <Trash2 className="w-4 h-4 text-rose-600 shrink-0" />
              </button>
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPurgeModalOpen(false)}
                className="px-4 py-2 border border-slate-200 rounded-lg font-semibold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
