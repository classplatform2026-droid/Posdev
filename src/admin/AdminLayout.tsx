import React, { useState, useEffect, useCallback, useRef } from 'react';
import { usePos } from '../context/PosContext';
import { api, invalidateClientCache } from '../services/api';
import { subscribeToRealtimeEvent } from '../services/socket';
import { AdminSidebar } from './AdminSidebar';
import { AdminTopHeader, AdminNotification } from './AdminTopHeader';
import { AdminMobileBottomNav } from './AdminMobileBottomNav';
import { AdminTab } from './types';
import { AdminDashboardScreen } from './screens/AdminDashboardScreen';
import { AdminShopsScreen } from './screens/AdminShopsScreen';
import { AdminBillingScreen } from './screens/AdminBillingScreen';
import { AdminSupportScreen } from './screens/AdminSupportScreen';
import { AdminSettingsScreen } from './screens/AdminSettingsScreen';
import { AdminRequestsScreen } from './screens/AdminRequestsScreen';
import { AdminAnalyticsScreen } from './screens/AdminAnalyticsScreen';
import { AdminBackupsScreen } from './screens/AdminBackupsScreen';
import {
  parseRoute,
  getAdminPath,
  navigateToUrl,
  AdminRequestsSubTab,
  AdminBillingSubTab,
  AdminSettingsSubTab,
} from '../utils/router';

interface AdminLayoutProps {
  onSwitchToOwnerPos?: () => void;
}

