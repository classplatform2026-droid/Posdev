import React, { useState, useEffect, useRef } from 'react';
import { Lock, ArrowRight, WifiOff, RefreshCw, X, AlertTriangle, ArrowLeft, Store } from 'lucide-react';
import { PosProvider, usePos, ScreenType } from './context/PosContext';
import { api } from './services/api';
import { ScannerBridgeProvider } from './context/ScannerBridgeContext';
import { Sidebar } from './components/Sidebar';
import { TopHeader } from './components/TopHeader';
import { MobileBottomNav } from './components/MobileBottomNav';
import { ReceiptModal } from './components/ReceiptModal';
import { BarcodeScannerModal } from './components/BarcodeScannerModal';
import { DashboardScreen } from './screens/DashboardScreen';
import { PosScreen } from './screens/PosScreen';
import { ProductsScreen } from './screens/ProductsScreen';
import { SalesScreen } from './screens/SalesScreen';
import { DueScreen } from './screens/DueScreen';
import { ProfitAnalyticsScreen } from './screens/ProfitAnalyticsScreen';
import { PricingScreen } from './screens/PricingScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { LoginScreen } from './screens/LoginScreen';
import { LandingScreen } from './screens/LandingScreen';
import { MobileScannerScreen } from './screens/MobileScannerScreen';
import { AdminLayout } from './admin/AdminLayout';
import { ShopMasterLoader } from './components/ShopMasterLoader';
import { InstallPwaModal } from './components/InstallPwaModal';
import {
  parseRoute,
  getStorePath,
  getAdminPath,
  navigateToUrl,
  getDocumentTitleForPath,
} from './utils/router';

