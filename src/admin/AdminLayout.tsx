import React, { useState, useEffect } from 'react';
import { usePos } from '../context/PosContext';
import { api } from '../services/api';
import { AdminSidebar } from './AdminSidebar';
import { AdminTopHeader, AdminNotification } from './AdminTopHeader';
import { AdminMobileBottomNav } from './AdminMobileBottomNav';
import { AdminTab } from './types';
import { AdminDashboardScreen } from './screens/AdminDashboardScreen';
import { AdminShopsScreen } from './screens/AdminShopsScreen';
import { AdminBillingScreen } from './screens/AdminBillingScreen';
import { AdminSupportScreen } from './screens/AdminSupportScreen';
import { AdminSettingsScreen } from './screens/AdminSettingsScreen';

interface AdminLayoutProps {
  onSwitchToOwnerPos?: () => void;
}

export const AdminLayout: React.FC<AdminLayoutProps> = ({ onSwitchToOwnerPos }) => {
  const { currentUser, logoutUser } = usePos();
  const [currentTab, setCurrentTab] = useState<AdminTab>('dashboard');
  const [headerSearch, setHeaderSearch] = useState('');
  const [selectedShopIdForDetails, setSelectedShopIdForDetails] = useState<string | null>(null);
  const [billingSubTab, setBillingSubTab] = useState<'payments' | 'plans'>('payments');
  const [selectedPaymentForReview, setSelectedPaymentForReview] = useState<any | null>(null);
  const [openPaymentAddModal, setOpenPaymentAddModal] = useState(false);
  const [openSupportNoticeModal, setOpenSupportNoticeModal] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'danger' } | null>(null);
  const [adminNotifications, setAdminNotifications] = useState<AdminNotification[]>([]);
  const [pendingPaymentsCount, setPendingPaymentsCount] = useState(0);
  const [openTicketsCount, setOpenTicketsCount] = useState(0);

  const handleNavigateToSupport = (openNoticeModal = false) => {
    if (openNoticeModal) setOpenSupportNoticeModal(true);
    setCurrentTab('support');
  };

  const handleNavigateToShops = (shopId?: string) => {
    if (shopId) {
      setSelectedShopIdForDetails(shopId);
    }
    setCurrentTab('shops');
  };

  const handleNavigateToBilling = (subTab: 'payments' | 'plans' = 'payments', payment?: any, openAdd?: boolean) => {
    setBillingSubTab(subTab);
    if (payment) setSelectedPaymentForReview(payment);
    if (openAdd) setOpenPaymentAddModal(true);
    setCurrentTab('billing');
  };

  useEffect(() => {
    api.getAdminMetrics()
      .then((res) => {
        if (!res) return;
        const notifs: AdminNotification[] = [];
        const pendingList = res.pendingPayments || [];
        setPendingPaymentsCount(res.stats?.pendingPayments ?? pendingList.length);
        setOpenTicketsCount(res.stats?.openTickets ?? 0);

        if (pendingList.length > 0) {
          pendingList.forEach((p: any) => {
            notifs.push({
              id: `pay-${p._id || p.id}`,
              title: `Payment Review: ${p.shop || p.storeName || 'Shop'}`,
              message: `${p.method || 'bKash'} ${p.amount || ''} (TrxID: ${p.transactionId || 'N/A'}) awaits verification.`,
              type: 'payment',
              time: 'Pending',
              actionLabel: 'Review Payment',
              onAction: () => handleNavigateToBilling('payments', p),
            });
          });
        }
        if (res.stats?.openTickets && res.stats.openTickets > 0) {
          notifs.push({
            id: 'support-open-tickets',
            title: `${res.stats.openTickets} Open Support Tickets`,
            message: `Shop owners have ${res.stats.openTickets} open support request(s).`,
            type: 'support',
            time: 'Support',
            actionLabel: 'Open Support Inbox',
            onAction: () => handleNavigateToSupport(false),
          });
        }
        setAdminNotifications(notifs);
      })
      .catch(() => {});
  }, []);

  const showToast = (message: string, type: 'success' | 'danger' = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 3500);
  };

  const handleSelectTab = (tab: AdminTab) => {
    setCurrentTab(tab);
    setHeaderSearch('');
    if (tab !== 'shops') setSelectedShopIdForDetails(null);
    if (tab !== 'billing') {
      setSelectedPaymentForReview(null);
      setOpenPaymentAddModal(false);
    }
    if (tab !== 'support') {
      setOpenSupportNoticeModal(false);
    }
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
          notifications={adminNotifications}
          onLogout={logoutUser}
        />

        <main className="flex-1 overflow-y-auto pb-24 md:pb-6">
          {currentTab === 'dashboard' && (
            <AdminDashboardScreen
              searchQuery={headerSearch}
              onNavigateToShops={(shopId) => handleNavigateToShops(shopId)}
              onNavigateToBilling={(subTab) => handleNavigateToBilling(subTab)}
              onNavigateToSupport={() => handleNavigateToSupport(false)}
              onReviewPayment={(payment) => handleNavigateToBilling('payments', payment)}
              onAddPayment={() => handleNavigateToBilling('payments', undefined, true)}
              onSendBroadcast={() => handleNavigateToSupport(true)}
            />
          )}

          {currentTab === 'shops' && (
            <AdminShopsScreen
              initialSelectedShopId={selectedShopIdForDetails}
              searchQuery={headerSearch}
              onClearSelectedShop={() => setSelectedShopIdForDetails(null)}
              onShowToast={showToast}
              onSwitchToOwnerPos={onSwitchToOwnerPos}
            />
          )}

          {currentTab === 'billing' && (
            <AdminBillingScreen
              initialSubTab={billingSubTab}
              initialPaymentToReview={selectedPaymentForReview}
              initialOpenAddModal={openPaymentAddModal}
              searchQuery={headerSearch}
              onClearAddModal={() => setOpenPaymentAddModal(false)}
              onClearReviewPayment={() => setSelectedPaymentForReview(null)}
              onShowToast={showToast}
            />
          )}

          {currentTab === 'support' && (
            <AdminSupportScreen
              searchQuery={headerSearch}
              initialOpenNoticeModal={openSupportNoticeModal}
              onClearNoticeModal={() => setOpenSupportNoticeModal(false)}
              onShowToast={showToast}
            />
          )}

          {currentTab === 'settings' && (
            <AdminSettingsScreen onShowToast={showToast} onLogout={logoutUser} />
          )}
        </main>

        <AdminMobileBottomNav currentTab={currentTab} onSelectTab={handleSelectTab} />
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
