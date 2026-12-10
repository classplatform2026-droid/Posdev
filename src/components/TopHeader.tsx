import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Search,
  Bell,
  ShoppingBag,
  Volume2,
  VolumeX,
  PanelLeftClose,
  PanelLeftOpen,
  AlertTriangle,
  CheckCheck,
  ArrowRight,
  X,
  Package,
  Sparkles,
  ScanBarcode,
  WifiOff,
  RefreshCw,
  Headphones,
  MessageSquare,
  Check,
  Clock,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { useScannerBridge } from '../context/ScannerBridgeContext';
import { playSound } from '../utils/sound';
import { ShopMasterLogo } from './ShopMasterLogo';
import { api, invalidateClientCache } from '../services/api';
import {
  cacheSupportTicketsLocally,
  getLocallyCachedSupportTickets,
  cacheAdminNoticesLocally,
  getLocallyCachedAdminNotices,
} from '../services/offlineQueue';
import { subscribeToRealtimeEvent } from '../services/socket';
import { getStorePath, navigateToUrl } from '../utils/router';

interface TopHeaderProps {
  searchPlaceholder?: string;
  searchValue?: string;
  onSearchChange?: (val: string) => void;
  onBarcodeScanClick?: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  searchPlaceholder = 'Search anything...',
  searchValue = '',
  onSearchChange,
  onBarcodeScanClick,
}) => {
  const {
    currentUser,
    activeScreen,
    setActiveScreen,
    cartItemCount,
    setIsMobileCartOpen,
    storeInfo,
    soundEnabled,
    setSoundEnabled,
    isFeatureEnabled,
    isSidebarCollapsed,
    toggleSidebar,
    products,
    isOnline,
    pendingOfflineCount,
    isSyncing,
    syncOfflineNow,
  } = usePos();
  const { isPhoneConnected, connectedDeviceLabel } = useScannerBridge();

  const storageScope = storeInfo?.id || currentUser?.storeId || currentUser?.id || 'default';
  const readStorageKey = `shoppos_read_notifications_${storageScope}`;
  const dismissedStorageKey = `shoppos_dismissed_notifications_${storageScope}`;
  const adminMsgStorageKey = `shoppos_admin_messages_${storageScope}`;

  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationFilter, setNotificationFilter] = useState<'all' | 'stock' | 'support' | 'admin'>('all');
  const [supportTickets, setSupportTickets] = useState<any[]>(
    () => getLocallyCachedSupportTickets(storageScope) || []
  );
  const [storeNotices, setStoreNotices] = useState<any[]>(
    () => getLocallyCachedAdminNotices(storageScope) || []
  );
  const [selectedNoticeToRead, setSelectedNoticeToRead] = useState<any | null>(null);
  const [adminMessages, setAdminMessages] = useState<Array<{
    id: string;
    title: string;
    message: string;
    severity: 'critical' | 'warning' | 'info' | 'success';
    createdAt: string;
    targetTab?: 'subscription' | 'support';
  }>>([]);

  // Read / dismissed notifications stored per-store in localStorage
  const [readNotificationIds, setReadNotificationIds] = useState<Set<string>>(new Set());
  const [dismissedNotificationIds, setDismissedNotificationIds] = useState<Set<string>>(new Set());

  // Sync persisted notification state whenever store/user context changes
  useEffect(() => {
    try {
      const savedRead = localStorage.getItem(readStorageKey);
      setReadNotificationIds(savedRead ? new Set(JSON.parse(savedRead)) : new Set());
    } catch {
      setReadNotificationIds(new Set());
    }
    try {
      const savedDismissed = localStorage.getItem(dismissedStorageKey);
      setDismissedNotificationIds(savedDismissed ? new Set(JSON.parse(savedDismissed)) : new Set());
    } catch {
      setDismissedNotificationIds(new Set());
    }
    try {
      const savedMsgs = localStorage.getItem(adminMsgStorageKey);
      setAdminMessages(savedMsgs ? JSON.parse(savedMsgs) : []);
    } catch {
      setAdminMessages([]);
    }
    const cachedTickets = getLocallyCachedSupportTickets(storageScope);
    if (cachedTickets) setSupportTickets(cachedTickets);
    const cachedNotices = getLocallyCachedAdminNotices(storageScope);
    if (cachedNotices) setStoreNotices(cachedNotices);
  }, [readStorageKey, dismissedStorageKey, adminMsgStorageKey, storageScope]);

  // Automatically re-enable dismissed stock alerts when a product recovers or changes alert tier
  useEffect(() => {
    if (!products || products.length === 0 || dismissedNotificationIds.size === 0) return;
    const productMap = new Map(products.map((p) => [p.id, p]));
    let changed = false;
    const next = new Set(dismissedNotificationIds);

    for (const id of Array.from(next)) {
      if (id.startsWith('stock-out-')) {
        const pid = id.slice('stock-out-'.length);
        const prod = productMap.get(pid);
        if (!prod || prod.stock > 0) {
          next.delete(id);
          changed = true;
        }
      } else if (id.startsWith('stock-low-')) {
        const pid = id.slice('stock-low-'.length);
        const prod = productMap.get(pid);
        if (!prod || prod.stock <= 0 || prod.stock > (prod.lowStockThreshold || 5)) {
          next.delete(id);
          changed = true;
        }
      }
    }

    if (changed) {
      setDismissedNotificationIds(next);
      try {
        localStorage.setItem(dismissedStorageKey, JSON.stringify(Array.from(next)));
      } catch {}
    }
  }, [products, dismissedNotificationIds, dismissedStorageKey]);

  const notificationsRef = useRef<HTMLDivElement>(null);

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        notificationsRef.current &&
        !notificationsRef.current.contains(event.target as Node)
      ) {
        setNotificationsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Load support tickets & notices for notifications & listen for realtime support/admin updates
  useEffect(() => {
    if (!currentUser) {
      setSupportTickets([]);
      setStoreNotices([]);
      return;
    }

    let active = true;
    const loadTicketsAndNotices = async () => {
      if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        const cachedTickets = getLocallyCachedSupportTickets(storageScope);
        const cachedNotices = getLocallyCachedAdminNotices(storageScope);
        if (active && cachedTickets) setSupportTickets(cachedTickets);
        if (active && cachedNotices) setStoreNotices(cachedNotices);
        return;
      }
      try {
        const [ticketRes, noticeRes] = await Promise.all([
          api.getStoreSupportTickets().catch(() => null),
          api.getStoreNotices().catch(() => null),
        ]);
        if (active && ticketRes?.tickets) {
          setSupportTickets(ticketRes.tickets);
          cacheSupportTicketsLocally(ticketRes.tickets, storageScope);
        }
        if (active && noticeRes?.notices) {
          setStoreNotices(noticeRes.notices);
          cacheAdminNoticesLocally(noticeRes.notices, storageScope);
        }
      } catch {
        // Ignore offline/network error
      }
    };

    loadTicketsAndNotices();

    const pushAdminMessage = (msg: {
      id: string;
      title: string;
      message: string;
      severity: 'critical' | 'warning' | 'info' | 'success';
      targetTab?: 'subscription' | 'support';
    }) => {
      setAdminMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        const next = [{ ...msg, createdAt: new Date().toISOString() }, ...prev].slice(0, 15);
        try {
          localStorage.setItem(adminMsgStorageKey, JSON.stringify(next));
        } catch {}
        return next;
      });
    };

    const unsubTicket = subscribeToRealtimeEvent('TICKET_UPDATED', (data: any) => {
      invalidateClientCache('/api/support');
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
          cacheSupportTicketsLocally(next, storageScope);
          return next;
        });
      } else {
        loadTicketsAndNotices();
      }
    });

    const unsubPayApproved = subscribeToRealtimeEvent('PAYMENT_APPROVED', (data: any) => {
      const myStoreId = storeInfo?.id || currentUser?.storeId;
      if (data?.storeId && myStoreId && data.storeId !== myStoreId) return;
      pushAdminMessage({
        id: `admin-pay-ok-${data?.paymentId || (data?.timestamp ? String(data.timestamp).slice(0, 16) : 'latest')}`,
        title: 'অ্যাডমিন বার্তা: পেমেন্ট অনুমোদিত',
        message: data?.message || 'আপনার সাবস্ক্রিপশন পেমেন্ট অনুমোদন করা হয়েছে এবং প্ল্যান সক্রিয় হয়েছে।',
        severity: 'success',
        targetTab: 'subscription',
      });
    });

    const unsubPayRejected = subscribeToRealtimeEvent('PAYMENT_REJECTED', (data: any) => {
      const myStoreId = storeInfo?.id || currentUser?.storeId;
      if (data?.storeId && myStoreId && data.storeId !== myStoreId) return;
      pushAdminMessage({
        id: `admin-pay-rej-${data?.paymentId || (data?.timestamp ? String(data.timestamp).slice(0, 16) : 'latest')}`,
        title: 'অ্যাডমিন বার্তা: পেমেন্ট বাতিল',
        message: data?.reason || data?.message || 'আপনার পেমেন্টটি অ্যাডমিন কর্তৃক বাতিল করা হয়েছে।',
        severity: 'critical',
        targetTab: 'subscription',
      });
    });

    const unsubActivated = subscribeToRealtimeEvent('ACCOUNT_ACTIVATED', (data: any) => {
      const myStoreId = storeInfo?.id || currentUser?.storeId;
      if (data?.storeId && myStoreId && data.storeId !== myStoreId) return;
      pushAdminMessage({
        id: `admin-acc-act-${data?.timestamp ? String(data.timestamp).slice(0, 16) : 'latest'}`,
        title: 'অ্যাডমিন বার্তা: অ্যাকাউন্ট সক্রিয়',
        message: data?.message || 'অ্যাডমিন আপনার দোকানের অ্যাকাউন্ট পুনরায় সক্রিয় করেছেন।',
        severity: 'success',
        targetTab: 'support',
      });
    });

    const unsubSubActivated = subscribeToRealtimeEvent('SUBSCRIPTION_ACTIVATED', (data: any) => {
      const myStoreId = storeInfo?.id || currentUser?.storeId;
      if (data?.storeId && myStoreId && data.storeId !== myStoreId) return;
      pushAdminMessage({
        id: `admin-sub-act-${data?.subscription?.expiryDate || (data?.timestamp ? String(data.timestamp).slice(0, 16) : 'latest')}`,
        title: 'অ্যাডমিন বার্তা: সাবস্ক্রিপশন সক্রিয়',
        message: data?.message || 'অ্যাডমিন আপনার সাবস্ক্রিপশন প্ল্যান সক্রিয় করেছেন।',
        severity: 'success',
        targetTab: 'subscription',
      });
    });

    const unsubSubExpired = subscribeToRealtimeEvent('SUBSCRIPTION_EXPIRED', (data: any) => {
      const myStoreId = storeInfo?.id || currentUser?.storeId;
      if (data?.storeId && myStoreId && data.storeId !== myStoreId) return;
      pushAdminMessage({
        id: `admin-sub-exp-${data?.timestamp ? String(data.timestamp).slice(0, 10) : new Date().toISOString().slice(0, 10)}`,
        title: 'অ্যাডমিন বার্তা: সাবস্ক্রিপশন মেয়াদোত্তীর্ণ',
        message: data?.message || 'আপনার সাবস্ক্রিপশনের মেয়াদ শেষ হয়েছে। প্ল্যান নবায়ন করুন।',
        severity: 'critical',
        targetTab: 'subscription',
      });
    });

    const unsubAdminNotice = subscribeToRealtimeEvent('ADMIN_NOTICE', (data: any) => {
      invalidateClientCache('/api/notices');
      const incoming = data?.notice;
      if (!incoming) return;
      const target = incoming.targetStoreId || data?.storeId;
      const myStoreId = storeInfo?.id || currentUser?.storeId;
      if (target !== 'all' && myStoreId && target !== myStoreId) return;

      const incomingId = incoming._id || incoming.id;
      setStoreNotices((prev) => {
        const next =
          incomingId && prev.some((n) => (n._id || n.id) === incomingId)
            ? prev.map((n) => ((n._id || n.id) === incomingId ? { ...n, ...incoming } : n))
            : [incoming, ...prev];
        cacheAdminNoticesLocally(next, storageScope);
        return next;
      });
    });

    const handleNoticeReadSync = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      const nowIso = new Date().toISOString();
      if (detail.all) {
        setStoreNotices((prev) => prev.map((n) => ({ ...n, isRead: true, readAt: n.readAt || nowIso })));
      } else if (detail.noticeId) {
        setStoreNotices((prev) =>
          prev.map((n) =>
            (n._id || n.id) === detail.noticeId ? { ...n, isRead: true, readAt: n.readAt || nowIso } : n
          )
        );
        setReadNotificationIds((prev) => {
          const id = `notice-${detail.noticeId}`;
          if (prev.has(id)) return prev;
          const next = new Set(prev);
          next.add(id);
          try {
            localStorage.setItem(readStorageKey, JSON.stringify(Array.from(next)));
          } catch {}
          return next;
        });
      }
    };
    window.addEventListener('shoppos:notices_read_sync', handleNoticeReadSync);

    return () => {
      active = false;
      window.removeEventListener('shoppos:notices_read_sync', handleNoticeReadSync);
      unsubTicket();
      unsubPayApproved();
      unsubPayRejected();
      unsubActivated();
      unsubSubActivated();
      unsubSubExpired();
      unsubAdminNotice();
    };
  }, [currentUser, storeInfo?.id, adminMsgStorageKey, readStorageKey, isOnline, storageScope]);

  // Refresh support tickets and admin notices when opening the notification menu
  useEffect(() => {
    if (!notificationsOpen || !currentUser || !isOnline) return;
    invalidateClientCache('/api/notices');
    invalidateClientCache('/api/support');
    Promise.all([
      api.getStoreSupportTickets().catch(() => null),
      api.getStoreNotices().catch(() => null),
    ]).then(([ticketRes, noticeRes]) => {
      if (ticketRes?.tickets) {
        setSupportTickets(ticketRes.tickets);
        cacheSupportTicketsLocally(ticketRes.tickets, storageScope);
      }
      if (noticeRes?.notices) {
        setStoreNotices(noticeRes.notices);
        cacheAdminNoticesLocally(noticeRes.notices, storageScope);
      }
    });
  }, [notificationsOpen, currentUser, isOnline, storageScope]);

  const openSettingsTab = (tab: 'profile' | 'store' | 'subscription' | 'support', ticketId?: string) => {
    if (tab === 'subscription') {
      setActiveScreen('pricing');
      setNotificationsOpen(false);
      return;
    }
    setActiveScreen('settings');
    if (typeof window !== 'undefined') {
      try {
        if (ticketId) {
          sessionStorage.setItem('shoppos_open_ticket_id', ticketId);
        } else {
          sessionStorage.removeItem('shoppos_open_ticket_id');
        }
      } catch {}
      navigateToUrl(getStorePath('settings', tab), { replace: true });
      window.dispatchEvent(
        new CustomEvent('shoppos:open_settings_tab', {
          detail: ticketId ? { tab, ticketId } : tab,
        })
      );
    }
    setNotificationsOpen(false);
  };

  // Dynamically compute notifications: ONLY Stock Alerts, Support Page Updates, and Admin Messages
  const allNotifications = useMemo(() => {
    const list: Array<{
      id: string;
      title: string;
      message: string;
      category: 'stock' | 'support' | 'admin';
      severity: 'critical' | 'warning' | 'info' | 'success';
      timeAgo: string;
      actionLabel?: string;
      isServerRead?: boolean;
      rawNotice?: any;
      onAction?: () => void;
    }> = [];

    // 1. Stock Alerts
    products.forEach((p) => {
      if (p.stock <= 0) {
        list.push({
          id: `stock-out-${p.id}`,
          title: `স্টক শূন্য: ${p.name}`,
          message: `${p.category || 'পণ্য'} - ইনভেন্টরিতে কোনো ইউনিট নেই। দ্রুত স্টক যোগ করুন।`,
          category: 'stock',
          severity: 'critical',
          timeAgo: 'স্টক নেই',
          actionLabel: '+Stock যোগ করুন',
          onAction: () => {
            setActiveScreen('products');
            setNotificationsOpen(false);
          },
        });
      } else if (p.stock <= (p.lowStockThreshold || 5)) {
        list.push({
          id: `stock-low-${p.id}`,
          title: `লো-স্টক অ্যালার্ট: ${p.name}`,
          message: `মাত্র ${p.stock} ${p.unit || 'টি'} অবশিষ্ট আছে (সতর্কতা সীমা: ${p.lowStockThreshold || 5})।`,
          category: 'stock',
          severity: 'warning',
          timeAgo: 'কম স্টক',
          actionLabel: 'রিস্টক করুন',
          onAction: () => {
            setActiveScreen('products');
            setNotificationsOpen(false);
          },
        });
      }
    });

    // 2. Support Page Updates & Admin Replies from Tickets
    supportTickets.forEach((t) => {
      const ticketId = t._id || t.id || '';
      const shortId = ticketId.slice(-6).toUpperCase();
      const messages = Array.isArray(t.messages) ? t.messages : [];
      const adminReplies = messages.filter(
        (m: any) =>
          m.senderRole === 'SuperAdmin' ||
          m.senderRole === 'Admin' ||
          (m.sender && String(m.sender).toLowerCase().includes('admin'))
      );

      // Latest Admin reply message on this ticket
      if (adminReplies.length > 0) {
        const latestAdminMsg = adminReplies[adminReplies.length - 1];
        const msgTime = latestAdminMsg.timestamp
          ? new Date(latestAdminMsg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : 'অ্যাডমিন';
        list.push({
          id: `admin-ticket-${ticketId}-${latestAdminMsg.id || latestAdminMsg.timestamp || adminReplies.length}`,
          title: `অ্যাডমিন বার্তা (#${shortId})`,
          message: `${t.subject}: ${latestAdminMsg.text}`,
          category: 'admin',
          severity: 'info',
          timeAgo: msgTime,
          actionLabel: 'বার্তা দেখুন',
          onAction: () => openSettingsTab('support', ticketId),
        });
      }

      // Support ticket status update ONLY when status changed by support team (in_progress / resolved)
      if (t.status === 'in_progress' || t.status === 'resolved') {
        const statusText = t.status === 'resolved' ? 'সমাধানকৃত' : 'প্রক্রিয়াধীন';
        const timeStr = t.updatedAt
          ? new Date(t.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : statusText;

        list.push({
          id: `support-update-${ticketId}-${t.status}`,
          title: `সাপোর্ট আপডেট: #${shortId} (${statusText})`,
          message: t.subject || 'আপনার সাপোর্ট টিকেটে নতুন আপডেট রয়েছে।',
          category: 'support',
          severity: t.status === 'resolved' ? 'success' : 'info',
          timeAgo: timeStr,
          actionLabel: 'সাপোর্ট দেখুন',
          onAction: () => openSettingsTab('support', ticketId),
        });
      }
    });

    // 3. Direct & Broadcast Admin Notices (persisted in backend + live socket)
    storeNotices.forEach((n) => {
      const rawId = n._id || n.id;
      const noticeId = `notice-${rawId}`;
      const timeStr = n.createdAt
        ? new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : 'অ্যাডমিন';
      list.push({
        id: noticeId,
        title: `অ্যাডমিন নোটিশ: ${n.title}`,
        message: n.message,
        category: 'admin',
        severity: n.priority === 'urgent' ? 'critical' : n.priority === 'warning' ? 'warning' : 'info',
        timeAgo: timeStr,
        actionLabel: 'বিস্তারিত পড়ুন',
        isServerRead: Boolean(n.isRead),
        rawNotice: n,
        onAction: () => {
          const nowIso = new Date().toISOString();
          setStoreNotices((prev) =>
            prev.map((item) =>
              (item._id || item.id) === rawId ? { ...item, isRead: true, readAt: item.readAt || nowIso } : item
            )
          );
          if (!n.isRead && rawId) {
            api.markStoreNoticeRead(rawId).catch(() => {});
            window.dispatchEvent(new CustomEvent('shoppos:notices_read_sync', { detail: { noticeId: rawId } }));
          }
          setSelectedNoticeToRead({ ...n, isRead: true, readAt: n.readAt || nowIso });
          setNotificationsOpen(false);
        },
      });
    });

    // 4. Direct Admin Messages (Payment / Account / Subscription notices)
    adminMessages.forEach((m) => {
      const timeStr = m.createdAt
        ? new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : 'অ্যাডমিন';
      list.push({
        id: m.id,
        title: m.title,
        message: m.message,
        category: 'admin',
        severity: m.severity,
        timeAgo: timeStr,
        actionLabel: 'বিস্তারিত দেখুন',
        onAction: () => openSettingsTab(m.targetTab || 'support'),
      });
    });

    return list.filter((n) => !dismissedNotificationIds.has(n.id));
  }, [products, supportTickets, storeNotices, adminMessages, dismissedNotificationIds, setActiveScreen]);

  const filteredNotifications = useMemo(() => {
    if (notificationFilter === 'stock') {
      return allNotifications.filter((n) => n.category === 'stock');
    }
    if (notificationFilter === 'support') {
      return allNotifications.filter((n) => n.category === 'support');
    }
    if (notificationFilter === 'admin') {
      return allNotifications.filter((n) => n.category === 'admin');
    }
    return allNotifications;
  }, [allNotifications, notificationFilter]);

  const isNotificationRead = (n: (typeof allNotifications)[number]) => {
    if (n.rawNotice) {
      return Boolean(n.isServerRead);
    }
    return Boolean(n.isServerRead) || readNotificationIds.has(n.id);
  };

  const unreadCount = useMemo(() => {
    return allNotifications.filter((n) => !isNotificationRead(n)).length;
  }, [allNotifications, readNotificationIds]);

  const markAllRead = () => {
    const next = new Set(readNotificationIds);
    allNotifications.forEach((n) => next.add(n.id));
    setReadNotificationIds(next);
    try {
      localStorage.setItem(readStorageKey, JSON.stringify(Array.from(next)));
    } catch {}

    const nowIso = new Date().toISOString();
    setStoreNotices((prev) => prev.map((n) => ({ ...n, isRead: true, readAt: n.readAt || nowIso })));
    if (storeNotices.some((n) => !n.isRead)) {
      api.markAllStoreNoticesRead().catch(() => {});
      window.dispatchEvent(new CustomEvent('shoppos:notices_read_sync', { detail: { all: true } }));
    }
  };

  const markItemRead = (id: string, rawNotice?: any) => {
    const next = new Set(readNotificationIds);
    next.add(id);
    setReadNotificationIds(next);
    try {
      localStorage.setItem(readStorageKey, JSON.stringify(Array.from(next)));
    } catch {}

    if (rawNotice) {
      const rawId = rawNotice._id || rawNotice.id;
      const nowIso = new Date().toISOString();
      setStoreNotices((prev) =>
        prev.map((item) =>
          (item._id || item.id) === rawId ? { ...item, isRead: true, readAt: item.readAt || nowIso } : item
        )
      );
      if (!rawNotice.isRead && rawId) {
        api.markStoreNoticeRead(rawId).catch(() => {});
        window.dispatchEvent(new CustomEvent('shoppos:notices_read_sync', { detail: { noticeId: rawId } }));
      }
    }
  };

  const dismissItem = (item: (typeof allNotifications)[number], e: React.MouseEvent) => {
    e.stopPropagation();
    const next = new Set(dismissedNotificationIds);
    next.add(item.id);
    setDismissedNotificationIds(next);
    try {
      localStorage.setItem(dismissedStorageKey, JSON.stringify(Array.from(next)));
    } catch {}

    if (item.rawNotice && !item.isServerRead) {
      const rawId = item.rawNotice._id || item.rawNotice.id;
      const nowIso = new Date().toISOString();
      setStoreNotices((prev) =>
        prev.map((n) => ((n._id || n.id) === rawId ? { ...n, isRead: true, readAt: n.readAt || nowIso } : n))
      );
      if (rawId) {
        api.markStoreNoticeRead(rawId).catch(() => {});
        window.dispatchEvent(new CustomEvent('shoppos:notices_read_sync', { detail: { noticeId: rawId } }));
      }
    }
  };

  const resetDismissedNotifications = () => {
    setDismissedNotificationIds(new Set());
    try {
      localStorage.removeItem(dismissedStorageKey);
    } catch {}
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    if (next) {
      playSound('beep');
    }
  };

  return (
    <header className="bg-white border-b border-slate-200/80 px-3 sm:px-6 h-18 flex items-center justify-between sticky top-0 z-20">
      {/* Mobile Header Left: Brand info */}
      <div className="flex items-center gap-2 md:hidden">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-white border border-slate-200/80 flex items-center justify-center shrink-0 shadow-xs p-1">
            <ShopMasterLogo size={28} />
          </div>
          <div className="min-w-0">
            <span className="font-bold text-slate-900 text-sm leading-tight block truncate">
              ShopPOS
            </span>
            <span className="text-[10px] text-slate-500 font-medium leading-none truncate block">
              {storeInfo.name}
            </span>
          </div>
        </div>
      </div>

      {/* Desktop Header Left with Sidebar Toggle & Search */}
      <div className="hidden md:flex items-center flex-1 max-w-xl mr-6 gap-2">
        <button
          type="button"
          onClick={toggleSidebar}
          title={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer shrink-0"
        >
          {isSidebarCollapsed ? (
            <PanelLeftOpen className="w-5 h-5" />
          ) : (
            <PanelLeftClose className="w-5 h-5" />
          )}
        </button>

        <div className="relative w-full">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchValue}
            onChange={(e) => onSearchChange?.(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full pl-10 pr-10 py-2.5 bg-slate-50 hover:bg-slate-100/70 focus:bg-white text-sm text-slate-800 rounded-xl border border-slate-200/80 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all placeholder:text-slate-400"
          />
          {onBarcodeScanClick && isFeatureEnabled('feat_barcode_scanner') && (
            <button
              type="button"
              onClick={onBarcodeScanClick}
              aria-label="বারকোড স্ক্যানার ও মোবাইল ব্রিজ"
              title={
                isPhoneConnected
                  ? `মোবাইল স্ক্যানার সংযুক্ত (${connectedDeviceLabel || 'Mobile'}) — ক্লিক করে দেখুন`
                  : 'বারকোড স্ক্যানার, মোবাইল ব্রিজ ও USB গাইড'
              }
              className={`absolute right-1.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                isPhoneConnected
                  ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
                  : 'text-slate-500 hover:text-blue-600 hover:bg-blue-50'
              }`}
            >
              <ScanBarcode className="w-4 h-4" />
              {isPhoneConnected && (
                <span className="text-[11px] font-bold hidden lg:inline">মোবাইল যুক্ত</span>
              )}
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        {/* Real-time Online / Offline Status Pill */}
        <div className="flex items-center">
          {isOnline ? (
            pendingOfflineCount > 0 ? (
              <button
                type="button"
                onClick={() => syncOfflineNow()}
                disabled={isSyncing}
                title={`অনলাইন সংযোগ সক্রিয় - ${pendingOfflineCount}টি অফলাইন বিক্রয় সিঙ্ক করার অপেক্ষায়। ক্লিক করে এখনই সিঙ্ক করুন।`}
                className="flex items-center gap-1.5 px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-2xs"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-blue-600 ${isSyncing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{isSyncing ? 'সিঙ্ক হচ্ছে...' : 'সিঙ্ক করুন'}</span>
                <span className="px-1.5 py-0.5 bg-blue-600 text-white rounded-full text-[10px] font-mono leading-none">
                  {pendingOfflineCount}
                </span>
              </button>
            ) : (
              <div
                title="অনলাইন মোড: সার্ভার সংযোগ সক্রিয় ও রিয়েলটাইমে সিঙ্ক হচ্ছে"
                className="flex items-center gap-1.5 px-2.5 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200/80 rounded-xl text-xs font-semibold"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span className="hidden sm:inline">অনলাইন</span>
              </div>
            )
          ) : (
            <button
              type="button"
              onClick={() => syncOfflineNow()}
              disabled={isSyncing}
              title="অফলাইন মোড সক্রিয়: ইন্টারনেট ছাড়া বিক্রয় ও ক্যাশমেমো প্রিন্ট চলবে। ইন্টারনেট সংযোগ ফিরলে স্বয়ংক্রিয় সিঙ্ক হবে। সংযোগ পরীক্ষা করতে ক্লিক করুন।"
              className="flex items-center gap-1.5 px-2.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold transition-all cursor-pointer shadow-xs"
            >
              <WifiOff className="w-3.5 h-3.5" />
              <span>অফলাইন</span>
              {pendingOfflineCount > 0 && (
                <span className="px-1.5 py-0.5 bg-white text-amber-900 rounded-full text-[10px] font-mono font-black leading-none">
                  {pendingOfflineCount}
                </span>
              )}
            </button>
          )}
        </div>

        {/* Sound toggle button */}
        <button
          type="button"
          onClick={handleToggleSound}
          title={soundEnabled ? 'সাউন্ড অ্যালার্ট চালু (ক্লিক করে মিউট করুন)' : 'সাউন্ড মিউট করা (ক্লিক করে চালু করুন)'}
          className="p-2 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors hidden sm:flex cursor-pointer"
        >
          {soundEnabled ? (
            <Volume2 className="w-4 h-4 text-blue-600" />
          ) : (
            <VolumeX className="w-4 h-4 text-slate-400" />
          )}
        </button>

        {/* Live Notification Dropdown */}
        <div className="relative" ref={notificationsRef}>
          <button
            type="button"
            onClick={() => setNotificationsOpen(!notificationsOpen)}
            className="p-2 sm:p-2.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors relative cursor-pointer"
            aria-label="নোটিফিকেশনসমূহ"
            title="নোটিফিকেশন ও অ্যালার্ট"
          >
            <Bell className="w-5 h-5" />
            {unreadCount > 0 && (
              <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 bg-rose-600 text-white text-[10px] font-extrabold rounded-full ring-2 ring-white flex items-center justify-center animate-in zoom-in-50 duration-150">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          {notificationsOpen && (
            <div className="absolute right-0 mt-2 w-[calc(100vw-1.5rem)] max-w-96 sm:w-96 bg-white rounded-2xl shadow-2xl border border-slate-200/90 z-50 animate-in fade-in slide-in-from-top-2 duration-150 overflow-hidden flex flex-col max-h-[85vh]">
              {/* Top Title Bar */}
              <div className="p-3.5 bg-slate-50/90 border-b border-slate-100 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center font-bold">
                    <Bell className="w-3.5 h-3.5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 leading-tight">নোটিফিকেশন</h4>
                    <p className="text-[10px] text-slate-500">
                      {unreadCount > 0 ? `${unreadCount}টি নতুন অপঠিত অ্যালার্ট` : 'সব নোটিফিকেশন পড়া হয়েছে'}
                    </p>
                  </div>
                </div>

                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllRead}
                    className="text-[11px] font-bold text-blue-600 hover:text-blue-800 hover:underline flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>সব পঠিত</span>
                  </button>
                )}
              </div>

              {/* Filter Tabs */}
              <div className="flex items-center gap-1 px-3 py-2 border-b border-slate-100 bg-white text-xs overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => setNotificationFilter('all')}
                  className={`px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    notificationFilter === 'all'
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  সকল ({allNotifications.length})
                </button>
                <button
                  type="button"
                  onClick={() => setNotificationFilter('stock')}
                  className={`px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    notificationFilter === 'stock'
                      ? 'bg-amber-50 text-amber-700'
                      : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  স্টক অ্যালার্ট ({allNotifications.filter((n) => n.category === 'stock').length})
                </button>
                <button
                  type="button"
                  onClick={() => setNotificationFilter('support')}
                  className={`px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    notificationFilter === 'support'
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  সাপোর্ট ({allNotifications.filter((n) => n.category === 'support').length})
                </button>
                <button
                  type="button"
                  onClick={() => setNotificationFilter('admin')}
                  className={`px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    notificationFilter === 'admin'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  অ্যাডমিন ({allNotifications.filter((n) => n.category === 'admin').length})
                </button>
              </div>

              {/* Notifications List */}
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-1 max-h-80">
                {filteredNotifications.length === 0 ? (
                  <div className="py-10 text-center px-4">
                    <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-2">
                      <Sparkles className="w-5 h-5 text-emerald-500" />
                    </div>
                    <p className="text-xs font-bold text-slate-700">কোনো নোটিফিকেশন নেই</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      স্টক, সাপোর্ট ও অ্যাডমিন বার্তা সব আপডেট রয়েছে
                    </p>
                    {dismissedNotificationIds.size > 0 && (
                      <button
                        type="button"
                        onClick={resetDismissedNotifications}
                        className="mt-2.5 px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[11px] font-semibold cursor-pointer"
                      >
                        সরানো অ্যালার্ট ফিরিয়ে আনুন
                      </button>
                    )}
                  </div>
                ) : (
                  filteredNotifications.map((n) => {
                    const isRead = isNotificationRead(n);
                    return (
                      <div
                        key={n.id}
                        onClick={() => {
                          markItemRead(n.id, n.rawNotice);
                          if (n.onAction) n.onAction();
                        }}
                        className={`p-3 rounded-xl transition-all cursor-pointer group flex items-start gap-2.5 ${
                          isRead ? 'opacity-75 hover:opacity-100 hover:bg-slate-50' : 'bg-blue-50/50 hover:bg-blue-50/90 font-medium'
                        }`}
                      >
                        {/* Status Icon */}
                        <div className="mt-0.5 shrink-0 relative">
                          {n.severity === 'critical' ? (
                            <div className="w-7 h-7 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center">
                              <AlertTriangle className="w-3.5 h-3.5" />
                            </div>
                          ) : n.severity === 'warning' ? (
                            <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
                              <Package className="w-3.5 h-3.5" />
                            </div>
                          ) : n.category === 'support' ? (
                            <div className="w-7 h-7 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
                              <Headphones className="w-3.5 h-3.5" />
                            </div>
                          ) : (
                            <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                              <MessageSquare className="w-3.5 h-3.5" />
                            </div>
                          )}
                          {!isRead && (
                            <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-blue-600 ring-2 ring-white" />
                          )}
                        </div>

                        {/* Content */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              {n.title}
                            </p>
                            <span className="text-[10px] text-slate-400 shrink-0 font-mono">
                              {n.timeAgo}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 mt-0.5 leading-snug line-clamp-2">
                            {n.message}
                          </p>

                          {/* Quick action button & Read/Dismiss controls */}
                          <div className="mt-2 flex items-center justify-between">
                            {n.actionLabel ? (
                              <span className="text-[11px] font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1 group-hover:underline">
                                {n.actionLabel}
                                <ArrowRight className="w-3 h-3 transition-transform group-hover:translate-x-0.5" />
                              </span>
                            ) : (
                              <span />
                            )}
                            <div className="flex items-center gap-1">
                              {!isRead ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    markItemRead(n.id, n.rawNotice);
                                  }}
                                  title="পঠিত হিসেবে চিহ্নিত করুন"
                                  className="px-1.5 py-0.5 text-[10px] font-semibold text-blue-600 hover:bg-blue-100 rounded-md transition-colors inline-flex items-center gap-0.5 cursor-pointer"
                                >
                                  <Check className="w-2.5 h-2.5" />
                                  <span>পঠিত</span>
                                </button>
                              ) : (
                                <span className="text-[10px] text-slate-400 inline-flex items-center gap-0.5 px-1">
                                  <CheckCheck className="w-3 h-3 text-emerald-500" />
                                  <span>পঠিত</span>
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={(e) => dismissItem(n, e)}
                                title="নোটিফিকেশনটি সরান"
                                className="p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 rounded-md transition-colors cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Bottom Footer */}
              <div className="p-2.5 bg-slate-50 border-t border-slate-100 text-center flex items-center justify-between px-3 gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-400">
                    মোট {allNotifications.length}টি নোটিফিকেশন
                  </span>
                  {dismissedNotificationIds.size > 0 && filteredNotifications.length > 0 && (
                    <button
                      type="button"
                      onClick={resetDismissedNotifications}
                      className="text-[10px] font-semibold text-slate-500 hover:text-blue-600 underline cursor-pointer"
                    >
                      রিসেট
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (notificationFilter === 'support' || notificationFilter === 'admin') {
                      openSettingsTab('support');
                    } else {
                      setActiveScreen('products');
                      setNotificationsOpen(false);
                    }
                  }}
                  className="text-[11px] font-bold text-slate-600 hover:text-blue-600 transition-colors cursor-pointer"
                >
                  {notificationFilter === 'support' || notificationFilter === 'admin'
                    ? 'সাপোর্ট পেজ দেখুন →'
                    : 'ইনভেন্টরি চেক করুন →'}
                </button>
              </div>
            </div>
          )}
        </div>

        {activeScreen === 'pos' && (
          <button
            onClick={() => setIsMobileCartOpen(true)}
            className="md:hidden relative p-2 text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
            aria-label="View Cart"
          >
            <ShoppingBag className="w-5 h-5" />
            {cartItemCount > 0 && (
              <span className="absolute -top-1 -right-1 bg-blue-600 text-white text-[10px] font-bold w-5 h-5 rounded-full flex items-center justify-center">
                {cartItemCount}
              </span>
            )}
          </button>
        )}

      </div>

      {/* Full Admin Notice Reader Modal */}
      {selectedNoticeToRead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                      selectedNoticeToRead.priority === 'urgent'
                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                        : selectedNoticeToRead.priority === 'warning'
                        ? 'bg-amber-50 text-amber-700 border border-amber-200'
                        : 'bg-blue-50 text-blue-700 border border-blue-200'
                    }`}
                  >
                    {selectedNoticeToRead.priority === 'urgent'
                      ? 'জরুরি নোটিশ'
                      : selectedNoticeToRead.priority === 'warning'
                      ? 'সতর্কতা'
                      : 'অ্যাডমিন বার্তা'}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                    <CheckCheck className="w-3.5 h-3.5 text-emerald-600" />
                    <span>পঠিত</span>
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900 leading-snug">
                  {selectedNoticeToRead.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNoticeToRead(null)}
                aria-label="বন্ধ করুন"
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="flex items-center justify-between text-[11px] text-slate-500 pb-3 border-b border-slate-100">
                <span>প্রেরক: {selectedNoticeToRead.senderName || 'SuperAdmin'}</span>
                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                  <Clock className="w-3 h-3 text-slate-400" />
                  {selectedNoticeToRead.createdAt
                    ? new Date(selectedNoticeToRead.createdAt).toLocaleString('en-GB', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : 'এইমাত্র'}
                </span>
              </div>

              <div className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap max-h-72 overflow-y-auto">
                {selectedNoticeToRead.message}
              </div>

              {selectedNoticeToRead.readAt && (
                <p className="text-[11px] text-slate-400 font-mono tabular-nums pt-2 border-t border-slate-100">
                  পঠিত সময়:{' '}
                  {new Date(selectedNoticeToRead.readAt).toLocaleString('en-GB', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedNoticeToRead(null);
                  openSettingsTab('support');
                }}
                className="text-xs font-semibold text-blue-600 hover:text-blue-700 hover:underline cursor-pointer"
              >
                সাপোর্ট ও নোটিশ পেজ →
              </button>
              <button
                type="button"
                onClick={() => setSelectedNoticeToRead(null)}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
