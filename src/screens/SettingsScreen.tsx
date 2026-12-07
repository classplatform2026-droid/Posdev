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
  KeyRound,
  Clock,
  CreditCard,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Copy,
  Wallet,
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
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { api } from '../services/api';
import { subscribeToRealtimeEvent } from '../services/socket';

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
    refreshStoreInfo,
    subscriptionExpired,
    isFeatureEnabled,
  } = usePos();

  const [activeTab, setActiveTab] = useState<'profile' | 'store' | 'subscription' | 'support'>(() => {
    if (
      typeof window !== 'undefined' &&
      (window.location.hash === '#store' || window.location.search.includes('tab=store'))
    ) {
      return 'store';
    }
    if (
      typeof window !== 'undefined' &&
      (window.location.hash === '#subscription' || window.location.search.includes('tab=subscription'))
    ) {
      return 'subscription';
    }
    if (
      typeof window !== 'undefined' &&
      (window.location.hash === '#support' || window.location.search.includes('tab=support'))
    ) {
      return 'support';
    }
    return 'profile';
  });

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
  const [savingStore, setSavingStore] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

  useEffect(() => {
    if (storeInfo) {
      setStoreName(storeInfo.name || '');
      setBranch(storeInfo.branch || '');
      setAddress(storeInfo.address || '');
      setCurrency(storeInfo.currency || '৳');
      setTaxRate((storeInfo.taxRate ?? 0).toString());
      setReceiptFooter(storeInfo.receiptFooter || '');
      setPrinterSize(storeInfo.printerSize || '80mm');
    }
  }, [storeInfo]);

  // Subscription & Payments State
  const [payments, setPayments] = useState<any[]>([]);
  const [availablePlans, setAvailablePlans] = useState<any[]>([]);
  const [paymentsLoading, setPaymentsLoading] = useState(false);
  const [selectedDurationMonths, setSelectedDurationMonths] = useState<number>(1);
  const [selectedMethod, setSelectedMethod] = useState<'bKash' | 'Nagad' | 'Rocket' | 'Bank'>('bKash');
  const [senderPhone, setSenderPhone] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [paymentFeedback, setPaymentFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [refreshingSubscription, setRefreshingSubscription] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);

  // Support & Tickets State
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>([]);
  const [supportLoading, setSupportLoading] = useState(false);
  const [newTicketModalOpen, setNewTicketModalOpen] = useState(false);
  const [selectedTicketForChat, setSelectedTicketForChat] = useState<SupportTicket | null>(null);
  const [ownerReplyText, setOwnerReplyText] = useState('');
  const [ownerReplySubmitting, setOwnerReplySubmitting] = useState(false);
  const [ticketCategory, setTicketCategory] = useState('POS ও বিলিং');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');
  const [ticketPhone, setTicketPhone] = useState(storeInfo.phone || '');
  const [ticketSubmitting, setTicketSubmitting] = useState(false);
  const [ticketError, setTicketError] = useState<string | null>(null);
  const [ticketFeedback, setTicketFeedback] = useState<string | null>(null);
  const [adminNotices, setAdminNotices] = useState<any[]>([]);
  const [noticesLoading, setNoticesLoading] = useState(false);
  const [selectedAdminNotice, setSelectedAdminNotice] = useState<any | null>(null);

  const subMetrics = useMemo(() => {
    const sub = storeInfo.subscription;
    const now = new Date();
    const planName = sub?.plan || 'Trial';
    const isTrial = planName.toLowerCase().includes('trial');
    const startDate = sub?.startDate
      ? new Date(sub.startDate)
      : (storeInfo as any).createdAt
      ? new Date((storeInfo as any).createdAt)
      : new Date(now.getTime() - (isTrial ? 0 : 14) * 86400000);
    const expiryDate = sub?.expiryDate
      ? new Date(sub.expiryDate)
      : new Date(startDate.getTime() + (isTrial ? 14 : 30) * 86400000);

    const activeMs = Math.max(0, now.getTime() - startDate.getTime());
    const daysActive = Math.floor(activeMs / (1000 * 60 * 60 * 24));
    const remainingMs = expiryDate.getTime() - now.getTime();
    const daysRemaining = Math.ceil(remainingMs / (1000 * 60 * 60 * 24));
    const totalCycleDays = Math.max(
      1,
      Math.round((expiryDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24))
    );
    const percentElapsed = Math.min(100, Math.max(0, Math.round((daysActive / totalCycleDays) * 100)));

    const isExpired = sub?.status === 'expired' || subscriptionExpired || daysRemaining <= 0;
    const isExpiringSoon = !isExpired && daysRemaining <= 7;

    return {
      sub,
      planName,
      isTrial,
      startDate,
      expiryDate,
      daysActive,
      daysRemaining: Math.max(0, daysRemaining),
      percentElapsed,
      isExpired,
      isExpiringSoon,
    };
  }, [storeInfo.subscription, (storeInfo as any).createdAt, subscriptionExpired]);

  const fetchPayments = async () => {
    setPaymentsLoading(true);
    try {
      const res = await api.getStorePayments();
      if (res && res.payments) {
        setPayments(res.payments);
      }
    } catch (err: any) {
      console.warn('Failed to load store payments:', err.message);
    } finally {
      setPaymentsLoading(false);
    }
  };

  const fetchPlans = async () => {
    try {
      const res = await api.getStorePlans();
      if (res && res.plans && res.plans.length > 0) {
        setAvailablePlans(res.plans);
      }
    } catch {
      // safe fallback
    }
  };

  const handleRefreshSubscription = async () => {
    setRefreshingSubscription(true);
    try {
      if (refreshStoreInfo) await refreshStoreInfo();
      await fetchPayments();
      await fetchPlans();
    } finally {
      setRefreshingSubscription(false);
    }
  };

  const fetchSupportTickets = async () => {
    setSupportLoading(true);
    try {
      const res = await api.getStoreSupportTickets();
      if (res && res.tickets) {
        setSupportTickets(res.tickets);
        if (selectedTicketForChat) {
          const fresh = res.tickets.find(
            (t: any) => (t._id || t.id) === (selectedTicketForChat._id || selectedTicketForChat.id)
          );
          if (fresh) setSelectedTicketForChat(fresh);
        }
      }
    } catch (err: any) {
      console.warn('Failed to load support tickets:', err.message);
    } finally {
      setSupportLoading(false);
    }
  };

  const fetchAdminNotices = async () => {
    setNoticesLoading(true);
    try {
      const res = await api.getStoreNotices();
      if (res && res.notices) {
        setAdminNotices(res.notices);
      }
    } catch {
      // safe fallback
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
    if (activeTab === 'subscription') {
      fetchPayments();
      fetchPlans();
    }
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
      const hash = window.location.hash;
      if (hash === '#support') setActiveTab('support');
      else if (hash === '#subscription') setActiveTab('subscription');
      else if (hash === '#store') setActiveTab('store');
      else if (hash === '#profile') setActiveTab('profile');
    };
    const handleCustomTabEvent = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail === 'profile' || detail === 'store' || detail === 'subscription' || detail === 'support') {
        setActiveTab(detail);
      }
    };
    window.addEventListener('hashchange', syncTabFromLocation);
    window.addEventListener('shoppos:open_settings_tab', handleCustomTabEvent);

    const unsubTicket = subscribeToRealtimeEvent('TICKET_UPDATED', (data: any) => {
      if (data?.ticket) {
        const incoming = data.ticket;
        const incomingId = incoming._id || incoming.id;
        setSupportTickets((prev) => {
          const exists = prev.some((t) => (t._id || t.id) === incomingId);
          if (exists) {
            return prev.map((t) => ((t._id || t.id) === incomingId ? incoming : t));
          }
          return [incoming, ...prev];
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
        if (incomingId && prev.some((n) => (n._id || n.id) === incomingId)) {
          return prev;
        }
        return [incoming, ...prev];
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
      window.removeEventListener('shoppos:open_settings_tab', handleCustomTabEvent);
      window.removeEventListener('shoppos:notices_read_sync', handleNoticeReadSync);
      unsubTicket();
      unsubAdminNotice();
    };
  }, [storeInfo?.id, currentUser?.storeId]);

  const copyToClipboard = (text: string, key: string) => {
    try {
      navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // fallback
    }
  };

  const standardMonthlyPrice = useMemo(() => {
    const found = availablePlans.find((p) => p.name?.toLowerCase() === 'standard');
    if (found && typeof found.price === 'number' && found.price > 0) return found.price;
    return 999;
  }, [availablePlans]);

  const calculateTotalAmount = (baseMonthlyPrice: number, months: number) => {
    const rawTotal = baseMonthlyPrice * months;
    if (months === 3) return Math.round(rawTotal * 0.95);
    if (months === 6) return Math.round(rawTotal * 0.9);
    if (months >= 12) return Math.round(rawTotal * 0.8);
    return rawTotal;
  };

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
    try {
      await updateStoreInfo({
        name: storeName.trim(),
        branch: branch.trim(),
        address: address.trim(),
        currency: currency.trim() || '৳',
        taxRate: parseFloat(taxRate) || 0,
        receiptFooter: receiptFooter.trim(),
        printerSize,
      });
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 2500);
    } finally {
      setSavingStore(false);
    }
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transactionId.trim()) {
      setPaymentFeedback({
        type: 'error',
        message: 'পেমেন্ট ট্রানজেকশন আইডি (TrxID) অবশ্যই দিতে হবে।',
      });
      return;
    }
    if (!senderPhone.trim()) {
      setPaymentFeedback({
        type: 'error',
        message: 'যে নম্বর থেকে টাকা পাঠিয়েছেন তা লিখুন।',
      });
      return;
    }

    const amount = calculateTotalAmount(standardMonthlyPrice, selectedDurationMonths);

    setPaymentSubmitting(true);
    setPaymentFeedback(null);
    try {
      const res = await api.submitStorePayment({
        method: selectedMethod,
        transactionId: transactionId.trim().toUpperCase(),
        amount,
        senderPhone: senderPhone.trim(),
        durationMonths: selectedDurationMonths,
        plan: 'Standard',
        notes:
          paymentNotes.trim() ||
          `${subMetrics.isTrial ? 'Trial upgrade to Standard' : 'Standard subscription renewal'} for ${selectedDurationMonths} month(s)`,
      });

      if (res && res.success) {
        setPaymentFeedback({
          type: 'success',
          message: `পেমেন্ট রিকোয়েস্ট জমা হয়েছে (TrxID: ${transactionId.trim().toUpperCase()})। অ্যাডমিন যাচাই করে সক্রিয় করবেন।`,
        });
        setPaymentModalOpen(false);
        setTransactionId('');
        setSenderPhone('');
        setPaymentNotes('');
        await fetchPayments();
        if (refreshStoreInfo) await refreshStoreInfo();
      } else {
        setPaymentFeedback({
          type: 'error',
          message: 'পেমেন্ট জমা দেওয়া যায়নি। আবার চেষ্টা করুন।',
        });
      }
    } catch (err: any) {
      setPaymentFeedback({
        type: 'error',
        message: err.message || 'পেমেন্ট জমা দিতে সমস্যা হয়েছে।',
      });
    } finally {
      setPaymentSubmitting(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketSubject.trim() || !ticketMessage.trim()) return;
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
      setTicketError(err.message || 'টিকেট তৈরি করতে সমস্যা হয়েছে।');
    } finally {
      setTicketSubmitting(false);
    }
  };

  const handleSendOwnerReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicketForChat || !ownerReplyText.trim()) return;
    const ticketId = selectedTicketForChat._id || selectedTicketForChat.id;
    if (!ticketId) return;

    setOwnerReplySubmitting(true);
    try {
      const res = await api.sendStoreSupportReply(ticketId, ownerReplyText.trim());
      if (res && res.ticket) {
        setSelectedTicketForChat(res.ticket);
        setOwnerReplyText('');
        await fetchSupportTickets();
      }
    } catch (err: any) {
      console.warn('Failed to send reply:', err.message);
    } finally {
      setOwnerReplySubmitting(false);
    }
  };

  const tabs = [
    { id: 'profile' as const, label: 'প্রোফাইল', icon: User },
    { id: 'store' as const, label: 'দোকান ও প্রিন্টার', icon: Store },
    {
      id: 'subscription' as const,
      label: 'সাবস্ক্রিপশন',
      icon: CreditCard,
      hint: subMetrics.isExpired
        ? 'মেয়াদ শেষ'
        : subMetrics.isExpiringSoon
        ? `${subMetrics.daysRemaining} দিন`
        : null,
      hintTone: subMetrics.isExpired ? 'text-rose-600' : 'text-amber-600',
    },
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
      {/* 4 Clean Segmented Tabs */}
      <div className="flex items-center justify-start">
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
          </div>

          {/* Section 3: রসিদ প্রিন্টার */}
          <div className="pt-5 border-t border-slate-100 space-y-3.5">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">রসিদ প্রিন্টারের মাপ</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                ক্যাশমেমো প্রিন্ট করার জন্য থার্মাল রোল বা A4 কাগজের মাপ বেছে নিন
              </p>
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
          </div>

          {/* Single Footer Save Action */}
          <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
            <div className="text-xs">
              {savedSuccess ? (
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

      {/* TAB 2: সাবস্ক্রিপশন (Compact Summary Card + Clean Payment History) */}
      {activeTab === 'subscription' && (
        <div className="space-y-4">
          {paymentFeedback && (
            <div
              className={`px-4 py-3 rounded-2xl border text-xs font-medium flex items-center justify-between gap-3 ${
                paymentFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2">
                {paymentFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{paymentFeedback.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setPaymentFeedback(null)}
                aria-label="বার্তা বন্ধ করুন"
                className="text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Compact Subscription Summary Card */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs">
                  <span
                    className={`font-semibold inline-flex items-center gap-1 ${
                      subMetrics.isExpired
                        ? 'text-rose-600'
                        : subMetrics.isExpiringSoon
                        ? 'text-amber-600'
                        : 'text-emerald-700'
                    }`}
                  >
                    {subMetrics.isExpired ? (
                      <AlertCircle className="w-3.5 h-3.5" />
                    ) : subMetrics.isExpiringSoon ? (
                      <Clock className="w-3.5 h-3.5" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {subMetrics.isExpired
                        ? 'মেয়াদোত্তীর্ণ'
                        : subMetrics.isExpiringSoon
                        ? `মেয়াদ শীঘ্রই শেষ (${subMetrics.daysRemaining} দিন বাকি)`
                        : 'সক্রিয়'}
                    </span>
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="text-slate-500 font-mono tabular-nums">
                    শেষ তারিখ: {formatDate(subMetrics.expiryDate)}
                  </span>
                </div>
                <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                  {subMetrics.isTrial ? 'ফ্রি ট্রায়াল প্ল্যান (১৪ দিন)' : 'স্ট্যান্ডার্ড প্ল্যান'}
                </h2>
              </div>

              <div className="flex items-center gap-2 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={handleRefreshSubscription}
                  disabled={refreshingSubscription}
                  title="তথ্য রিফ্রেশ করুন"
                  className="p-2 bg-white hover:bg-slate-50 border border-slate-200/80 text-slate-600 rounded-xl transition-colors cursor-pointer"
                >
                  <RefreshCw
                    className={`w-4 h-4 ${refreshingSubscription ? 'animate-spin text-blue-600' : ''}`}
                  />
                </button>
                {isFeatureEnabled('feat_online_payment') ? (
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentFeedback(null);
                      setPaymentModalOpen(true);
                    }}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{subMetrics.isTrial ? 'প্ল্যান আপগ্রেড করুন' : 'নতুন পেমেন্ট যোগ করুন'}</span>
                  </button>
                ) : (
                  <span className="text-xs text-slate-500 inline-flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5" />
                    <span>অনলাইন পেমেন্ট বন্ধ</span>
                  </span>
                )}
              </div>
            </div>

            {/* Unboxed 3-Metric Hairline Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
              <div className="pb-3 sm:pb-0 sm:pr-5">
                <span className="text-xs text-slate-500">চলতি প্ল্যান সক্রিয়</span>
                <p className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">
                  {subMetrics.daysActive} দিন
                </p>
                <span className="text-[11px] text-slate-400">
                  শুরু: {formatDate(subMetrics.startDate)}
                </span>
              </div>

              <div className="py-3 sm:py-0 sm:px-5">
                <span className="text-xs text-slate-500">মেয়াদ বাকি</span>
                <p
                  className={`text-xl font-bold font-mono tabular-nums mt-1 ${
                    subMetrics.isExpired
                      ? 'text-rose-600'
                      : subMetrics.isExpiringSoon
                      ? 'text-amber-600'
                      : 'text-slate-900'
                  }`}
                >
                  {subMetrics.isExpired ? '০ দিন' : `${subMetrics.daysRemaining} দিন`}
                </p>
                <span className="text-[11px] text-slate-400">
                  মেয়াদ শেষ: {formatDate(subMetrics.expiryDate)}
                </span>
              </div>

              <div className="pt-3 sm:pt-0 sm:pl-5">
                <span className="text-xs text-slate-500">প্যাকেজ মূল্য</span>
                <p className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">
                  {subMetrics.isTrial ? '৳ ০' : `৳ ${storeInfo.subscription?.amount || standardMonthlyPrice}`}
                  <span className="text-xs font-sans font-medium text-slate-400 ml-1">
                    {subMetrics.isTrial
                      ? '· ফ্রি'
                      : `/ ${storeInfo.subscription?.billingCycle === 'yearly' ? 'বছর' : 'মাস'}`}
                  </span>
                </p>
                <span className="text-[11px] text-slate-400">
                  ফুল POS ও আনলিমিটেড রিপোর্ট
                </span>
              </div>
            </div>

            {/* Subtle Progress Bar */}
            <div className="space-y-1.5">
              <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    subMetrics.isExpired
                      ? 'bg-rose-500'
                      : subMetrics.isExpiringSoon
                      ? 'bg-amber-500'
                      : 'bg-blue-600'
                  }`}
                  style={{ width: `${subMetrics.percentElapsed}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
                <span>{subMetrics.percentElapsed}% সময় অতিবাহিত</span>
                <span>{subMetrics.daysRemaining} দিন অবশিষ্ট</span>
              </div>
            </div>
          </div>

          {/* Payment History Card */}
          <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">পেমেন্ট ইতিহাস</h3>
              <span className="text-xs text-slate-400 font-mono tabular-nums">
                মোট {payments.length}টি
              </span>
            </div>

            {paymentsLoading ? (
              <div className="py-10 text-center text-xs text-slate-400">
                <RefreshCw className="w-4 h-4 animate-spin mx-auto mb-1.5 text-blue-600" />
                <span>পেমেন্ট তথ্য লোড হচ্ছে...</span>
              </div>
            ) : payments.length === 0 ? (
              <div className="py-10 px-4 text-center">
                <CreditCard className="w-6 h-6 text-slate-300 mx-auto mb-2" />
                <p className="text-xs font-semibold text-slate-600">এখনো কোনো পেমেন্ট রেকর্ড নেই</p>
                {isFeatureEnabled('feat_online_payment') && (
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentFeedback(null);
                      setPaymentModalOpen(true);
                    }}
                    className="mt-2.5 text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                  >
                    + প্রথম পেমেন্ট জমা দিন
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50/70 text-slate-500 font-semibold border-b border-slate-100">
                    <tr>
                      <th className="px-5 py-2.5">তারিখ ও সময়</th>
                      <th className="px-5 py-2.5">TrxID</th>
                      <th className="px-5 py-2.5">মাধ্যম</th>
                      <th className="px-5 py-2.5 text-right">পরিমাণ</th>
                      <th className="px-5 py-2.5 text-right">স্ট্যাটাস</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payments.map((p) => (
                      <tr key={p._id || p.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="px-5 py-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {formatDateTime(p.submittedAt || p.createdAt)}
                        </td>
                        <td className="px-5 py-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                          {p.transactionId}
                        </td>
                        <td className="px-5 py-3 text-slate-700">{p.method}</td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums font-bold text-slate-900">
                          ৳ {Number(p.amount || 0).toLocaleString()}
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap font-semibold">
                          {p.status === 'approved' && (
                            <span className="text-emerald-700">অনুমোদিত</span>
                          )}
                          {p.status === 'pending' && (
                            <span className="text-amber-700">অপেক্ষমাণ</span>
                          )}
                          {p.status === 'rejected' && (
                            <span className="text-rose-600">বাতিল</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: সাপোর্ট (Quick Contact Card + Ticket List with Modals) */}
      {activeTab === 'support' && (
        <div className="space-y-4">
          {/* Quick Contact Links Card */}
          <div className="bg-white rounded-2xl border border-slate-200/80 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 grid grid-cols-1 sm:grid-cols-3">
            <a
              href={`https://wa.me/8801700000000?text=${encodeURIComponent(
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
                  <p className="text-[11px] text-slate-500 truncate">তাৎক্ষণিক সহায়তা</p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-700 shrink-0" />
            </a>

            <a
              href="tel:+8801700000000"
              className="p-4 hover:bg-slate-50/80 transition-colors flex items-center justify-between gap-3 group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Phone className="w-4 h-4 text-blue-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-slate-900">হটলাইনে কল</p>
                  <p className="text-[11px] text-slate-500 font-mono tabular-nums truncate">
                    +880 1700-000000
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-700 shrink-0" />
            </a>

            <a
              href={`mailto:support@shoppos.cloud?subject=${encodeURIComponent(
                `Support Request - ${storeInfo.name}`
              )}`}
              className="p-4 hover:bg-slate-50/80 transition-colors flex items-center justify-between gap-3 group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Mail className="w-4 h-4 text-slate-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-slate-900">ইমেইল পাঠান</p>
                  <p className="text-[11px] text-slate-500 truncate">support@shoppos.cloud</p>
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

      {/* MODAL 1: ADD NEW PAYMENT */}
      {paymentModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl p-5 sm:p-6 shadow-2xl border border-slate-200 w-full max-w-md max-h-[92vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-blue-600" />
                <h3 className="font-bold text-slate-900 text-sm sm:text-base">
                  সাবস্ক্রিপশন পেমেন্ট
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPaymentModalOpen(false)}
                aria-label="বন্ধ করুন"
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handlePaymentSubmit} className="space-y-4 text-xs">
              <div className="flex items-center justify-between py-2.5 px-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                <div>
                  <span className="text-[11px] text-slate-500 block">
                    {subMetrics.isTrial ? 'স্ট্যান্ডার্ড প্ল্যানে আপগ্রেড' : 'স্ট্যান্ডার্ড প্ল্যান নবায়ন'}
                  </span>
                  <span className="text-xs font-bold text-slate-900">
                    ৳ {standardMonthlyPrice} / মাস
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-slate-500 block">মোট প্রদেয়</span>
                  <span className="text-base font-bold font-mono tabular-nums text-blue-600">
                    ৳ {calculateTotalAmount(standardMonthlyPrice, selectedDurationMonths).toLocaleString()}
                  </span>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  মেয়াদ নির্বাচন করুন
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { months: 1, label: '১ মাস', badge: null },
                    { months: 3, label: '৩ মাস', badge: '৫% ছাড়' },
                    { months: 6, label: '৬ মাস', badge: '১০% ছাড়' },
                    { months: 12, label: '১ বছর', badge: '২০% ছাড়' },
                  ].map((d) => {
                    const isSelected = selectedDurationMonths === d.months;
                    return (
                      <button
                        key={d.months}
                        type="button"
                        onClick={() => setSelectedDurationMonths(d.months)}
                        className={`py-2 px-1 rounded-xl border text-center font-semibold text-[11px] transition-colors cursor-pointer ${
                          isSelected
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <span className="block">{d.label}</span>
                        {d.badge && (
                          <span
                            className={`text-[10px] block mt-0.5 ${
                              isSelected ? 'text-blue-100' : 'text-emerald-600'
                            }`}
                          >
                            {d.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  পেমেন্ট মাধ্যম
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['bKash', 'Nagad', 'Rocket', 'Bank'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setSelectedMethod(m)}
                      className={`py-2 px-1 rounded-xl border text-center font-semibold text-xs transition-colors cursor-pointer ${
                        selectedMethod === m
                          ? 'border-blue-600 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-900 text-white flex items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] text-slate-400 block">
                    {selectedMethod === 'Bank'
                      ? 'ব্যাংক অ্যাকাউন্ট নম্বর'
                      : `${selectedMethod} পার্সোনাল (Send Money)`}
                  </span>
                  <span className="font-mono tabular-nums font-bold text-sm text-amber-300">
                    {selectedMethod === 'Bank'
                      ? '1502-8829-1001'
                      : selectedMethod === 'bKash'
                      ? '01798-123456'
                      : selectedMethod === 'Nagad'
                      ? '01898-123456'
                      : '01998-123456-7'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const num =
                      selectedMethod === 'Bank'
                        ? '1502-8829-1001'
                        : selectedMethod === 'bKash'
                        ? '01798123456'
                        : selectedMethod === 'Nagad'
                        ? '01898123456'
                        : '019981234567';
                    copyToClipboard(num, 'modal_payment_num');
                  }}
                  className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors shrink-0 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedKey === 'modal_payment_num' ? 'কপি হয়েছে' : 'কপি'}</span>
                </button>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  প্রেরকের নম্বর <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="tel"
                    required
                    value={senderPhone}
                    onChange={(e) => setSenderPhone(e.target.value)}
                    placeholder="01700000000"
                    className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  ট্রানজেকশন আইডি (TrxID) <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <KeyRound className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={transactionId}
                    onChange={(e) => setTransactionId(e.target.value.toUpperCase())}
                    placeholder="যেমন: 9J8K2LA19"
                    className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-mono font-bold uppercase focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  নোট (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  placeholder="অতিরিক্ত কোনো তথ্য"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPaymentModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-xl text-slate-600 font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={paymentSubmitting}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {paymentSubmitting ? (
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