const MainLayout: React.FC = () => {
  const {
    currentUser,
    activeScreen,
    setActiveScreen,
    selectedSaleForReceipt,
    setSelectedSaleForReceipt,
    storeInfo,
    subscriptionSnapshot,
    subscriptionExpired,
    isPageEnabled,
    isInitialLoading,
    isOnline,
    pendingOfflineCount,
    isSyncing,
    blockedSyncItems,
    storageFullError,
    clearSyncBlockedNotice,
    clearStorageFullError,
    discardAllBlockedSyncItems,
    syncOfflineNow,
    suspendedAlertMessage,
    setSuspendedAlertMessage,
    sessionNoticeMessage,
    setSessionNoticeMessage,
    impersonatedStore,
    impersonateStore,
    exitImpersonation,
  } = usePos();

  const [headerSearch, setHeaderSearch] = useState('');
  const [barcodeModalOpen, setBarcodeModalOpen] = useState(false);
  const [offlineBannerDismissed, setOfflineBannerDismissed] = useState(false);
  const [confirmDiscardBlocked, setConfirmDiscardBlocked] = useState(false);
  const [adminSwitchStores, setAdminSwitchStores] = useState<Array<{ _id: string; name: string; phone?: string; status?: string }>>([]);
  const [isSwitchingStore, setIsSwitchingStore] = useState(false);
  const [isExitingAdminPos, setIsExitingAdminPos] = useState(false);

  useEffect(() => {
    if (isOnline) {
      setOfflineBannerDismissed(false);
    }
  }, [isOnline]);
  const [scannerRouteState, setScannerRouteState] = useState<{
    active: boolean;
    code: string | null;
  }>(() => {
    const parsed = parseRoute();
    return { active: parsed.zone === 'scanner', code: parsed.scannerCode };
  });
  const [adminViewMode, setAdminViewModeState] = useState<'admin' | 'pos'>(() => {
    const parsed = parseRoute();
    return parsed.zone === 'store' ? 'pos' : 'admin';
  });
  const [loaderMounted, setLoaderMounted] = useState(() => parseRoute().zone !== 'scanner');
  const [authView, setAuthViewState] = useState<'landing' | 'login'>(() => {
    const parsed = parseRoute();
    return (parsed.zone !== 'public' && parsed.zone !== 'scanner') || parsed.authView === 'login'
      ? 'login'
      : 'landing';
  });
  const pendingDeepLinkRef = useRef<string | null>(
    typeof window !== 'undefined' &&
      parseRoute().zone !== 'public' &&
      parseRoute().zone !== 'scanner'
      ? `${window.location.pathname}${window.location.search}`
      : null
  );

  const isPlatformAdmin = currentUser?.role === 'SuperAdmin' || currentUser?.role === 'Admin';

  useEffect(() => {
    if (!isPlatformAdmin || adminViewMode !== 'pos') return;
    let active = true;
    api.getAdminStores()
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res?.stores) ? res.stores : [];
        setAdminSwitchStores(
          list.map((s: any) => ({
            _id: String(s._id || s.id || ''),
            name: String(s.name || 'Unnamed Store'),
            phone: s.phone ? String(s.phone) : undefined,
            status: s.status ? String(s.status) : 'active',
          })).filter((s: { _id: string }) => Boolean(s._id))
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isPlatformAdmin, adminViewMode, impersonatedStore?.storeId]);

  const activeAdminStoreId = impersonatedStore?.storeId || storeInfo?.id || '';
  const activeAdminStoreName = impersonatedStore?.storeName || storeInfo?.name || 'Store';
  const activeAdminStoreStatus = impersonatedStore?.storeStatus || storeInfo?.status || 'active';

  const handleReturnToAdminPanel = async () => {
    if (isExitingAdminPos) return;
    setIsExitingAdminPos(true);
    try {
      await exitImpersonation();
      setAdminViewModeState('admin');
      navigateToUrl(getAdminPath('shops'));
    } finally {
      setIsExitingAdminPos(false);
    }
  };

  const handleQuickSwitchStore = async (targetStoreId: string) => {
    if (!targetStoreId || targetStoreId === activeAdminStoreId || isSwitchingStore) return;
    setIsSwitchingStore(true);
    try {
      await impersonateStore(targetStoreId);
    } finally {
      setIsSwitchingStore(false);
    }
  };

  const navigateAuthView = (view: 'landing' | 'login', replace = false) => {
    if (view === 'landing') {
      setSessionNoticeMessage(null);
      setSuspendedAlertMessage(null);
    }
    setAuthViewState(view);
    navigateToUrl(view === 'login' ? '/login' : '/', { replace });
  };

  // Keep URL synchronized on auth state changes, deep-link restores, and session notices
  useEffect(() => {
    const parsedNow = parseRoute();
    if (parsedNow.zone === 'scanner') {
      setScannerRouteState({ active: true, code: parsedNow.scannerCode });
      document.title = getDocumentTitleForPath(window.location.pathname);
      return;
    }

    if (!currentUser) {
      if (suspendedAlertMessage || sessionNoticeMessage) {
        navigateAuthView('login', true);
      } else if (parsedNow.zone !== 'public') {
        pendingDeepLinkRef.current = `${window.location.pathname}${window.location.search}`;
        navigateAuthView('login', true);
      } else {
        const targetView = parsedNow.authView;
        if (authView !== targetView) {
          setAuthViewState(targetView);
        }
        navigateToUrl(targetView === 'login' ? '/login' : '/', { replace: true });
      }
      return;
    }

    if (authView !== 'landing') {
      setAuthViewState('landing');
    }

    const pending = pendingDeepLinkRef.current;
    pendingDeepLinkRef.current = null;
    if (pending) {
      const pendingParsed = parseRoute(pending);
      if (isPlatformAdmin) {
        if (pendingParsed.zone === 'store') {
          setAdminViewModeState('pos');
          setActiveScreen(pendingParsed.storeScreen);
          navigateToUrl(pending, { replace: true });
        } else {
          setAdminViewModeState('admin');
          navigateToUrl(pendingParsed.zone === 'admin' ? pending : '/admin/dashboard', { replace: true });
        }
        return;
      } else if (pendingParsed.zone === 'store') {
        setActiveScreen(pendingParsed.storeScreen);
        navigateToUrl(pending, { replace: true });
        return;
      }
    }

    const currentParsed = parseRoute();
    if (isPlatformAdmin) {
      if (currentParsed.zone === 'store') {
        setAdminViewModeState('pos');
        document.title = getDocumentTitleForPath(window.location.pathname);
      } else if (currentParsed.zone === 'admin') {
        setAdminViewModeState('admin');
        document.title = getDocumentTitleForPath(window.location.pathname);
      } else {
        setAdminViewModeState('admin');
        navigateToUrl('/admin/dashboard', { replace: true });
      }
    } else {
      if (currentParsed.zone === 'store') {
        if (currentParsed.storeScreen !== activeScreen) {
          setActiveScreen(currentParsed.storeScreen);
        }
        document.title = getDocumentTitleForPath(window.location.pathname);
      } else {
        navigateToUrl(getStorePath(activeScreen), { replace: true });
      }
    }
  }, [currentUser, isPlatformAdmin, suspendedAlertMessage, sessionNoticeMessage]);

  // Sync browser Back / Forward buttons across all pages
  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseRoute();
      if (parsed.zone === 'scanner') {
        setScannerRouteState({ active: true, code: parsed.scannerCode });
        document.title = getDocumentTitleForPath(window.location.pathname);
        return;
      }
      setScannerRouteState({ active: false, code: null });

      if (!currentUser) {
        if (parsed.zone === 'public') {
          if (parsed.authView === 'landing') {
            setSessionNoticeMessage(null);
            setSuspendedAlertMessage(null);
          }
          setAuthViewState(parsed.authView);
        } else {
          pendingDeepLinkRef.current = `${window.location.pathname}${window.location.search}`;
          setAuthViewState('login');
          navigateToUrl('/login', { replace: true });
        }
        document.title = getDocumentTitleForPath(window.location.pathname);
        return;
      }

      if (isPlatformAdmin) {
        if (parsed.zone === 'store') {
          setAdminViewModeState('pos');
          setActiveScreen(parsed.storeScreen);
        } else if (parsed.zone === 'admin') {
          if (impersonatedStore) {
            exitImpersonation().catch(() => {});
          }
          setAdminViewModeState('admin');
        } else {
          if (impersonatedStore) {
            exitImpersonation().catch(() => {});
          }
          setAdminViewModeState('admin');
          navigateToUrl('/admin/dashboard', { replace: true });
        }
      } else {
        if (parsed.zone === 'store') {
          setActiveScreen(parsed.storeScreen);
        } else {
          navigateToUrl(getStorePath(activeScreen), { replace: true });
        }
      }
      document.title = getDocumentTitleForPath(window.location.pathname);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [currentUser, isPlatformAdmin, activeScreen, setActiveScreen, impersonatedStore, exitImpersonation]);

  const getSearchPlaceholder = () => {
    switch (activeScreen) {
      case 'pos':
        return 'Search product by name, barcode or SKU...';
      case 'products':
        return 'Search catalog products...';
      case 'sales':
        return 'Search invoice number or customer...';
      case 'due':
        return 'কাস্টমারের নাম বা ফোন দিয়ে খুঁজুন...';
      default:
        return 'Search anything in shop...';
    }
  };

  const handleHeaderSearchChange = (val: string) => {
    setHeaderSearch(val);
    if (val && activeScreen === 'dashboard') {
      setActiveScreen('pos');
    }
  };

  const renderContent = () => {
    if (scannerRouteState.active) {
      return <MobileScannerScreen initialCode={scannerRouteState.code} />;
    }

    if (!currentUser) {
      if (suspendedAlertMessage || sessionNoticeMessage || authView === 'login') {
        return <LoginScreen onBackToLanding={() => navigateAuthView('landing')} />;
      }
      return <LandingScreen onGoToLogin={() => navigateAuthView('login')} />;
    }

    if (isPlatformAdmin && adminViewMode === 'admin') {
      return (
        <AdminLayout
          onSwitchToOwnerPos={() => {
            setAdminViewModeState('pos');
            setActiveScreen('pos');
          }}
        />
      );
    }

    return (
      <div className="flex h-screen w-full bg-slate-50 text-slate-900 overflow-hidden font-sans">
        <Sidebar />

        <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
          <TopHeader
            searchPlaceholder={getSearchPlaceholder()}
            searchValue={headerSearch}
            onSearchChange={handleHeaderSearchChange}
            onBarcodeScanClick={() => setBarcodeModalOpen(true)}
          />

          {isPlatformAdmin && adminViewMode === 'pos' && (
            <div className="bg-slate-900 text-white px-4 py-2 text-xs font-semibold flex flex-wrap items-center justify-between gap-2 shadow-xs shrink-0 z-20 border-b border-slate-800">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    activeAdminStoreStatus === 'suspended' ? 'bg-rose-400' : 'bg-blue-400 animate-pulse'
                  }`}
                />
                <span className="truncate">
                  Admin View: <strong className="text-white">{activeAdminStoreName}</strong>
                </span>
                {activeAdminStoreStatus === 'suspended' && (
                  <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-200 border border-rose-400/30 text-[10px] font-bold uppercase tracking-wide shrink-0">
                    Suspended
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {adminSwitchStores.length > 0 && (
                  <label className="inline-flex items-center gap-1.5 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-200">
                    <Store className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                    <span className="sr-only">Switch shop</span>
                    <select
                      aria-label="Switch store POS"
                      value={activeAdminStoreId}
                      disabled={isSwitchingStore || isExitingAdminPos}
                      onChange={(e) => handleQuickSwitchStore(e.target.value)}
                      className="bg-slate-800 text-white text-[11px] font-semibold focus:outline-none max-w-[160px] sm:max-w-[220px] truncate cursor-pointer disabled:opacity-50"
                    >
                      {adminSwitchStores.map((s) => (
                        <option key={s._id} value={s._id} className="bg-slate-900 text-white">
                          {s.name}{s.status === 'suspended' ? ' (Suspended)' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <button
                  type="button"
                  disabled={isExitingAdminPos || isSwitchingStore}
                  onClick={handleReturnToAdminPanel}
                  className="bg-blue-600 hover:bg-blue-500 text-white px-3 py-1 rounded-lg text-xs font-bold transition-colors shadow-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{isExitingAdminPos ? 'Returning...' : 'Return to Admin Panel'}</span>
                </button>
              </div>
            </div>
          )}

          {(subscriptionSnapshot?.isExpiringSoon || subscriptionExpired || storeInfo.subscription?.status === 'expired') && (
            <div className="bg-amber-600 text-white px-4 py-2 text-xs font-semibold flex items-center justify-between shadow-xs shrink-0 z-10">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                <span>
                  {subscriptionSnapshot?.isExpiringSoon
                    ? `Standard Plan expires in ${subscriptionSnapshot.daysRemaining} day(s). Renew to keep unlimited sales and analytics.`
                    : 'Your store is on the Free plan. Upgrade to Standard (৳399/mo) for higher limits and analytics.'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveScreen('pricing')}
                className="bg-white text-amber-900 px-3 py-1 rounded-lg text-xs font-bold hover:bg-amber-50 transition-colors shadow-xs cursor-pointer"
              >
                View Plans
              </button>
            </div>
          )}

          {!isOnline && !offlineBannerDismissed && (
            <div className="bg-gradient-to-r from-amber-600 to-amber-700 text-white px-4 py-2.5 text-xs font-medium flex flex-wrap items-center justify-between gap-2 shadow-xs shrink-0 z-10 border-b border-amber-800">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 rounded-lg bg-amber-500/80 flex items-center justify-center shrink-0">
                  <WifiOff className="w-3.5 h-3.5 text-white" />
                </div>
                <div className="text-xs">
                  <span className="font-bold">অফলাইন মোড চালু:</span>
                  <span className="ml-1 opacity-90">
                    ইন্টারনেট সংযোগ ছাড়াও আপনার সকল বিক্রয় ও ক্যাশমেমো প্রিন্ট কাজ করবে।
                    {pendingOfflineCount > 0 ? ` (${pendingOfflineCount}টি তথ্য স্থানীয়ভাবে জমা রয়েছে, ইন্টারনেট পেলে স্বয়ংক্রিয়ভাবে সিঙ্ক হবে)` : ' ইন্টারনেট এলে বিক্রয়গুলো স্বয়ংক্রিয়ভাবে ক্লাউডে সিঙ্ক হবে।'}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 ml-auto shrink-0">
                <button
                  type="button"
                  onClick={() => syncOfflineNow()}
                  disabled={isSyncing}
                  className="px-3 py-1 bg-white/20 hover:bg-white/30 active:bg-white/40 text-white font-bold rounded-lg transition-colors flex items-center gap-1.5 text-xs cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>{isSyncing ? 'সিঙ্ক হচ্ছে...' : 'কানেকশন চেক'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOfflineBannerDismissed(true)}
                  aria-label="অফলাইন বার্তা বন্ধ করুন"
                  title="বন্ধ করুন"
                  className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 active:bg-white/35 text-white transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {storageFullError && (
            <div className="bg-amber-600 text-white px-4 py-2 text-xs font-medium flex flex-wrap items-center justify-between gap-2 shrink-0 z-10 border-b border-amber-700">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span className="font-semibold break-words">{storageFullError}</span>
              </div>
              <div className="flex items-center gap-2 ml-auto shrink-0">
                <button
                  type="button"
                  onClick={() => syncOfflineNow()}
                  disabled={isSyncing}
                  className="px-2.5 py-1 bg-white/20 hover:bg-white/30 text-white font-bold rounded-lg text-xs cursor-pointer disabled:opacity-50"
                >
                  সিঙ্ক করুন
                </button>
                <button
                  type="button"
                  onClick={() => clearStorageFullError()}
                  aria-label="স্টোরেজ সতর্কতা বন্ধ করুন"
                  className="p-1 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {blockedSyncItems.length > 0 && (
            <div className="bg-rose-600 text-white px-4 py-2.5 text-xs font-medium flex flex-wrap items-center justify-between gap-2 shadow-xs shrink-0 z-10 border-b border-rose-700">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 rounded-lg bg-rose-500/80 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-3.5 h-3.5 text-white" />
                </div>
                <div className="text-xs min-w-0">
                  <span className="font-bold">
                    সিঙ্ক সতর্কতা ({blockedSyncItems.length}টি আইটেম আটকে আছে):
                  </span>
                  <span className="ml-1 opacity-95 break-words">
                    {blockedSyncItems[0].label ? `[${blockedSyncItems[0].label}] ` : ''}
                    {blockedSyncItems[0].error}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 ml-auto shrink-0">
                {blockedSyncItems.some((b) => b.code === 'PLAN_LIMIT_REACHED') && (
                  <button
                    type="button"
                    onClick={() => setActiveScreen('pricing')}
                    className="px-3 py-1 bg-white text-rose-700 hover:bg-rose-50 font-bold rounded-lg transition-colors text-xs cursor-pointer"
                  >
                    প্ল্যান আপগ্রেড করুন
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDiscardBlocked(false);
                    syncOfflineNow();
                  }}
                  disabled={isSyncing}
                  className="px-3 py-1 bg-white/20 hover:bg-white/30 text-white font-bold rounded-lg transition-colors flex items-center gap-1.5 text-xs cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>{isSyncing ? 'সিঙ্ক হচ্ছে...' : 'পুনরায় চেষ্টা'}</span>
                </button>
                {confirmDiscardBlocked ? (
                  <button
                    type="button"
                    onClick={() => {
                      discardAllBlockedSyncItems();
                      setConfirmDiscardBlocked(false);
                    }}
                    className="px-2.5 py-1 bg-white text-rose-700 hover:bg-rose-50 font-bold rounded-lg text-xs cursor-pointer"
                  >
                    নিশ্চিত বাদ দিন
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDiscardBlocked(true)}
                    className="px-2.5 py-1 bg-rose-700/80 hover:bg-rose-800 text-white font-semibold rounded-lg text-xs cursor-pointer"
                  >
                    বাদ দিন
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDiscardBlocked(false);
                    clearSyncBlockedNotice();
                  }}
                  aria-label="সিঙ্ক সতর্কতা বন্ধ করুন"
                  title="বন্ধ করুন"
                  className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          <main className={`flex-1 min-h-0 ${activeScreen === 'pos' ? 'overflow-hidden flex flex-col' : 'overflow-y-auto pb-16 md:pb-0'}`}>
            {!isPageEnabled(activeScreen) ? (
              <div className="flex flex-col items-center justify-center min-h-[60vh] p-6 text-center max-w-md mx-auto">
                <div className="w-16 h-16 rounded-3xl bg-amber-100 text-amber-600 flex items-center justify-center mb-4 shadow-xs">
                  <Lock className="w-8 h-8" />
                </div>
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-700 bg-amber-100 px-3 py-1 rounded-full mb-2">
                  Access Disabled
                </span>
                <h3 className="text-lg font-bold text-slate-900">
                  এই ফিচারটি সাময়িকভাবে বন্ধ আছে
                </h3>
                <p className="text-xs text-slate-500 mt-1 mb-5">
                  The "{activeScreen.toUpperCase()}" page has been turned off by the platform administrator for your store.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const screens: ScreenType[] = ['dashboard', 'pos', 'due', 'products', 'sales', 'settings'];
                    const firstAvailable = screens.find((s) => isPageEnabled(s)) || 'dashboard';
                    setActiveScreen(firstAvailable);
                  }}
                  className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors shadow-xs flex items-center gap-1.5"
                >
                  <span>Return to Available Screen</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <>
                {activeScreen === 'dashboard' && <DashboardScreen />}
                {activeScreen === 'pos' && (
                  <PosScreen
                    searchQuery={headerSearch}
                    onOpenBarcodeModal={() => setBarcodeModalOpen(true)}
                  />
                )}
                {activeScreen === 'due' && <DueScreen />}
                {activeScreen === 'products' && <ProductsScreen />}
                {activeScreen === 'sales' && <SalesScreen />}
                {activeScreen === 'profit' && <ProfitAnalyticsScreen />}
                {activeScreen === 'pricing' && <PricingScreen />}
                {activeScreen === 'settings' && <SettingsScreen />}
              </>
            )}
          </main>

          <MobileBottomNav />
        </div>

        {selectedSaleForReceipt && (
          <ReceiptModal
            sale={selectedSaleForReceipt}
            onClose={() => setSelectedSaleForReceipt(null)}
            onNewSale={() => {
              setSelectedSaleForReceipt(null);
              setHeaderSearch('');
            }}
          />
        )}

        {barcodeModalOpen && (
          <BarcodeScannerModal onClose={() => setBarcodeModalOpen(false)} />
        )}
      </div>
    );
  };

  return (
    <>
      {loaderMounted && (
        <ShopMasterLoader
          isLoading={isInitialLoading}
          onComplete={() => setLoaderMounted(false)}
        />
      )}
      {renderContent()}
      <InstallPwaModal />
    </>
  );
};

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class GlobalErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('App ErrorBoundary caught:', error, errorInfo);
  }

  handleReset = () => {
    try {
      localStorage.removeItem('shoppos_jwt_token');
      localStorage.removeItem('shoppos_current_user');
      localStorage.removeItem('shoppos_sidebar_collapsed');
    } catch {}
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4 font-sans text-slate-800">
          <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-xl p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center mx-auto font-bold text-xl">
              !
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Application Notice</h2>
              <p className="text-xs text-slate-500 mt-1">
                {this.state.error?.message || 'A session or network error occurred.'}
              </p>
            </div>
            <button
              type="button"
              onClick={this.handleReset}
              className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors shadow-xs"
            >
              Clear Session & Return to Login
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <GlobalErrorBoundary>
      <PosProvider>
        <ScannerBridgeProvider>
          <MainLayout />
        </ScannerBridgeProvider>
      </PosProvider>
    </GlobalErrorBoundary>
  );
}