export const AdminLayout: React.FC<AdminLayoutProps> = ({ onSwitchToOwnerPos }) => {
  const { currentUser, logoutUser } = usePos();
  const initialParsed = parseRoute();
  const [currentTab, setCurrentTabState] = useState<AdminTab>(() =>
    initialParsed.zone === 'admin' ? initialParsed.adminTab : 'dashboard'
  );
  const [headerSearch, setHeaderSearch] = useState('');
  const [selectedShopIdForDetails, setSelectedShopIdForDetails] = useState<string | null>(() =>
    initialParsed.zone === 'admin' && initialParsed.adminTab === 'shops' ? initialParsed.adminItemId : null
  );
  const [requestsSubTab, setRequestsSubTab] = useState<AdminRequestsSubTab>(() =>
    initialParsed.zone === 'admin' ? initialParsed.adminRequestsTab : 'requests'
  );
  const [billingSubTab, setBillingSubTab] = useState<AdminBillingSubTab>(() =>
    initialParsed.zone === 'admin' ? initialParsed.adminBillingTab : 'payments'
  );
  const [adminSettingsSubTab, setAdminSettingsSubTab] = useState<AdminSettingsSubTab>(() =>
    initialParsed.zone === 'admin' ? initialParsed.adminSettingsTab : 'platform'
  );
  const [selectedPaymentForReview, setSelectedPaymentForReview] = useState<any | null>(null);
  const [selectedTicketIdForSupport, setSelectedTicketIdForSupport] = useState<string | null>(() =>
    initialParsed.zone === 'admin' && initialParsed.adminTab === 'support' ? initialParsed.adminItemId : null
  );
  const [openPaymentAddModal, setOpenPaymentAddModal] = useState(false);
  const [openSupportNoticeModal, setOpenSupportNoticeModal] = useState(false);
  const [openShopCreateModal, setOpenShopCreateModal] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'danger' } | null>(null);
  const [adminNotifications, setAdminNotifications] = useState<AdminNotification[]>([]);
  const [pendingPaymentsCount, setPendingPaymentsCount] = useState(0);
  const [openTicketsCount, setOpenTicketsCount] = useState(0);
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);
  const [renewalAlertsCount, setRenewalAlertsCount] = useState(0);
  const [failedBackupsCount, setFailedBackupsCount] = useState(0);
  const [shopsHealthFilter, setShopsHealthFilter] = useState<string>('all');
  const [shopsStatusFilter, setShopsStatusFilter] = useState<string>('all');
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(() =>
    initialParsed.zone === 'admin' && initialParsed.adminTab === 'requests' ? initialParsed.adminItemId : null
  );

  const handleNavigateToSupport = useCallback((openNoticeModal = false, ticketId?: string) => {
    if (openNoticeModal) setOpenSupportNoticeModal(true);
    if (ticketId) setSelectedTicketIdForSupport(ticketId);
    setCurrentTabState('support');
    navigateToUrl(getAdminPath('support', { itemId: ticketId || null }));
  }, []);

  const handleNavigateToShops = useCallback(
    (shopId?: string, options?: { healthFilter?: string; statusFilter?: string }) => {
      if (shopId) {
        setSelectedShopIdForDetails(shopId);
      } else {
        setSelectedShopIdForDetails(null);
      }
      if (options?.healthFilter !== undefined) {
        setShopsHealthFilter(options.healthFilter);
      } else if (!shopId) {
        setShopsHealthFilter('all');
      }
      if (options?.statusFilter !== undefined) {
        setShopsStatusFilter(options.statusFilter);
      } else if (!shopId) {
        setShopsStatusFilter('all');
      }
      setCurrentTabState('shops');
      navigateToUrl(getAdminPath('shops', { itemId: shopId || null }));
    },
    []
  );

  const handleNavigateToBilling = useCallback((subTab: 'payments' | 'plans' = 'payments', payment?: any, openAdd?: boolean) => {
    setBillingSubTab(subTab);
    if (payment) setSelectedPaymentForReview(payment);
    if (openAdd) setOpenPaymentAddModal(true);
    setCurrentTabState('billing');
    navigateToUrl(getAdminPath('billing', { billingSubTab: subTab }));
  }, []);

  const handleNavigateToRequests = useCallback((requestId?: string, subTab: AdminRequestsSubTab = 'requests') => {
    const resolvedSubTab: AdminRequestsSubTab = requestId ? 'requests' : subTab;
    setRequestsSubTab(resolvedSubTab);
    if (requestId) setSelectedRequestId(requestId);
    setCurrentTabState('requests');
    navigateToUrl(getAdminPath('requests', { itemId: requestId || null, requestsSubTab: resolvedSubTab }));
  }, []);

  const refreshAdminAlerts = useCallback(async () => {
    try {
      const [metricsRes, supportRes, backupsRes] = await Promise.all([
        api.getAdminMetrics().catch(() => null),
        api.getAdminSupport().catch(() => null),
        api.getAdminBackups({ status: 'failed', limit: 15 }).catch(() => null),
      ]);
      if (!metricsRes && !supportRes && !backupsRes) return;

      const notifs: AdminNotification[] = [];
      const failedBackupAlerts: any[] = backupsRes?.failedAlerts || [];
      setFailedBackupsCount(backupsRes?.summary?.failedCount ?? failedBackupAlerts.length);
      failedBackupAlerts.forEach((b: any) => {
        notifs.push({
          id: `bkp-fail-${b._id}`,
          title: `Backup Failed: ${b.storeName || 'Shop'}`,
          message: b.errorMessage || 'Backup failed.',
          type: 'backup',
          time: 'Failed',
          actionLabel: 'Open Backups',
          onAction: () => {
            setCurrentTabState('backups');
            navigateToUrl(getAdminPath('backups'));
          },
        });
      });
      const pendingList = metricsRes?.pendingPayments || [];
      setPendingPaymentsCount(metricsRes?.stats?.pendingPayments ?? pendingList.length);

      const allTickets: any[] = supportRes?.tickets || [];
      const activeTickets = allTickets.filter((t) => t.status === 'open' || t.status === 'in_progress');
      setOpenTicketsCount(supportRes ? activeTickets.length : (metricsRes?.stats?.openTickets ?? 0));

      const pendingRequestsList = metricsRes?.pendingAccountRequestsList || [];
      setPendingRequestsCount(metricsRes?.stats?.pendingAccountRequests ?? pendingRequestsList.length);

      const renewalQueueList: any[] = metricsRes?.renewalQueue || [];
      setRenewalAlertsCount(metricsRes?.stats?.renewalAlertsCount ?? renewalQueueList.length);

      renewalQueueList.forEach((s: any) => {
        const isExpired = s.subscriptionHealth === 'expired';
        notifs.push({
          id: `exp-${s._id || s.id}-${s.subscriptionHealth}-${s.daysRemaining ?? 0}`,
          title: isExpired ? `Expired Plan: ${s.name}` : `Expiring Soon: ${s.name}`,
          message: isExpired
            ? `${s.plan || 'Standard'} plan expired · Owner: ${s.ownerName || 'Owner'} (${s.phone || ''})`
            : `Expires in ${Math.max(1, s.daysRemaining || 1)}d · ${s.plan || 'Standard'} (${s.phone || ''})`,
          type: 'subscription',
          time: isExpired ? 'Expired' : `${Math.max(1, s.daysRemaining || 1)}d left`,
          actionLabel: 'Manage Renewal',
          onAction: () => handleNavigateToShops(s._id || s.id),
        });
      });

      pendingRequestsList.forEach((r: any) => {
        notifs.push({
          id: `req-${r._id || r.id}`,
          title: `Account Request: ${r.shopName || 'New Shop'}`,
          message: `${r.preferredPlan === 'standard' ? 'Standard (৳399)' : 'Free (৳0)'} · ${r.ownerPhone || ''} (${r.storeType || 'Retail'})`,
          type: 'request',
          time: 'Pending',
          actionLabel: 'Review Request',
          onAction: () => handleNavigateToRequests(r._id || r.id),
        });
      });

      pendingList.forEach((p: any) => {
        notifs.push({
          id: `pay-${p._id || p.id}`,
          title: `Payment Review: ${p.shop || p.storeName || 'Shop'}`,
          message: `${p.method || 'bKash'} ${p.amount || ''} (TrxID: ${p.transactionId || 'N/A'}) awaits verification.`,
          type: 'payment',
          time: p.date || 'Pending',
          actionLabel: 'Review Payment',
          onAction: () => handleNavigateToBilling('payments', p),
        });
      });

      activeTickets.forEach((t: any) => {
        const ticketId = t._id || t.id || '';
        const shortId = ticketId.slice(-6).toUpperCase();
        const messages = Array.isArray(t.messages) ? t.messages : [];
        const latestMsg = messages.length > 0 ? messages[messages.length - 1] : null;
        const versionKey = t.updatedAt || t.createdAt || messages.length;
        notifs.push({
          id: `ticket-${ticketId}-${t.status}-${versionKey}`,
          title: `Ticket #${shortId}: ${t.storeName || 'Shop'}`,
          message: latestMsg?.text ? `${t.subject} — ${latestMsg.text}` : t.subject || 'Open support request',
          type: 'support',
          time: t.priority === 'high' ? 'Priority' : t.status === 'in_progress' ? 'In Progress' : 'Open',
          actionLabel: 'Open Ticket',
          onAction: () => handleNavigateToSupport(false, ticketId),
        });
      });

      setAdminNotifications(notifs);
    } catch {
      // Non-blocking fallback
    }
  }, [handleNavigateToBilling, handleNavigateToRequests, handleNavigateToShops, handleNavigateToSupport]);

  useEffect(() => {
    refreshAdminAlerts();

    const handleRealtimeRefresh = () => {
      invalidateClientCache('/api/admin');
      refreshAdminAlerts();
    };

    const unsubPaySub = subscribeToRealtimeEvent('PAYMENT_SUBMITTED', handleRealtimeRefresh);
    const unsubPayStatus = subscribeToRealtimeEvent('PAYMENT_STATUS_CHANGED', handleRealtimeRefresh);
    const unsubTicketUpdated = subscribeToRealtimeEvent('TICKET_UPDATED', handleRealtimeRefresh);
    const unsubTicketCreated = subscribeToRealtimeEvent('ticket:created', handleRealtimeRefresh);
    const unsubTicketLegacy = subscribeToRealtimeEvent('ticket:updated', handleRealtimeRefresh);
    const unsubStoreStatus = subscribeToRealtimeEvent('STORE_STATUS_CHANGED', handleRealtimeRefresh);
    const unsubStoreUpdated = subscribeToRealtimeEvent('STORE_UPDATED', handleRealtimeRefresh);
    const unsubReqCreated = subscribeToRealtimeEvent('ACCOUNT_REQUEST_CREATED', handleRealtimeRefresh);
    const unsubReqUpdated = subscribeToRealtimeEvent('ACCOUNT_REQUEST_UPDATED', handleRealtimeRefresh);
    const unsubBackupUpdated = subscribeToRealtimeEvent('BACKUP_UPDATED', handleRealtimeRefresh);
    const unsubBackupFailed = subscribeToRealtimeEvent('BACKUP_FAILED', (payload: any) => {
      handleRealtimeRefresh();
      showToast(`Backup failed: ${payload?.storeName || 'Shop'}`, 'danger');
    });

    const handleFocus = () => {
      refreshAdminAlerts();
    };
    const handlePopState = () => {
      const parsed = parseRoute();
      if (parsed.zone === 'admin') {
        setCurrentTabState(parsed.adminTab);
        setRequestsSubTab(parsed.adminRequestsTab);
        setBillingSubTab(parsed.adminBillingTab);
        setAdminSettingsSubTab(parsed.adminSettingsTab);
        setSelectedShopIdForDetails(parsed.adminTab === 'shops' ? parsed.adminItemId : null);
        setSelectedRequestId(parsed.adminTab === 'requests' ? parsed.adminItemId : null);
        setSelectedTicketIdForSupport(parsed.adminTab === 'support' ? parsed.adminItemId : null);
      }
    };
    window.addEventListener('focus', handleFocus);
    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('popstate', handlePopState);
      unsubPaySub();
      unsubPayStatus();
      unsubTicketUpdated();
      unsubTicketCreated();
      unsubTicketLegacy();
      unsubStoreStatus();
      unsubStoreUpdated();
      unsubReqCreated();
      unsubReqUpdated();
      unsubBackupUpdated();
      unsubBackupFailed();
    };
  }, [refreshAdminAlerts]);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((message: string, type: 'success' | 'danger' = 'success') => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToast({ message, type });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3500);
  }, []);

  const handleSelectTab = (tab: AdminTab) => {
    setCurrentTabState(tab);
    setHeaderSearch('');
    if (tab !== 'shops') {
      setSelectedShopIdForDetails(null);
      setOpenShopCreateModal(false);
    }
    if (tab !== 'billing') {
      setSelectedPaymentForReview(null);
      setOpenPaymentAddModal(false);
    }
    if (tab !== 'support') {
      setOpenSupportNoticeModal(false);
      setSelectedTicketIdForSupport(null);
    }
    if (tab !== 'requests') {
      setSelectedRequestId(null);
    }
    navigateToUrl(
      getAdminPath(tab, {
        requestsSubTab: tab === 'requests' ? requestsSubTab : undefined,
        billingSubTab: tab === 'billing' ? billingSubTab : undefined,
        settingsSubTab: tab === 'settings' ? adminSettingsSubTab : undefined,
      })
    );
  };

  return (
    <div className="flex h-screen w-full bg-slate-50 text-slate-900 overflow-hidden font-sans">
      <AdminSidebar
        currentTab={currentTab}
        onSelectTab={handleSelectTab}
        adminName={currentUser?.name || 'Admin Manager'}
        adminRole={currentUser?.role === 'SuperAdmin' ? 'Super Admin' : 'Platform Admin'}
        openTicketsCount={openTicketsCount}
        pendingPaymentsCount={pendingPaymentsCount}
        pendingRequestsCount={pendingRequestsCount}
        renewalAlertsCount={renewalAlertsCount}
        failedBackupsCount={failedBackupsCount}
        onLogout={logoutUser}
        onSwitchToOwnerPos={onSwitchToOwnerPos}
      />

      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
        <AdminTopHeader
          searchValue={headerSearch}
          onSearchChange={setHeaderSearch}
          searchPlaceholder={`Search ${currentTab}...`}
          adminName={currentUser?.name || 'Admin Manager'}
          adminRole={currentUser?.role === 'SuperAdmin' ? 'Super Admin' : 'Platform Admin'}
          adminScopeId={currentUser?.id || 'admin'}
          notifications={adminNotifications}
          onLogout={logoutUser}
        />

        <main className="flex-1 overflow-y-auto pb-24 md:pb-6">
          {currentTab === 'dashboard' && (
            <AdminDashboardScreen
              searchQuery={headerSearch}
              onNavigateToShops={(shopId, options) => handleNavigateToShops(shopId, options)}
              onCreateShop={() => {
                setSelectedShopIdForDetails(null);
                setOpenShopCreateModal(true);
                handleNavigateToShops();
              }}
              onNavigateToBilling={(subTab) => handleNavigateToBilling(subTab)}
              onNavigateToSupport={() => handleNavigateToSupport(false)}
              onNavigateToRequests={() => handleNavigateToRequests(undefined, 'requests')}
              onNavigateToVisitors={() => handleNavigateToRequests(undefined, 'visitors')}
              onNavigateToAnalytics={() => handleSelectTab('analytics')}
              onNavigateToBackups={() => handleSelectTab('backups')}
              onReviewPayment={(payment) => handleNavigateToBilling('payments', payment)}
              onAddPayment={() => handleNavigateToBilling('payments', undefined, true)}
              onSendBroadcast={() => handleNavigateToSupport(true)}
              onShowToast={showToast}
              onAlertsChanged={refreshAdminAlerts}
            />
          )}

          {currentTab === 'analytics' && (
            <AdminAnalyticsScreen
              searchQuery={headerSearch}
              onNavigateToShop={(shopId) => handleNavigateToShops(shopId)}
              onSwitchToOwnerPos={onSwitchToOwnerPos}
              onShowToast={showToast}
            />
          )}

          {currentTab === 'requests' && (
            <AdminRequestsScreen
              searchQuery={headerSearch}
              initialSubTab={requestsSubTab}
              onSubTabChange={(nextSubTab) => {
                setRequestsSubTab(nextSubTab);
                navigateToUrl(getAdminPath('requests', { requestsSubTab: nextSubTab }));
              }}
              initialSelectedRequestId={selectedRequestId}
              onClearSelectedRequest={() => setSelectedRequestId(null)}
              onNavigateToShop={(shopId) => handleNavigateToShops(shopId)}
              onShowToast={showToast}
              onAlertsChanged={refreshAdminAlerts}
            />
          )}

          {currentTab === 'shops' && (
            <AdminShopsScreen
              initialSelectedShopId={selectedShopIdForDetails}
              initialOpenCreateModal={openShopCreateModal}
              initialHealthFilter={shopsHealthFilter}
              initialStatusFilter={shopsStatusFilter}
              searchQuery={headerSearch}
              onHealthFilterChange={setShopsHealthFilter}
              onStatusFilterChange={setShopsStatusFilter}
              onClearSelectedShop={() => setSelectedShopIdForDetails(null)}
              onClearCreateModal={() => setOpenShopCreateModal(false)}
              onShowToast={showToast}
              onSwitchToOwnerPos={onSwitchToOwnerPos}
              onAlertsChanged={refreshAdminAlerts}
            />
          )}

          {currentTab === 'billing' && (
            <AdminBillingScreen
              initialSubTab={billingSubTab}
              initialPaymentToReview={selectedPaymentForReview}
              initialOpenAddModal={openPaymentAddModal}
              searchQuery={headerSearch}
              onSubTabChange={(nextSubTab) => {
                setBillingSubTab(nextSubTab);
                navigateToUrl(getAdminPath('billing', { billingSubTab: nextSubTab }));
              }}
              onClearAddModal={() => setOpenPaymentAddModal(false)}
              onClearReviewPayment={() => setSelectedPaymentForReview(null)}
              onNavigateToShop={(shopId) => handleNavigateToShops(shopId)}
              onShowToast={showToast}
              onAlertsChanged={refreshAdminAlerts}
            />
          )}

          {currentTab === 'backups' && (
            <AdminBackupsScreen
              searchQuery={headerSearch}
              onShowToast={showToast}
              onAlertsChanged={refreshAdminAlerts}
            />
          )}

          {currentTab === 'support' && (
            <AdminSupportScreen
              searchQuery={headerSearch}
              initialOpenNoticeModal={openSupportNoticeModal}
              initialSelectedTicketId={selectedTicketIdForSupport}
              onClearNoticeModal={() => setOpenSupportNoticeModal(false)}
              onClearSelectedTicket={() => setSelectedTicketIdForSupport(null)}
              onNavigateToShop={(shopId) => handleNavigateToShops(shopId)}
              onShowToast={showToast}
              onAlertsChanged={refreshAdminAlerts}
            />
          )}

          {currentTab === 'settings' && (
            <AdminSettingsScreen
              initialActiveTab={adminSettingsSubTab}
              onTabChange={(nextTab) => {
                setAdminSettingsSubTab(nextTab);
                navigateToUrl(getAdminPath('settings', { settingsSubTab: nextTab }));
              }}
              onShowToast={showToast}
              onLogout={logoutUser}
            />
          )}
        </main>

        <AdminMobileBottomNav
          currentTab={currentTab}
          onSelectTab={handleSelectTab}
          openTicketsCount={openTicketsCount}
          pendingPaymentsCount={pendingPaymentsCount}
          pendingRequestsCount={pendingRequestsCount}
          renewalAlertsCount={renewalAlertsCount}
        />
      </div>

      {toast && (
        <div
          className={`fixed bottom-20 md:bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl shadow-lg border text-xs font-semibold flex items-center gap-2 ${
            toast.type === 'danger'
              ? 'bg-rose-600 text-white border-rose-700'
              : 'bg-slate-900 text-white border-slate-800'
          }`}
        >
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
};
