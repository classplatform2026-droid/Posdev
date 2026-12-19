import React, { useState, useEffect, useMemo } from 'react';
import {
  Store,
  Printer,
  Check,
  ChevronRight,
  Save,
  X,
  Phone,
  Lock,
  Plus,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Headphones,
  Mail,
  MessageCircle,
  FileText,
  ChevronDown,
  Send,
  LogOut,
  User,
  Eye,
  EyeOff,
  Bell,
  CheckCheck,
  Sparkles,
  Crown,
  Globe,
  HardDrive,
  WifiOff,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { api, isLikelyNetworkError } from '../services/api';
import {
  cacheSupportTicketsLocally,
  getLocallyCachedSupportTickets,
  cacheAdminNoticesLocally,
  getLocallyCachedAdminNotices,
} from '../services/offlineQueue';
import { parseRoute, getStorePath, navigateToUrl, SettingsSubTab } from '../utils/router';
import { subscribeToRealtimeEvent } from '../services/socket';
import { LocalBackupPanel } from '../components/LocalBackupPanel';
import { printDomElement } from '../utils/printElement';

interface SupportMessage {
  id: string;
  sender: string;
  senderRole: string;
  text: string;
  timestamp: string;
}

interface SupportTicket {
  _id?: string;
  id?: string;
  storeId?: string;
  storeName?: string;
  ownerName?: string;
  ownerEmail?: string;
  category?: string;
  priority?: string;
  subject: string;
  message?: string;
  phone?: string;
  createdAt: string;
  updatedAt?: string;
  status: 'open' | 'in_progress' | 'resolved';
  messages?: SupportMessage[];
}

export const SettingsScreen: React.FC = () => {
  const {
    currentUser,
    logoutUser,
    updateProfile,
    storeInfo,
    updateStoreInfo,
    canUseFeature,
    setActiveScreen,
    isOnline,
  } = usePos();

  const storeScope = storeInfo?.id || currentUser?.storeId || currentUser?.id || 'default';

  const [activeTab, setActiveTabState] = useState<SettingsSubTab>(() => {
    return parseRoute().settingsTab;
  });

  const setActiveTab = (tab: SettingsSubTab) => {
    setActiveTabState(tab);
    navigateToUrl(getStorePath('settings', tab));
  };

  // Owner Profile State
  const [ownerName, setOwnerName] = useState(currentUser?.name || '');
  const [ownerEmail, setOwnerEmail] = useState(currentUser?.email || '');
  const [ownerAltPhone, setOwnerAltPhone] = useState(currentUser?.altPhone || '');
  const [ownerNid, setOwnerNid] = useState(currentUser?.nid || '');
  const [ownerAddress, setOwnerAddress] = useState(currentUser?.address || '');
  const [ownerExtraInfo, setOwnerExtraInfo] = useState(currentUser?.extraInfo || '');
  const [ownerCurrentPassword, setOwnerCurrentPassword] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (currentUser) {
      setOwnerName(currentUser.name || '');
      setOwnerEmail(currentUser.email || '');
      setOwnerAltPhone(currentUser.altPhone || '');
      setOwnerNid(currentUser.nid || '');
      setOwnerAddress(currentUser.address || '');
      setOwnerExtraInfo(currentUser.extraInfo || '');
    }
  }, [currentUser]);

  // Shop Profile & Printer State
  const [storeName, setStoreName] = useState(storeInfo.name);
  const [branch, setBranch] = useState(storeInfo.branch);
  const [address, setAddress] = useState(storeInfo.address);
  const [currency, setCurrency] = useState(storeInfo.currency);
  const [taxRate, setTaxRate] = useState(storeInfo.taxRate.toString());
  const [receiptFooter, setReceiptFooter] = useState(storeInfo.receiptFooter);
  const [printerSize, setPrinterSize] = useState(storeInfo.printerSize);
  const [timezone, setTimezone] = useState(storeInfo.timezone || 'Asia/Dhaka');
  const [savingStore, setSavingStore] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [storeFeedback, setStoreFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (storeInfo) {
      setStoreName(storeInfo.name || '');
      setBranch(storeInfo.branch || '');
      setAddress(storeInfo.address || '');
      setCurrency(storeInfo.currency || '৳');
      setTaxRate((storeInfo.taxRate ?? 0).toString());
      setReceiptFooter(storeInfo.receiptFooter || '');
      setPrinterSize(storeInfo.printerSize || '80mm');
      setTimezone(storeInfo.timezone || 'Asia/Dhaka');
    }
  }, [storeInfo]);

  // Support & Tickets State
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>(
    () => getLocallyCachedSupportTickets(storeScope) || []
  );
  const [supportLoading, setSupportLoading] = useState(false);
  const [newTicketModalOpen, setNewTicketModalOpen] = useState(false);
  const [selectedTicketForChat, setSelectedTicketForChat] = useState<SupportTicket | null>(null);
  const [ownerReplyText, setOwnerReplyText] = useState('');
  const [ownerReplySubmitting, setOwnerReplySubmitting] = useState(false);
  const [ownerReplyError, setOwnerReplyError] = useState<string | null>(null);
  const [ticketCategory, setTicketCategory] = useState('POS ও বিলিং');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');
  const [ticketPhone, setTicketPhone] = useState(storeInfo.phone || '');
  const [ticketSubmitting, setTicketSubmitting] = useState(false);
  const [ticketError, setTicketError] = useState<string | null>(null);
  const [ticketFeedback, setTicketFeedback] = useState<string | null>(null);
  const [adminNotices, setAdminNotices] = useState<any[]>(
    () => getLocallyCachedAdminNotices(storeScope) || []
  );
  const [noticesLoading, setNoticesLoading] = useState(false);
  const [selectedAdminNotice, setSelectedAdminNotice] = useState<any | null>(null);

  useEffect(() => {
    const cachedTickets = getLocallyCachedSupportTickets(storeScope);
    if (cachedTickets) setSupportTickets(cachedTickets);
    const cachedNotices = getLocallyCachedAdminNotices(storeScope);
    if (cachedNotices) setAdminNotices(cachedNotices);
  }, [storeScope]);

  const fetchSupportTickets = async () => {
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      const cached = getLocallyCachedSupportTickets(storeScope);
      if (cached) setSupportTickets(cached);
      return;
    }
    setSupportLoading(true);
    try {
      const res = await api.getStoreSupportTickets();
      if (res && res.tickets) {
        setSupportTickets(res.tickets);
        cacheSupportTicketsLocally(res.tickets, storeScope);
        let pendingTicketId: string | null = null;
        try {
          pendingTicketId = sessionStorage.getItem('shoppos_open_ticket_id');
        } catch {}

        if (pendingTicketId) {
          const target = res.tickets.find((t: any) => (t._id || t.id) === pendingTicketId);
          if (target) {
            setSelectedTicketForChat(target);
            try {
              sessionStorage.removeItem('shoppos_open_ticket_id');
            } catch {}
          }
        } else if (selectedTicketForChat) {
          const fresh = res.tickets.find(
            (t: any) => (t._id || t.id) === (selectedTicketForChat._id || selectedTicketForChat.id)
          );
          if (fresh) setSelectedTicketForChat(fresh);
        }
      }
    } catch (err: any) {
      const cached = getLocallyCachedSupportTickets(storeScope);
      if (cached) setSupportTickets(cached);
      console.warn('Failed to load support tickets:', err.message);
    } finally {
      setSupportLoading(false);
    }
  };

  const fetchAdminNotices = async () => {
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      const cached = getLocallyCachedAdminNotices(storeScope);
      if (cached) setAdminNotices(cached);
      return;
    }
    setNoticesLoading(true);
    try {
      const res = await api.getStoreNotices();
      if (res && res.notices) {
        setAdminNotices(res.notices);
        cacheAdminNoticesLocally(res.notices, storeScope);
      }
    } catch {
      const cached = getLocallyCachedAdminNotices(storeScope);
      if (cached) setAdminNotices(cached);
    } finally {
      setNoticesLoading(false);
    }
  };

  const unreadNoticesCount = useMemo(
    () => adminNotices.filter((n) => !n.isRead).length,
    [adminNotices]
  );

  const handleOpenAdminNotice = (notice: any) => {
    const noticeId = notice._id || notice.id;
    const nowIso = new Date().toISOString();
    const updatedNotice = {
      ...notice,
      isRead: true,
      readAt: notice.readAt || nowIso,
    };
    setSelectedAdminNotice(updatedNotice);
    if (!notice.isRead && noticeId) {
      setAdminNotices((prev) =>
        prev.map((n) => ((n._id || n.id) === noticeId ? updatedNotice : n))
      );
      api.markStoreNoticeRead(noticeId).catch(() => {});
      window.dispatchEvent(new CustomEvent('shoppos:notices_read_sync', { detail: { noticeId } }));
    }
  };

  const handleMarkAllNoticesRead = () => {
    const nowIso = new Date().toISOString();
    setAdminNotices((prev) =>
      prev.map((n) => ({ ...n, isRead: true, readAt: n.readAt || nowIso }))
    );
    api.markAllStoreNoticesRead().catch(() => {});
    window.dispatchEvent(new CustomEvent('shoppos:notices_read_sync', { detail: { all: true } }));
  };

  useEffect(() => {
    if (activeTab === 'support') {
      fetchSupportTickets();
      fetchAdminNotices();
    }
  }, [activeTab]);

  useEffect(() => {
    fetchSupportTickets();
    fetchAdminNotices();
  }, []);

  useEffect(() => {
    const syncTabFromLocation = () => {
      const parsed = parseRoute();
      if (parsed.storeScreen === 'settings') {
        setActiveTabState(parsed.settingsTab);
      }
    };
    const handleCustomTabEvent = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const tabName = typeof detail === 'string' ? detail : detail?.tab;
      const ticketId = typeof detail === 'object' ? detail?.ticketId : undefined;
      if (tabName === 'profile' || tabName === 'store' || tabName === 'backup' || tabName === 'support') {
        setActiveTabState(tabName);
      }
      if (ticketId) {
        setSupportTickets((prev) => {
          const matched = prev.find((t) => (t._id || t.id) === ticketId);
          if (matched) {
            setSelectedTicketForChat(matched);
            try {
              sessionStorage.removeItem('shoppos_open_ticket_id');
            } catch {}
          }
          return prev;
        });
      }
    };
    window.addEventListener('hashchange', syncTabFromLocation);
    window.addEventListener('popstate', syncTabFromLocation);
    window.addEventListener('shoppos:open_settings_tab', handleCustomTabEvent);

    const unsubTicket = subscribeToRealtimeEvent('TICKET_UPDATED', (data: any) => {
      if (data?.ticket) {
        const incoming = data.ticket;
        const myStoreId = storeInfo?.id || currentUser?.storeId;
        if (incoming.storeId && myStoreId && incoming.storeId !== myStoreId) return;
        const incomingId = incoming._id || incoming.id;
        setSupportTickets((prev) => {
          const exists = prev.some((t) => (t._id || t.id) === incomingId);
          const next = exists
            ? prev.map((t) => ((t._id || t.id) === incomingId ? incoming : t))
            : [incoming, ...prev];
          cacheSupportTicketsLocally(next, storeScope);
          return next;
        });
        setSelectedTicketForChat((prev) => {
          if (prev && (prev._id || prev.id) === incomingId) return incoming;
          return prev;
        });
      } else {
        fetchSupportTickets();
      }
    });

    const unsubAdminNotice = subscribeToRealtimeEvent('ADMIN_NOTICE', (data: any) => {
      const incoming = data?.notice;
      if (!incoming) return;
      const target = incoming.targetStoreId || data?.storeId;
      const myStoreId = storeInfo?.id || currentUser?.storeId;
      if (target !== 'all' && myStoreId && target !== myStoreId) return;

      const incomingId = incoming._id || incoming.id;
      setAdminNotices((prev) => {
        const next =
          incomingId && prev.some((n) => (n._id || n.id) === incomingId)
            ? prev.map((n) => ((n._id || n.id) === incomingId ? { ...n, ...incoming } : n))
            : [incoming, ...prev];
        cacheAdminNoticesLocally(next, storeScope);
        return next;
      });
    });

    const handleNoticeReadSync = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      const nowIso = new Date().toISOString();
      if (detail.all) {
        setAdminNotices((prev) => prev.map((n) => ({ ...n, isRead: true, readAt: n.readAt || nowIso })));
      } else if (detail.noticeId) {
        setAdminNotices((prev) =>
          prev.map((n) =>
            (n._id || n.id) === detail.noticeId ? { ...n, isRead: true, readAt: n.readAt || nowIso } : n
          )
        );
      }
    };
    window.addEventListener('shoppos:notices_read_sync', handleNoticeReadSync);

    return () => {
      window.removeEventListener('hashchange', syncTabFromLocation);
      window.removeEventListener('popstate', syncTabFromLocation);
      window.removeEventListener('shoppos:open_settings_tab', handleCustomTabEvent);
      window.removeEventListener('shoppos:notices_read_sync', handleNoticeReadSync);
      unsubTicket();
      unsubAdminNotice();
    };
  }, [storeInfo?.id, currentUser?.storeId]);



  const formatDate = (dateInput?: string | Date) => {
    if (!dateInput) return 'N/A';
    try {
      const d = new Date(dateInput);
      if (isNaN(d.getTime())) return 'N/A';
      return d.toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return String(dateInput);
    }
  };

  const formatDateTime = (dateInput?: string | Date) => {
    if (!dateInput) return 'N/A';
    try {
      const d = new Date(dateInput);
      if (isNaN(d.getTime())) return 'N/A';
      return d.toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return String(dateInput);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileFeedback(null);

    if (!ownerName.trim()) {
      setProfileFeedback({
        type: 'error',
        message: 'মালিকের নাম অবশ্যই লিখতে হবে।',
      });
      return;
    }

    if (ownerCurrentPassword.trim() && !ownerPassword.trim()) {
      setProfileFeedback({
        type: 'error',
        message: 'নতুন পাসওয়ার্ড লিখুন অথবা বর্তমান পাসওয়ার্ডের ঘর খালি রাখুন।',
      });
      return;
    }

    if (ownerPassword.trim() && !ownerCurrentPassword.trim()) {
      setProfileFeedback({
        type: 'error',
        message: 'পাসওয়ার্ড পরিবর্তন করতে বর্তমান পাসওয়ার্ড অবশ্যই লিখতে হবে।',
      });
      return;
    }

    if (ownerPassword.trim() && ownerPassword.trim().length < 6) {
      setProfileFeedback({
        type: 'error',
        message: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।',
      });
      return;
    }

    setSavingProfile(true);
    try {
      await updateProfile({
        name: ownerName.trim(),
        email: ownerEmail.trim(),
        altPhone: ownerAltPhone.trim(),
        nid: ownerNid.trim(),
        address: ownerAddress.trim(),
        extraInfo: ownerExtraInfo.trim(),
        ...(ownerPassword.trim()
          ? {
              currentPassword: ownerCurrentPassword,
              password: ownerPassword.trim(),
            }
          : {}),
      });
      setOwnerCurrentPassword('');
      setOwnerPassword('');
      setProfileFeedback({
        type: 'success',
        message: 'প্রোফাইল তথ্য সংরক্ষিত হয়েছে',
      });
      setTimeout(() => setProfileFeedback(null), 3000);
    } catch (err: any) {
      setProfileFeedback({
        type: 'error',
        message: err?.message || 'প্রোফাইল সংরক্ষণ করা যায়নি।',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingStore(true);
    setStoreFeedback(null);
    try {
      await updateStoreInfo({
        name: storeName.trim(),
        branch: branch.trim(),
        address: address.trim(),
        currency: currency.trim() || '৳',
        taxRate: parseFloat(taxRate) || 0,
        receiptFooter: receiptFooter.trim(),
        printerSize,
        timezone,
      });
      setSavedSuccess(true);
      setStoreFeedback({
        type: 'success',
        message: !isOnline
          ? 'অফলাইন: সেটিংস লোকালি সংরক্ষিত হয়েছে — অনলাইনে গেলে সিঙ্ক হবে।'
          : 'সেটিংস সংরক্ষিত হয়েছে',
      });
      setTimeout(() => {
        setSavedSuccess(false);
        setStoreFeedback(null);
      }, 3000);
    } catch (err: any) {
      setStoreFeedback({
        type: 'error',
        message: err?.message || 'দোকানের সেটিংস সংরক্ষণ করা যায়নি।',
      });
    } finally {
      setSavingStore(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketSubject.trim() || !ticketMessage.trim()) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setTicketError('নতুন সাপোর্ট টিকেট পাঠাতে ইন্টারনেট সংযোগ প্রয়োজন।');
      return;
    }
    setTicketSubmitting(true);
    setTicketError(null);
    setTicketFeedback(null);

    try {
      const res = await api.createStoreSupportTicket({
        subject: ticketSubject.trim(),
        message: ticketMessage.trim(),
        category: ticketCategory,
        priority: 'medium',
        phone: ticketPhone.trim() || storeInfo.phone || '',
      });

      if (res && res.ticket) {
        setTicketSubject('');
        setTicketMessage('');
        setNewTicketModalOpen(false);
        const shortId = (res.ticket._id || res.ticket.id || '').slice(-6).toUpperCase();
        setTicketFeedback(`সাপোর্ট টিকেট জমা হয়েছে (#${shortId})।`);
        await fetchSupportTickets();
        setTimeout(() => setTicketFeedback(null), 5000);
      } else {
        setTicketError('টিকেট জমা দেওয়া যায়নি। আবার চেষ্টা করুন।');
      }
    } catch (err: any) {
      setTicketError(
        isLikelyNetworkError(err)
          ? 'নেটওয়ার্ক সংযোগ না থাকায় টিকেট পাঠানো যায়নি।'
          : err.message || 'টিকেট তৈরি করতে সমস্যা হয়েছে।'
      );
    } finally {
      setTicketSubmitting(false);
    }
  };

  const handleSendOwnerReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicketForChat || !ownerReplyText.trim()) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setOwnerReplyError('উত্তর পাঠাতে ইন্টারনেট সংযোগ প্রয়োজন।');
      return;
    }
    const ticketId = selectedTicketForChat._id || selectedTicketForChat.id;
    if (!ticketId) return;

    setOwnerReplyError(null);
    setOwnerReplySubmitting(true);
    try {
      const res = await api.sendStoreSupportReply(ticketId, ownerReplyText.trim());
      if (res && res.ticket) {
        setSelectedTicketForChat(res.ticket);
        setOwnerReplyText('');
        await fetchSupportTickets();
      }
    } catch (err: any) {
      setOwnerReplyError(
        isLikelyNetworkError(err)
          ? 'নেটওয়ার্ক সংযোগ বিচ্ছিন্ন। সংযোগ ফিরলে আবার চেষ্টা করুন।'
          : err?.message || 'উত্তর পাঠানো যায়নি।'
      );
    } finally {
      setOwnerReplySubmitting(false);
    }
  };

  const tabs = [
    { id: 'profile' as const, label: 'প্রোফাইল', icon: User },
    { id: 'store' as const, label: 'দোকান ও প্রিন্টার', icon: Store },
    { id: 'backup' as const, label: 'Backup & Restore', icon: HardDrive },
    {
      id: 'support' as const,
      label: 'সাপোর্ট',
      icon: Headphones,
      hint: supportTickets.length > 0 ? `${supportTickets.length}` : null,
      hintTone: 'text-slate-400',
    },
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-5">
      {/* 3 Clean Segmented Tabs + Pricing & Subscription Plans Button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="সেটিংস বিভাগ"
          className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl max-w-full overflow-x-auto no-scrollbar"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-white text-blue-600 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
                {tab.hint && (
                  <span className={`text-[11px] font-mono tabular-nums font-bold ${tab.hintTone}`}>
                    · {tab.hint}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setActiveScreen('pricing')}
          className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
        >
          <Crown className="w-3.5 h-3.5" />
          <span>Pricing & Subscription Plans</span>
        </button>
      </div>

      {/* TAB 1: প্রোফাইল (Owner Profile + Extra Info + Immutable Login Phone + Logout) */}
      {activeTab === 'profile' && (
        <form
          onSubmit={handleSaveProfile}
          className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 space-y-6"
        >
          {/* Owner Summary Header + Logout */}
          <div className="pb-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-full bg-blue-50 text-blue-700 border border-blue-100 font-bold flex items-center justify-center text-base shrink-0">
                {(ownerName || currentUser?.name || 'A').charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 space-y-0.5">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  {ownerName || currentUser?.name || storeInfo.name || 'মালিক'}
                </h2>
                <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap">
                  <span>
                    {currentUser?.role === 'Owner'
                      ? 'মালিক (Owner)'
                      : currentUser?.role === 'SuperAdmin'
                      ? 'সুপার অ্যাডমিন'
                      : currentUser?.role || 'Owner'}
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className={currentUser?.status === 'suspended' ? 'text-rose-600 font-medium' : 'text-emerald-600 font-medium'}>
                    {currentUser?.status === 'suspended' ? 'স্থগিত' : 'সক্রিয়'}
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="font-mono tabular-nums">
                    দোকান আইডি: {currentUser?.storeId || storeInfo.id || '—'}
                  </span>
                  {currentUser?.lastLogin && (
                    <>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-mono tabular-nums">
                        সর্বশেষ লগইন: {formatDateTime(currentUser.lastLogin)}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={logoutUser}
              className="px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200/80 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap self-start sm:self-auto shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>লগআউট</span>
            </button>
          </div>

          {/* Section 1: মালিকের মূল তথ্য */}
          <div className="space-y-4">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">মালিকের তথ্য</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                আপনার নাম ও ইমেইল সম্পাদনা করুন (লগইন নম্বর স্থায়ীভাবে নির্ধারিত)
              </p>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  মালিকের নাম <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="আপনার পূর্ণ নাম লিখুন"
                  className="w-full px-3 py-2 bg-slate-50/80 border border-slate-200/80 rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 transition-colors"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-700">লগইন নম্বর</label>
                  <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                    <Lock className="w-3 h-3" />
                    <span>স্থায়ী · পরিবর্তন করা যাবে না</span>
                  </span>
                </div>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    disabled
                    readOnly
                    value={currentUser?.phone || storeInfo.phone || ''}
                    className="w-full pl-8 pr-3 py-2 bg-slate-100/80 border border-slate-200/80 rounded-xl text-xs sm:text-sm font-mono tabular-nums font-semibold text-slate-600 cursor-not-allowed"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  ইমেইল
                </label>
                <input
                  type="email"
                  value={ownerEmail}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                  placeholder="owner@example.com"
                  className="w-full px-3 py-2 bg-slate-50/80 border border-slate-200/80 rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 transition-colors"
                />
              </div>
            </div>
          </div>

          {/* Section 2: অতিরিক্ত তথ্য */}
          <div className="pt-5 border-t border-slate-100 space-y-4">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">অতিরিক্ত তথ্য</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                বিকল্প যোগাযোগ, পরিচয়পত্র ও ব্যক্তিগত নোট সংরক্ষণ করুন
              </p>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  বিকল্প মোবাইল নম্বর
                </label>
                <input
                  type="text"
                  value={ownerAltPhone}
                  onChange={(e) => setOwnerAltPhone(e.target.value)}
                  placeholder="যেমন: 017XXXXXXXX"
                  className="w-full px-3 py-2 bg-slate-50/80 border border-slate-200/80 rounded-xl text-xs sm:text-sm font-mono tabular-nums font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 transition-colors"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  জাতীয় পরিচয়পত্র (NID) নম্বর
                </label>
                <input
                  type="text"
                  value={ownerNid}
                  onChange={(e) => setOwnerNid(e.target.value)}
                  placeholder="এনআইডি নম্বর লিখুন (ঐচ্ছিক)"
                  className="w-full px-3 py-2 bg-slate-50/80 border border-slate-200/80 rounded-xl text-xs sm:text-sm font-mono tabular-nums font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 transition-colors"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  ব্যক্তিগত ঠিকানা
                </label>
                <textarea
                  rows={2}
                  value={ownerAddress}
                  onChange={(e) => setOwnerAddress(e.target.value)}
                  placeholder="বাসা/রোড, এলাকা, জেলা"
                  className="w-full px-3 py-2 bg-slate-50/80 border border-slate-200/80 rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 transition-colors resize-none"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  অতিরিক্ত তথ্য / নোট
                </label>
                <textarea
                  rows={3}
                  value={ownerExtraInfo}
                  onChange={(e) => setOwnerExtraInfo(e.target.value)}
                  placeholder="প্রয়োজনীয় অতিরিক্ত তথ্য বা নোট লিখুন"
                  className="w-full px-3 py-2 bg-slate-50/80 border border-slate-200/80 rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 transition-colors resize-none"
                />
              </div>
            </div>
          </div>

          {/* Section 3: নিরাপত্তা (পাসওয়ার্ড পরিবর্তন - ঐচ্ছিক) */}
          <div className="pt-5 border-t border-slate-100 space-y-3.5">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">পাসওয়ার্ড পরিবর্তন</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                পাসওয়ার্ড পরিবর্তন করতে বর্তমান পাসওয়ার্ড ও নতুন পাসওয়ার্ড দিন (না চাইলে খালি রাখুন)
              </p>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  বর্তমান পাসওয়ার্ড
                </label>
                <div className="relative">
                  <input
                    type={showCurrentPassword ? 'text' : 'password'}
                    value={ownerCurrentPassword}
                    onChange={(e) => setOwnerCurrentPassword(e.target.value)}
                    placeholder="আগের / বর্তমান পাসওয়ার্ড লিখুন"
                    autoComplete="current-password"
                    className="w-full pl-3 pr-10 py-2 bg-slate-50/80 border border-slate-200/80 rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPassword((prev) => !prev)}
                    aria-label={showCurrentPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                  >
                    {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  নতুন পাসওয়ার্ড
                </label>
                <div className="relative">
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    value={ownerPassword}
                    onChange={(e) => setOwnerPassword(e.target.value)}
                    placeholder="কমপক্ষে ৬ অক্ষরের নতুন পাসওয়ার্ড লিখুন"
                    autoComplete="new-password"
                    className="w-full pl-3 pr-10 py-2 bg-slate-50/80 border border-slate-200/80 rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    aria-label={showNewPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Profile Save Footer */}
          <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
            <div className="text-xs">
              {profileFeedback ? (
                <span
                  className={`font-semibold inline-flex items-center gap-1.5 ${
                    profileFeedback.type === 'success' ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {profileFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  )}
                  <span>{profileFeedback.message}</span>
                </span>
              ) : (
                <span className="text-slate-400">আপনার প্রোফাইল ও অতিরিক্ত তথ্য নিরাপদে সংরক্ষিত হবে</span>
              )}
            </div>

            <button
              type="submit"
              disabled={savingProfile}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingProfile ? 'সংরক্ষণ হচ্ছে...' : 'প্রোফাইল সংরক্ষণ করুন'}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: দোকান ও প্রিন্টার (Store Info + Currency/Tax + Printer Size) */}
      {activeTab === 'store' && (
        <form
          onSubmit={handleSaveStore}
          className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 space-y-6"
        >
          {/* Section 1: দোকানের তথ্য */}
          <div className="space-y-4">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">দোকানের তথ্য</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                ক্যাশমেমো ও ইনভয়েসে প্রদর্শিত নাম, ঠিকানা এবং যোগাযোগ তথ্য
              </p>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  দোকানের নাম <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="দোকানের নাম লিখুন"
                  className="w-full px-3 py-2 bg-slate-50/80 border border-slate-200/80 rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 transition-colors"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  শাখার নাম
                </label>
                <input
                  type="text"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder="যেমন: প্রধান শাখা"
                  className="w-full px-3 py-2 bg-slate-50/80 border border-slate-200/80 rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 transition-colors"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-700">লগইন নম্বর</label>
                  <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                    <Lock className="w-3 h-3" />
                    <span>স্থায়ী</span>
                  </span>
                </div>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    disabled
                    readOnly
                    value={storeInfo.phone || ''}
                    className="w-full pl-8 pr-3 py-2 bg-slate-100/80 border border-slate-200/80 rounded-xl text-xs sm:text-sm font-mono tabular-nums font-semibold text-slate-600 cursor-not-allowed"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  দোকানের ঠিকানা
                </label>
                <textarea
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="রোড, এলাকা, জেলা"
                  className="w-full px-3 py-2 bg-slate-50/80 border border-slate-200/80 rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 transition-colors resize-none"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  রসিদের নিচের বার্তা
                </label>
                <textarea
                  rows={2}
                  value={receiptFooter}
                  onChange={(e) => setReceiptFooter(e.target.value)}
                  placeholder="ধন্যবাদ, আবার আসবেন!"
                  className="w-full px-3 py-2 bg-slate-50/80 border border-slate-200/80 rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 transition-colors resize-none"
                />
              </div>
            </div>
          </div>

          {/* Section 2: মুদ্রা ও ভ্যাট (Hairline divider instead of nested box) */}
          <div className="pt-5 border-t border-slate-100 space-y-4">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">মুদ্রা ও ভ্যাট</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                হিসাবের মুদ্রা প্রতীক এবং বিক্রয়ের ডিফল্ট ভ্যাট হার
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  মুদ্রা প্রতীক
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <select
                      value={
                        ['৳', '$', '€', '£', '₹', 'AED', 'SAR', '¥', 'RM'].includes(currency)
                          ? currency
                          : 'custom'
                      }
                      onChange={(e) => {
                        if (e.target.value !== 'custom') {
                          setCurrency(e.target.value);
                        }
                      }}
                      aria-label="মুদ্রা প্রতীক নির্বাচন"
                      className="w-full pl-3 pr-8 py-2 bg-slate-50/80 border border-slate-200/80 rounded-xl text-xs sm:text-sm font-medium text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 cursor-pointer appearance-none"
                    >
                      <option value="৳">৳ — টাকা (BDT)</option>
                      <option value="₹">₹ — রুপি (INR)</option>
                      <option value="$">$ — ডলার (USD)</option>
                      <option value="€">€ — ইউরো (EUR)</option>
                      <option value="£">£ — পাউন্ড (GBP)</option>
                      <option value="AED">AED — দিরহাম</option>
                      <option value="SAR">SAR — রিয়াল</option>
                      <option value="RM">RM — রিঙ্গিত</option>
                      <option value="¥">¥ — ইয়েন / ইউয়ান</option>
                      <option value="custom">কাস্টম প্রতীক</option>
                    </select>
                    <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                  <input
                    type="text"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    aria-label="কাস্টম মুদ্রা প্রতীক"
                    className="w-16 px-2 py-2 bg-slate-50/80 border border-slate-200/80 rounded-xl text-xs sm:text-sm font-mono font-bold text-center text-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  ভ্যাট / ট্যাক্স (%)
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      value={taxRate}
                      onChange={(e) => setTaxRate(e.target.value)}
                      placeholder="0"
                      className="w-full pl-3 pr-7 py-2 bg-slate-50/80 border border-slate-200/80 rounded-xl text-xs sm:text-sm font-mono tabular-nums font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 pointer-events-none">
                      %
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {['0', '5', '7.5', '15'].map((rate) => {
                      const active = parseFloat(taxRate || '0') === parseFloat(rate);
                      return (
                        <button
                          key={rate}
                          type="button"
                          onClick={() => setTaxRate(rate)}
                          className={`px-2.5 py-2 rounded-xl text-[11px] font-mono tabular-nums font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                          }`}
                        >
                          {rate}%
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-slate-400" />
                <span>দোকানের টাইমজোন (মাসিক বিক্রয় ও রিপোর্ট গণনার জন্য)</span>
              </label>
              <div className="relative sm:max-w-sm">
                <select
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full pl-3 pr-8 py-2 bg-slate-50/80 border border-slate-200/80 rounded-xl text-xs sm:text-sm font-medium text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 cursor-pointer appearance-none"
                >
                  <option value="Asia/Dhaka">Asia/Dhaka (UTC+6 — বাংলাদেশ)</option>
                  <option value="Asia/Kolkata">Asia/Kolkata (UTC+5:30 — ভারত)</option>
                  <option value="Asia/Dubai">Asia/Dubai (UTC+4 — সংযুক্ত আরব আমিরাত)</option>
                  <option value="Asia/Singapore">Asia/Singapore (UTC+8 — সিঙ্গাপুর)</option>
                  <option value="Europe/London">Europe/London (UTC+0/+1 — লন্ডন)</option>
                  <option value="America/New_York">America/New_York (UTC-5/-4 — নিউ ইয়র্ক)</option>
                  <option value="UTC">UTC (Coordinated Universal Time)</option>
                </select>
                <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          </div>

          {/* Section 3: রসিদ প্রিন্টার */}
          <div className="pt-5 border-t border-slate-100 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900">রসিদ প্রিন্টারের মাপ</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  ক্যাশমেমো প্রিন্ট করার জন্য থার্মাল রোল বা A4 কাগজের মাপ বেছে নিন
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const fmt = (printerSize || '80mm') as '58mm' | '80mm' | 'A4';
                  printDomElement('printable-settings-test-receipt', {
                    pageSize: fmt,
                    margin: fmt === '58mm' ? '1.5mm' : fmt === '80mm' ? '2.5mm' : '10mm',
                    variantClassName: `print-variant-receipt print-format-${fmt}`,
                    title: `Test Print (${fmt}) — ${storeName || storeInfo.name}`,
                    fileName: `test-print-${fmt}`,
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer self-start sm:self-auto shrink-0"
              >
                <Printer className="w-3.5 h-3.5 text-blue-600" />
                <span>টেস্ট প্রিন্ট ({printerSize})</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { size: '80mm', label: '৮০ মিমি স্ট্যান্ডার্ড', desc: 'সাধারণ থার্মাল POS রোল' },
                { size: '58mm', label: '৫৮ মিমি মিনি', desc: 'পোর্টেবল ছোট প্রিন্টার' },
                { size: 'A4', label: 'A4 ইনভয়েস', desc: 'সম্পূর্ণ পেজ মেমো' },
              ].map((item) => {
                const selected = printerSize === item.size;
                return (
                  <button
                    key={item.size}
                    type="button"
                    onClick={() => {
                      setPrinterSize(item.size as '80mm' | '58mm' | 'A4');
                      updateStoreInfo({ printerSize: item.size as '80mm' | '58mm' | 'A4' });
                    }}
                    className={`p-3.5 rounded-xl border text-left transition-colors flex items-start justify-between gap-3 cursor-pointer ${
                      selected
                        ? 'border-blue-600 bg-blue-50/50 text-slate-900'
                        : 'border-slate-200/80 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Printer
                        className={`w-4 h-4 mt-0.5 shrink-0 ${
                          selected ? 'text-blue-600' : 'text-slate-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-slate-900">{item.label}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">{item.desc}</p>
                      </div>
                    </div>
                    {selected && (
                      <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0">
                        <Check className="w-3 h-3 stroke-[2.5]" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Hidden Test Print Template */}
            <div id="printable-settings-test-receipt" className="hidden text-slate-900 bg-white">
              <div className="text-center pb-2 mb-2 border-b border-dashed border-slate-300">
                <h2 className="font-bold text-base">{storeName || storeInfo.name}</h2>
                {branch && <p className="text-[11px] text-slate-600">{branch}</p>}
                {address && <p className="text-[10px] text-slate-500">{address}</p>}
                <p className="text-[10px] font-mono mt-1">TEST PRINT • {printerSize}</p>
              </div>
              <div className="space-y-1 text-xs border-b border-dashed border-slate-300 pb-2 mb-2">
                <div className="flex justify-between">
                  <span>নমুনা পণ্য ১ x 2</span>
                  <span className="font-mono font-bold">{currency || storeInfo.currency} 200</span>
                </div>
                <div className="flex justify-between">
                  <span>নমুনা পণ্য ২ x 1</span>
                  <span className="font-mono font-bold">{currency || storeInfo.currency} 150</span>
                </div>
              </div>
              <div className="flex justify-between font-bold text-sm pb-2 border-b border-dashed border-slate-300">
                <span>মোট বিল</span>
                <span className="font-mono receipt-total">{currency || storeInfo.currency} 350</span>
              </div>
              <p className="text-center text-[10px] text-slate-500 pt-2">
                {receiptFooter || 'ধন্যবাদ! প্রিন্টার সঠিকভাবে কাজ করছে।'}
              </p>
            </div>
          </div>

          {/* Single Footer Save Action */}
          <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
            <div className="text-xs">
              {storeFeedback ? (
                <span
                  className={`font-semibold inline-flex items-center gap-1.5 ${
                    storeFeedback.type === 'success' ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {storeFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  )}
                  <span>{storeFeedback.message}</span>
                </span>
              ) : savedSuccess ? (
                <span className="text-emerald-700 font-semibold inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>সেটিংস সংরক্ষিত হয়েছে</span>
                </span>
              ) : (
                <span className="text-slate-400">পরিবর্তনগুলো রসিদ ও POS-এ সাথে সাথে কার্যকর হবে</span>
              )}
            </div>

            <button
              type="submit"
              disabled={savingStore}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingStore ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: লোকাল ব্যাকআপ */}
      {activeTab === 'backup' && <LocalBackupPanel />}

      {/* TAB 4: সাপোর্ট (Quick Contact Card + Ticket List with Modals) */}
      {activeTab === 'support' && (
        <div className="space-y-4">
          {!isOnline && (
            <div className="px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 flex items-center gap-2.5 text-xs text-amber-900">
              <WifiOff className="w-4 h-4 text-amber-600 shrink-0" />
              <span>অফলাইন মোডে সংরক্ষিত সাপোর্ট টিকেট ও অ্যাডমিন নোটিশ দেখা যাচ্ছে। নতুন টিকেট বা উত্তর পাঠাতে ইন্টারনেট চালু করুন।</span>
            </div>
          )}
          {/* Priority Support Status Banner */}
          {canUseFeature('priority_support') ? (
            <div className="px-4 py-3 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-blue-900">
                <Headphones className="w-4 h-4 text-blue-600 shrink-0" />
                <div>
                  <span className="font-bold">Priority Support সক্রিয় (Standard Plan)</span>
                  <span className="text-blue-700 ml-1.5">— আপনার সাপোর্ট টিকেট অগ্রাধিকার ভিত্তিতে সমাধান করা হবে।</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 text-xs text-amber-900">
                <Lock className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  <strong>Priority Support</strong> কেবল Standard প্ল্যানে উপলব্ধ। ফ্রি প্ল্যানে সাধারণ সাপোর্ট চালু রয়েছে।
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveScreen('pricing')}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 self-start sm:self-auto"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Upgrade to Standard</span>
              </button>
            </div>
          )}

          {/* Quick Contact Links Card */}
          <div className="bg-white rounded-2xl border border-slate-200/80 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 grid grid-cols-1 sm:grid-cols-3">
            <a
              href={`https://wa.me/8801915647290?text=${encodeURIComponent(
                `আসসালামু আলাইকুম, আমার দোকান: ${storeInfo.name} (${storeInfo.branch}), ফোন: ${storeInfo.phone || 'N/A'}। সহায়তা প্রয়োজন:`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="p-4 hover:bg-slate-50/80 transition-colors flex items-center justify-between gap-3 group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <MessageCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-slate-900">WhatsApp চ্যাট</p>
                  <p className="text-[11px] text-slate-500 font-mono tabular-nums truncate">01915647290</p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-700 shrink-0" />
            </a>

            <a
              href="tel:+8801915647290"
              className="p-4 hover:bg-slate-50/80 transition-colors flex items-center justify-between gap-3 group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Phone className="w-4 h-4 text-blue-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-slate-900">হটলাইনে কল</p>
                  <p className="text-[11px] text-slate-500 font-mono tabular-nums truncate">
                    01915647290
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-700 shrink-0" />
            </a>

            <a
              href={`mailto:zumooflex.official@gmail.com?subject=${encodeURIComponent(
                `Support Request - ${storeInfo.name}`
              )}`}
              className="p-4 hover:bg-slate-50/80 transition-colors flex items-center justify-between gap-3 group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Mail className="w-4 h-4 text-slate-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-slate-900">ইমেইল পাঠান</p>
                  <p className="text-[11px] text-slate-500 truncate">zumooflex.official@gmail.com</p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-700 shrink-0" />
            </a>
          </div>

          {ticketFeedback && (
            <div className="px-4 py-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{ticketFeedback}</span>
            </div>
          )}

          {/* Admin Notices & Announcements Inbox */}
          <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Bell className="w-4 h-4 text-blue-600 shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm sm:text-base font-bold text-slate-900">
                      অ্যাডমিন নোটিশ ({adminNotices.length})
                    </h2>
                    {unreadNoticesCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-bold font-mono tabular-nums">
                        {unreadNoticesCount} অপঠিত
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    অ্যাডমিনের পাঠানো জরুরি ঘোষণা ও বার্তা এখানে দেখতে ও পড়তে পারবেন
                  </p>
                </div>
              </div>
              {unreadNoticesCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllNoticesRead}
                  className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>সব পঠিত করুন</span>
                </button>
              )}
            </div>

            {noticesLoading ? (
              <div className="py-8 text-center text-xs text-slate-400">
                <RefreshCw className="w-4 h-4 animate-spin mx-auto mb-1.5 text-blue-600" />
                <span>নোটিশ লোড হচ্ছে...</span>
              </div>
            ) : adminNotices.length === 0 ? (
              <div className="py-8 px-4 text-center">
                <Bell className="w-6 h-6 text-slate-300 mx-auto mb-1.5" />
                <p className="text-xs font-semibold text-slate-600">অ্যাডমিনের কোনো নোটিশ নেই</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {adminNotices.map((n) => {
                  const nId = n._id || n.id;
                  const isRead = Boolean(n.isRead);
                  return (
                    <div
                      key={nId}
                      onClick={() => handleOpenAdminNotice(n)}
                      className={`px-5 py-3.5 cursor-pointer transition-colors flex items-center justify-between gap-4 ${
                        isRead ? 'bg-white hover:bg-slate-50/80' : 'bg-blue-50/40 hover:bg-blue-50/80'
                      }`}
                    >
                      <div className="min-w-0 space-y-1 flex-1">
                        <div className="flex items-center gap-2 text-[11px] flex-wrap">
                          {!isRead && (
                            <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />
                          )}
                          <span
                            className={`font-semibold ${
                              n.priority === 'urgent'
                                ? 'text-rose-600'
                                : n.priority === 'warning'
                                ? 'text-amber-700'
                                : 'text-blue-600'
                            }`}
                          >
                            {n.priority === 'urgent'
                              ? 'জরুরি'
                              : n.priority === 'warning'
                              ? 'সতর্কতা'
                              : 'তথ্য'}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="text-slate-500">{n.senderName || 'SuperAdmin'}</span>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="font-mono tabular-nums text-slate-400">
                            {formatDateTime(n.createdAt)}
                          </span>
                        </div>
                        <p className={`text-xs sm:text-sm truncate ${isRead ? 'font-medium text-slate-700' : 'font-bold text-slate-900'}`}>
                          {n.title}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          {n.message}
                        </p>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        {isRead ? (
                          <span className="text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-1">
                            <CheckCheck className="w-3.5 h-3.5 text-emerald-600" />
                            <span>পঠিত</span>
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md bg-blue-100 text-blue-700 text-[11px] font-bold">
                            নতুন
                          </span>
                        )}
                        <ChevronRight className="w-4 h-4 text-slate-400" />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Support Tickets List Card */}
          <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  সাপোর্ট টিকেট ({supportTickets.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  যেকোনো সমস্যা জানাতে নতুন টিকেট খুলুন বা আগের টিকেটে উত্তর দেখুন
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTicketError(null);
                  setNewTicketModalOpen(true);
                }}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>নতুন টিকেট</span>
              </button>
            </div>

            {supportLoading ? (
              <div className="py-10 text-center text-xs text-slate-400">
                <RefreshCw className="w-4 h-4 animate-spin mx-auto mb-1.5 text-blue-600" />
                <span>টিকেট লোড হচ্ছে...</span>
              </div>
            ) : supportTickets.length === 0 ? (
              <div className="py-12 px-4 text-center">
                <FileText className="w-7 h-7 text-slate-300 mx-auto mb-2" />
                <p className="text-xs sm:text-sm font-semibold text-slate-700">
                  কোনো সাপোর্ট টিকেট নেই
                </p>
                <p className="text-xs text-slate-400 mt-0.5">
                  প্রশ্ন বা কারিগরি সহায়তার জন্য নতুন টিকেট জমা দিন
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setTicketError(null);
                    setNewTicketModalOpen(true);
                  }}
                  className="mt-3 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>নতুন টিকেট খুলুন</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {supportTickets.map((t) => {
                  const ticketId = t._id || t.id || '';
                  const shortId = ticketId.slice(-6).toUpperCase();
                  const lastMsg =
                    t.messages && t.messages.length > 0
                      ? t.messages[t.messages.length - 1].text
                      : t.message || '';

                  return (
                    <div
                      key={ticketId}
                      onClick={() => setSelectedTicketForChat(t)}
                      className="px-5 py-3.5 hover:bg-slate-50/80 cursor-pointer transition-colors flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 text-[11px] text-slate-400 flex-wrap">
                          <span className="font-mono font-bold text-blue-600">#{shortId}</span>
                          {t.category && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-600 font-medium">{t.category}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{formatDate(t.createdAt)}</span>
                        </div>
                        <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                          {t.subject}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          {lastMsg || 'বিস্তারিত দেখতে ক্লিক করুন'}
                        </p>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right">
                          <span
                            className={`text-[11px] font-semibold block ${
                              t.status === 'resolved'
                                ? 'text-emerald-700'
                                : t.status === 'in_progress'
                                ? 'text-blue-600'
                                : 'text-amber-700'
                            }`}
                          >
                            {t.status === 'resolved'
                              ? 'সমাধানকৃত'
                              : t.status === 'in_progress'
                              ? 'প্রক্রিয়াধীন'
                              : 'খোলা'}
                          </span>
                          <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                            {t.messages?.length || 1} বার্তা
                          </span>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-400" />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 2: NEW SUPPORT TICKET */}
      {newTicketModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl p-5 sm:p-6 shadow-2xl border border-slate-200 w-full max-w-md space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Headphones className="w-4 h-4 text-blue-600" />
                <h3 className="font-bold text-slate-900 text-sm sm:text-base">
                  নতুন সাপোর্ট টিকেট
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setNewTicketModalOpen(false)}
                aria-label="বন্ধ করুন"
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateTicket} className="space-y-3.5 text-xs">
              {ticketError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{ticketError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    বিষয় / বিভাগ
                  </label>
                  <select
                    value={ticketCategory}
                    onChange={(e) => setTicketCategory(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500"
                  >
                    <option value="POS ও বিলিং">POS ও বিলিং</option>
                    <option value="থার্মাল প্রিন্টার">থার্মাল প্রিন্টার</option>
                    <option value="পণ্য ও স্টক">পণ্য ও স্টক</option>
                    <option value="সাবস্ক্রিপশন ও পেমেন্ট">সাবস্ক্রিপশন ও পেমেন্ট</option>
                    <option value="দোকান সেটিংস">দোকান সেটিংস</option>
                    <option value="অন্যান্য">অন্যান্য</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    যোগাযোগ নম্বর
                  </label>
                  <input
                    type="tel"
                    value={ticketPhone}
                    onChange={(e) => setTicketPhone(e.target.value)}
                    placeholder="017XXXXXXXX"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  শিরোনাম <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  placeholder="যেমন: প্রিন্টারে রসিদ ছোট দেখাচ্ছে"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  বিস্তারিত বিবরণ <span className="text-rose-500">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  value={ticketMessage}
                  onChange={(e) => setTicketMessage(e.target.value)}
                  placeholder="আপনার সমস্যাটি বিস্তারিত লিখুন..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setNewTicketModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-xl text-slate-600 font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={ticketSubmitting}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {ticketSubmitting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>পাঠানো হচ্ছে...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>জমা দিন</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: SUPPORT TICKET CHAT */}
      {selectedTicketForChat && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl p-5 sm:p-6 shadow-2xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="min-w-0 pr-3">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono font-bold text-blue-600">
                    #{(selectedTicketForChat._id || selectedTicketForChat.id || '').slice(-6).toUpperCase()}
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span
                    className={`font-semibold ${
                      selectedTicketForChat.status === 'resolved'
                        ? 'text-emerald-700'
                        : selectedTicketForChat.status === 'in_progress'
                        ? 'text-blue-600'
                        : 'text-amber-700'
                    }`}
                  >
                    {selectedTicketForChat.status === 'resolved'
                      ? 'সমাধানকৃত'
                      : selectedTicketForChat.status === 'in_progress'
                      ? 'প্রক্রিয়াধীন'
                      : 'খোলা'}
                  </span>
                </div>
                <h3 className="font-bold text-slate-900 text-sm sm:text-base mt-0.5 truncate">
                  {selectedTicketForChat.subject}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTicketForChat(null)}
                aria-label="বন্ধ করুন"
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-4 space-y-3 pr-1">
              {!selectedTicketForChat.messages || selectedTicketForChat.messages.length === 0 ? (
                <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-100 text-xs">
                  <div className="flex items-center justify-between font-semibold text-slate-700 mb-1">
                    <span>{selectedTicketForChat.ownerName || 'আপনি'}</span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                      {formatDateTime(selectedTicketForChat.createdAt)}
                    </span>
                  </div>
                  <p className="text-slate-600 leading-relaxed whitespace-pre-wrap">
                    {selectedTicketForChat.message || 'কোনো বার্তা নেই'}
                  </p>
                </div>
              ) : (
                selectedTicketForChat.messages.map((msg, i) => {
                  const isOwner = msg.senderRole === 'Owner' || msg.sender === storeInfo.name;
                  return (
                    <div
                      key={msg.id || i}
                      className={`flex flex-col ${isOwner ? 'items-end' : 'items-start'}`}
                    >
                      <div className="flex items-center gap-1.5 mb-1 px-1 text-[11px] text-slate-400">
                        <span className="font-semibold text-slate-600">
                          {isOwner ? 'আপনি' : msg.sender || 'সাপোর্ট'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatDateTime(msg.timestamp)}</span>
                      </div>
                      <div
                        className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap ${
                          isOwner
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 text-slate-800 border border-slate-200/80'
                        }`}
                      >
                        {msg.text}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {ownerReplyError && (
              <div className="mb-2 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                <span>{ownerReplyError}</span>
              </div>
            )}

            <form onSubmit={handleSendOwnerReply} className="pt-3 border-t border-slate-100 flex gap-2">
              <input
                type="text"
                value={ownerReplyText}
                onChange={(e) => setOwnerReplyText(e.target.value)}
                placeholder="উত্তর লিখুন..."
                disabled={ownerReplySubmitting}
                className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={ownerReplySubmitting || !ownerReplyText.trim()}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {ownerReplySubmitting ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>পাঠান</span>
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: ADMIN NOTICE READER */}
      {selectedAdminNotice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                      selectedAdminNotice.priority === 'urgent'
                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                        : selectedAdminNotice.priority === 'warning'
                        ? 'bg-amber-50 text-amber-700 border border-amber-200'
                        : 'bg-blue-50 text-blue-700 border border-blue-200'
                    }`}
                  >
                    {selectedAdminNotice.priority === 'urgent'
                      ? 'জরুরি নোটিশ'
                      : selectedAdminNotice.priority === 'warning'
                      ? 'সতর্কতা'
                      : 'অ্যাডমিন বার্তা'}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                    <CheckCheck className="w-3.5 h-3.5 text-emerald-600" />
                    <span>পঠিত</span>
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900 leading-snug">
                  {selectedAdminNotice.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAdminNotice(null)}
                aria-label="বন্ধ করুন"
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="flex items-center justify-between text-[11px] text-slate-500 pb-3 border-b border-slate-100">
                <span>প্রেরক: {selectedAdminNotice.senderName || 'SuperAdmin'}</span>
                <span className="font-mono tabular-nums">{formatDateTime(selectedAdminNotice.createdAt)}</span>
              </div>

              <div className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap max-h-72 overflow-y-auto">
                {selectedAdminNotice.message}
              </div>

              {selectedAdminNotice.readAt && (
                <p className="text-[11px] text-slate-400 font-mono tabular-nums pt-2 border-t border-slate-100">
                  পঠিত সময়: {formatDateTime(selectedAdminNotice.readAt)}
                </p>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedAdminNotice(null)}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
