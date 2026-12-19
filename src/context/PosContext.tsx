import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import {
  Product,
  CartItem,
  Sale,
  StoreInfo,
  StaffUser,
  PaymentMethod,
  Customer,
  CustomerTransaction,
  SubscriptionSnapshot,
  DashboardAnalyticsSummary,
  PlanFeatureKey,
} from '../types';
import {
  INITIAL_STORE_INFO,
  STORE_PRESETS,
} from '../data/mockData';
import {
  api,
  DbStatusResponse,
  setStoredToken,
  getStoredToken,
  invalidateClientCache,
  isLikelyNetworkError,
} from '../services/api';
import { playSound } from '../utils/sound';
import {
  connectSocket,
  disconnectSocket,
  subscribeToRealtimeEvent,
  isSocketConnected,
} from '../services/socket';
import {
  setActiveOfflineScope,
  getActiveOfflineScope,
  queueOfflineSale,
  queueOfflineOperation,
  generateOfflineInvoiceNo,
  cacheProductsLocally,
  getLocallyCachedProducts,
  cacheCategoriesLocally,
  getLocallyCachedCategories,
  cacheStoreInfoLocally,
  getLocallyCachedStoreInfo,
  cacheSalesLocally,
  getLocallyCachedSales,
  cacheCustomersLocally,
  getLocallyCachedCustomers,
  cacheSubscriptionLocally,
  getLocallyCachedSubscription,
  cacheAnalyticsSummaryLocally,
  getLocallyCachedAnalyticsSummary,
  getOfflineSalesQueue,
  getOfflineQueueCount,
  saveOfflineAuthProfile,
  markOfflineAuthSuspended,
  verifyOfflineAuthCredentials,
  updateOfflineAuthProfileUser,
  updateOfflineAuthProfileCredentials,
  hasOfflineAuthProfiles,
  normalizeBdPhoneClient,
  cacheStaffUsersLocally,
  getLocallyCachedStaffUsers,
} from '../services/offlineQueue';
import { syncEngine, SyncState, BlockedSyncItem } from '../services/syncEngine';
import {
  LocalBackupSnapshotInput,
  getLocalBackupConfig,
  runLocalBackup,
  subscribeToLocalBackupChanges,
} from '../services/localBackup';
import { parseRoute, getStorePath, navigateToUrl } from '../utils/router';

export type ScreenType = 'dashboard' | 'pos' | 'products' | 'sales' | 'due' | 'profit' | 'pricing' | 'settings';

interface PosContextType {
  isOnline: boolean;
  pendingOfflineCount: number;
  isSyncing: boolean;
  blockedSyncItems: BlockedSyncItem[];
  syncLastError: string | null;
  storageFullError: string | null;
  clearSyncBlockedNotice: () => void;
  clearStorageFullError: () => void;
  discardBlockedSyncItem: (id: string, kind: 'sale' | 'operation') => void;
  discardAllBlockedSyncItems: () => void;
  syncOfflineNow: () => Promise<void>;
  products: Product[];
  cart: CartItem[];
  sales: Sale[];
  customers: Customer[];
  fetchCustomers: () => Promise<void>;
  createCustomer: (data: { name: string; phone: string; address?: string; initialDue?: number }) => Promise<Customer>;
  collectCustomerPayment: (id: string, payload: { amount: number; paymentMethod?: string; note?: string }) => Promise<{ customer: Customer; transaction: CustomerTransaction }>;
  addCustomerDue: (id: string, payload: { amount: number; note?: string }) => Promise<Customer>;
  deleteCustomer: (id: string) => Promise<void>;
  storeInfo: StoreInfo;
  subscriptionSnapshot: SubscriptionSnapshot | null;
  analyticsSummary: DashboardAnalyticsSummary | null;
  gatewayCapabilities: { sslcommerzEnabled: boolean; manualPendingEnabled: boolean; webhookConfigured: boolean } | null;
  refreshSubscription: () => Promise<void>;
  canUseFeature: (featureKey: PlanFeatureKey) => boolean;
  currentUser: StaffUser | null;
  staffUsers: StaffUser[];
  activeScreen: ScreenType;
  setActiveScreen: (screen: ScreenType) => void;
  isMobileCartOpen: boolean;
  setIsMobileCartOpen: (open: boolean) => void;
  selectedSaleForReceipt: Sale | null;
  setSelectedSaleForReceipt: (sale: Sale | null) => void;
  dbStatus: DbStatusResponse | null;
  isLoading: boolean;
  isInitialLoading: boolean;
  socketConnected: boolean;
  suspendedAlertMessage: string | null;
  setSuspendedAlertMessage: (msg: string | null) => void;
  sessionNoticeMessage: string | null;
  setSessionNoticeMessage: (msg: string | null) => void;
  subscriptionExpired: boolean;
  addToCart: (product: Product, quantity?: number) => void;
  removeFromCart: (productId: string) => void;
  updateCartQuantity: (productId: string, delta: number) => void;
  setCartQuantity: (productId: string, quantity: number) => void;
  updateCartItemPrice: (productId: string, newPrice: number | undefined) => void;
  clearCart: () => void;
  discountType: 'percentage' | 'flat';
  discountValue: number;
  setDiscount: (type: 'percentage' | 'flat', value: number) => void;
  paymentMethod: PaymentMethod;
  setPaymentMethod: (method: PaymentMethod) => void;
  cashReceived: string;
  setCashReceived: (val: string) => void;
  cartSubtotal: number;
  discountAmount: number;
  cartTaxAmount: number;
  cartTotal: number;
  cartItemCount: number;
  completeSale: (customerInfo?: { name?: string; phone?: string }) => Promise<Sale | null>;
  categories: string[];
  addCategory: (name: string) => Promise<string>;
  deleteCategory: (name: string) => Promise<void>;
  addProduct: (product: Omit<Product, 'id'>) => Promise<void>;
  updateProduct: (id: string, product: Partial<Product>) => Promise<void>;
  deleteProduct: (id: string) => Promise<void>;
  adjustStock: (id: string, newStock: number) => Promise<void>;
  updateStoreInfo: (info: Partial<StoreInfo>) => Promise<void>;
  refreshStoreInfo: () => Promise<void>;
  isPageEnabled: (page: ScreenType) => boolean;
  isFeatureEnabled: (featureKey: string, defaultValue?: boolean) => boolean;
  switchStorePreset: (storeKey: 'grocery' | 'fashion' | 'electronics') => void;
  switchStaffUser: (user: StaffUser) => void;
  logoutUser: (options?: { skipNavigate?: boolean } | any) => void;
  loginUser: (user: StaffUser) => void;
  updateProfile: (payload: {
    name?: string;
    email?: string;
    altPhone?: string;
    nid?: string;
    address?: string;
    extraInfo?: string;
    currentPassword?: string;
    password?: string;
  }) => Promise<void>;
  loginWithCredentials: (creds: { number?: string; phone?: string; identifier?: string; password?: string; pin?: string }) => Promise<boolean>;
  impersonatedStore: { storeId: string; storeName: string; storeStatus?: string } | null;
  impersonateStore: (storeId: string) => Promise<boolean>;
  exitImpersonation: () => Promise<boolean>;
  refundSale: (saleId: string, note?: string) => Promise<Sale>;
  partialRefundSale: (
    saleId: string,
    payload: { returnedItems: Array<{ productId: string; quantity: number }>; note?: string }
  ) => Promise<{ sale: Sale; record: any }>;
  exchangeSale: (
    saleId: string,
    payload: {
      returnedItems: Array<{ productId: string; quantity: number }>;
      exchangeItems: Array<{ productId: string; quantity: number }>;
      settlementMethod?: PaymentMethod;
      note?: string;
    }
  ) => Promise<{ originalSale: Sale; exchangeSale: Sale; record: any }>;
  resetToDemoData: () => void;
  fetchStaffUsers: () => Promise<void>;
  createStaffUser: (payload: {
    name: string;
    email?: string;
    password?: string;
    pin?: string;
    role: string;
    permissions?: string[];
    phone?: string;
    number?: string;
  }) => Promise<void>;
  updateStaffUser: (
    id: string,
    updates: Partial<{
      name: string;
      role: string;
      permissions: string[];
      status: string;
      pin: string;
      password?: string;
      phone?: string;
      number?: string;
    }>
  ) => Promise<void>;
  deleteStaffUser: (id: string) => Promise<void>;
  hasPermission: (permission: string) => boolean;
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  playBeep: (type?: 'beep' | 'success' | 'delete') => void;
  refreshAllData: () => Promise<void>;
  isSidebarCollapsed: boolean;
  setIsSidebarCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  toggleSidebar: () => void;
  getBackupSnapshot: () => LocalBackupSnapshotInput;
}

const PosContext = createContext<PosContextType | undefined>(undefined);

const mergeQueuedSalesWithList = (baseSales: Sale[], scope?: string): Sale[] => {
  const queue = getOfflineSalesQueue(scope);
  const queueSales = queue.map((q) => ({
    id: q.offlineId,
    storeId: q.storeId,
    invoiceNo: q.invoiceNo,
    createdAt: q.createdAt,
    items: q.items,
    subtotal: q.subtotal,
    discountType: q.discountType,
    discountValue: q.discountValue,
    discountAmount: q.discountAmount,
    taxAmount: q.taxAmount,
    total: q.total,
    paymentMethod: q.paymentMethod as any,
    amountReceived: q.amountReceived,
    changeGiven: q.changeGiven,
    cashierName: q.cashierName,
    customerName: q.customerName,
    customerPhone: q.customerPhone,
    status: q.status,
    isOfflineQueued: true,
  } as Sale));
  const existingIds = new Set(baseSales.map((s) => s.id || s.invoiceNo));
  const newOffline = queueSales.filter((s) => !existingIds.has(s.id) && !existingIds.has(s.invoiceNo));
  return [...newOffline, ...baseSales];
};

export const PosProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [products, setProducts] = useState<Product[]>(() => getLocallyCachedProducts() || []);
  const [sales, setSales] = useState<Sale[]>(() => mergeQueuedSalesWithList(getLocallyCachedSales() || []));
  const [storeInfo, setStoreInfo] = useState<StoreInfo>(() => getLocallyCachedStoreInfo() || INITIAL_STORE_INFO);
  const [staffUsers, setStaffUsers] = useState<StaffUser[]>(() => getLocallyCachedStaffUsers() || []);
  const [categories, setCategories] = useState<string[]>(() => getLocallyCachedCategories() || []);

  // Realtime offline/online sync state
  const [syncState, setSyncState] = useState<SyncState>(syncEngine.getState());

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('shoppos_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const toggleSidebar = useCallback(() => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('shoppos_sidebar_collapsed', String(next));
      } catch {}
      return next;
    });
  }, []);

  const [currentUser, setCurrentUser] = useState<StaffUser | null>(() => {
    try {
      const token = localStorage.getItem('shoppos_jwt_token');
      if (!token) return null;
      const saved = localStorage.getItem('shoppos_current_user');
      if (!saved) return null;
      return JSON.parse(saved) as StaffUser;
    } catch {
      return null;
    }
  });

  const [dbStatus, setDbStatus] = useState<DbStatusResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [activeScreen, setActiveScreenState] = useState<ScreenType>(() => {
    const parsed = parseRoute();
    return parsed.zone === 'store' ? parsed.storeScreen : 'dashboard';
  });

  const setActiveScreen = useCallback((screen: ScreenType) => {
    setActiveScreenState(screen);
    navigateToUrl(getStorePath(screen));
  }, []);
  const [isMobileCartOpen, setIsMobileCartOpen] = useState(false);
  const [selectedSaleForReceipt, setSelectedSaleForReceipt] = useState<Sale | null>(null);
  const [socketConnected, setSocketConnected] = useState(isSocketConnected());
  const [suspendedAlertMessage, setSuspendedAlertMessage] = useState<string | null>(null);
  const [sessionNoticeMessage, setSessionNoticeMessage] = useState<string | null>(null);
  const [subscriptionExpired, setSubscriptionExpired] = useState(false);
  const [impersonatedStore, setImpersonatedStore] = useState<{
    storeId: string;
    storeName: string;
    storeStatus?: string;
  } | null>(null);

  const impersonatedStoreRef = useRef(impersonatedStore);
  impersonatedStoreRef.current = impersonatedStore;

  const currentUserRef = useRef<StaffUser | null>(currentUser);
  currentUserRef.current = currentUser;

  const [cart, setCart] = useState<CartItem[]>([]);
  const [discountType, setDiscountType] = useState<'percentage' | 'flat'>('flat');
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Cash');
  const [cashReceived, setCashReceived] = useState<string>('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [customers, setCustomers] = useState<Customer[]>(() => getLocallyCachedCustomers() || []);
  const [subscriptionSnapshot, setSubscriptionSnapshot] = useState<SubscriptionSnapshot | null>(() =>
    getLocallyCachedSubscription()
  );
  const [analyticsSummary, setAnalyticsSummary] = useState<DashboardAnalyticsSummary | null>(() =>
    getLocallyCachedAnalyticsSummary()
  );
  const [gatewayCapabilities, setGatewayCapabilities] = useState<{
    sslcommerzEnabled: boolean;
    manualPendingEnabled: boolean;
    webhookConfigured: boolean;
  } | null>(null);

  const autoBackupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestBackupSnapshotRef = useRef<LocalBackupSnapshotInput>({
    scope: getActiveOfflineScope(),
    storeInfo,
    categories,
    products,
    sales,
    customers,
  });

  useEffect(() => {
    latestBackupSnapshotRef.current = {
      scope: currentUser?.storeId || storeInfo?.id || getActiveOfflineScope(),
      storeInfo,
      categories,
      products,
      sales,
      customers,
    };
  }, [currentUser?.storeId, storeInfo, categories, products, sales, customers]);

  useEffect(() => {
    if (!currentUser || impersonatedStoreRef.current) return;
    const scope = currentUser.storeId || storeInfo?.id || getActiveOfflineScope();
    let timer: ReturnType<typeof setInterval> | null = null;

    const startTimer = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      const cfg = getLocalBackupConfig(scope);
      if (!cfg.autoBackupEnabled) return;
      const mins = Math.min(1440, Math.max(1, Number(cfg.autoBackupIntervalMinutes) || 15));
      timer = setInterval(() => {
        if (impersonatedStoreRef.current) return;
        runLocalBackup({
          trigger: 'auto',
          snapshot: latestBackupSnapshotRef.current,
          allowDownloadFallback: false,
        }).catch(() => {});
      }, mins * 60 * 1000);
    };

    startTimer();
    const unsub = subscribeToLocalBackupChanges(startTimer);

    return () => {
      if (timer) clearInterval(timer);
      if (autoBackupTimerRef.current) clearTimeout(autoBackupTimerRef.current);
      unsub();
    };
  }, [currentUser, storeInfo?.id]);

  // Periodic interval handles auto-backup updates into a single file
  const scheduleAutoBackup = useCallback(() => {}, []);

  const getBackupSnapshot = useCallback((): LocalBackupSnapshotInput => {
    return latestBackupSnapshotRef.current;
  }, []);

  const refreshSubscription = useCallback(async () => {
    const token = getStoredToken();
    if (!token) return;
    const scope = getActiveOfflineScope();
    invalidateClientCache('/api/subscription');
    invalidateClientCache('/api/analytics/summary');
    await Promise.allSettled([
      api.getSubscription().then((res) => {
        if (res?.subscription) {
          setSubscriptionSnapshot(res.subscription);
          cacheSubscriptionLocally(res.subscription, scope);
        }
        if (res?.gateway) {
          setGatewayCapabilities(res.gateway);
        }
      }).catch(() => {}),
      api.getAnalyticsSummary().then((res) => {
        if (res && res.today) {
          setAnalyticsSummary(res);
          cacheAnalyticsSummaryLocally(res, scope);
        }
      }).catch(() => {}),
    ]);
  }, []);

  const fetchAllData = useCallback(async () => {
    setIsLoading(true);
    try {
      const token = getStoredToken();
      let activeScope = impersonatedStoreRef.current?.storeId || getActiveOfflineScope();
      let hasSavedUser = false;
      try {
        const rawCur = localStorage.getItem('shoppos_current_user');
        if (rawCur) {
          const parsedCur = JSON.parse(rawCur);
          hasSavedUser = Boolean(parsedCur && (parsedCur.id || parsedCur._id));
          if (impersonatedStoreRef.current?.storeId) {
            activeScope = impersonatedStoreRef.current.storeId;
            setActiveOfflineScope(activeScope);
          } else if (parsedCur?.storeId || parsedCur?.id) {
            activeScope = String(parsedCur.storeId || parsedCur.id);
            setActiveOfflineScope(activeScope);
          }
        }
      } catch {}

      if (!token || (!currentUserRef.current && !hasSavedUser)) {
        if (token && !hasSavedUser && !currentUserRef.current) {
          setStoredToken(null);
        }
        setIsLoading(false);
        setIsInitialLoading(false);
        return;
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const cachedStore = getLocallyCachedStoreInfo(activeScope);
        if (cachedStore) {
          setStoreInfo(cachedStore);
          setSubscriptionExpired(cachedStore.subscription?.status === 'expired');
        }
        const cachedCats = getLocallyCachedCategories(activeScope);
        if (cachedCats && cachedCats.length > 0) setCategories(cachedCats);
        const cachedProds = getLocallyCachedProducts(activeScope);
        if (cachedProds) setProducts(cachedProds);
        const cachedSales = getLocallyCachedSales(activeScope) || [];
        setSales(mergeQueuedSalesWithList(cachedSales, activeScope));
        const cachedStaff = getLocallyCachedStaffUsers(activeScope);
        if (cachedStaff) setStaffUsers(cachedStaff);
        const cachedCusts = getLocallyCachedCustomers(activeScope);
        if (cachedCusts) setCustomers(cachedCusts);
        const cachedSub = getLocallyCachedSubscription(activeScope);
        if (cachedSub) setSubscriptionSnapshot(cachedSub);
        const cachedSum = getLocallyCachedAnalyticsSummary(activeScope);
        if (cachedSum) setAnalyticsSummary(cachedSum);
        return;
      }

      api.getDbStatus().then(setDbStatus).catch(() => {});

      await Promise.allSettled([
        api.getStore().then((res) => {
          if (res && res.store) {
            setStoreInfo(res.store);
            cacheStoreInfoLocally(res.store, activeScope);
            setSubscriptionExpired(res.store.subscription?.status === 'expired');
            const resolvedStoreId = res.store.id || (res.store as any)._id;
            if (res.store.status === 'active' && resolvedStoreId && currentUserRef.current?.storeId === resolvedStoreId) {
              markOfflineAuthSuspended({ storeId: resolvedStoreId, suspended: false });
            }
          }
        }).catch((err) => {
          if (!isLikelyNetworkError(err) && err?.status === 403 && (err?.code === 'ACCOUNT_SUSPENDED' || err?.code === 'USER_SUSPENDED')) {
            handleAccountSuspended({
              code: err.code,
              message: err.message,
              type: err.code === 'USER_SUSPENDED' ? 'user' : 'store',
            });
            return;
          }
          console.warn('[Offline Fallback] Store fetch notice, loading from cache:', err.message);
          const cached = getLocallyCachedStoreInfo(activeScope);
          if (cached) setStoreInfo(cached);
        }),

        api.getCategories().then((res) => {
          if (res.categories) {
            setCategories(res.categories);
            cacheCategoriesLocally(res.categories, activeScope);
          }
        }).catch((err) => {
          console.warn('[Offline Fallback] Categories fetch notice, loading from cache:', err.message);
          const cached = getLocallyCachedCategories(activeScope);
          if (cached && cached.length > 0) setCategories(cached);
        }),

        api.getProducts().then((res) => {
          if (res.products) {
            setProducts(res.products);
            cacheProductsLocally(res.products, activeScope);
          }
        }).catch((err) => {
          console.warn('[Offline Fallback] Products fetch notice, loading from local cache:', err.message);
          const cached = getLocallyCachedProducts(activeScope);
          if (cached && cached.length > 0) {
            setProducts(cached);
          }
        }),

        api.getSales().then((res) => {
          if (res.sales) {
            const merged = mergeQueuedSalesWithList(res.sales, activeScope);
            setSales(merged);
            cacheSalesLocally(merged, activeScope);
          }
        }).catch((err) => {
          console.warn('[Offline Fallback] Sales fetch notice, loading from local cache:', err.message);
          const cached = getLocallyCachedSales(activeScope) || [];
          setSales(mergeQueuedSalesWithList(cached, activeScope));
        }),

        api.getMe().then((res) => {
          if (res.user) {
            const normalizedUser: StaffUser = {
              id: res.user._id,
              storeId: res.user.storeId,
              name: res.user.name,
              email: res.user.email,
              role: res.user.role,
              avatarInitials: res.user.name.charAt(0).toUpperCase(),
              pin: res.user.pin,
              permissions: res.user.permissions,
              status: res.user.status,
              phone: res.user.phone,
              altPhone: res.user.altPhone,
              nid: res.user.nid,
              address: res.user.address,
              extraInfo: res.user.extraInfo,
              lastLogin: res.user.lastLogin,
            };
            const activeImp = res.impersonation?.active && res.impersonation.storeId
              ? {
                  storeId: res.impersonation.storeId,
                  storeName: res.impersonation.storeName || '',
                  storeStatus: res.impersonation.storeStatus || 'active',
                }
              : null;
            impersonatedStoreRef.current = activeImp;
            setImpersonatedStore(activeImp);
            setActiveOfflineScope(activeImp?.storeId || normalizedUser.storeId || normalizedUser.id);
            currentUserRef.current = normalizedUser;
            setCurrentUser(normalizedUser);
            if (!activeImp) {
              updateOfflineAuthProfileUser(normalizedUser);
            }
            try {
              localStorage.setItem('shoppos_current_user', JSON.stringify(normalizedUser));
            } catch {}
          }
        }).catch((err) => {
          console.warn('[MongoDB] User profile notice:', err.message);
          if (!isLikelyNetworkError(err)) {
            if (err.status === 403 && (err.code === 'ACCOUNT_SUSPENDED' || err.code === 'USER_SUSPENDED')) {
              handleAccountSuspended({
                code: err.code,
                message: err.message,
                type: err.code === 'USER_SUSPENDED' ? 'user' : 'store',
              });
              return;
            }
            if (err.status === 401 || (err.message && err.message.includes('User account no longer exists'))) {
              setSessionNoticeMessage(err.message || 'User account no longer exists. Please sign in again.');
              logoutUser({ skipNavigate: true });
            }
          }
        }),

        api.getUsers().then((res) => {
          if (res.users) {
            const normalizedStaff: StaffUser[] = res.users.map((u) => ({
              id: u._id,
              storeId: u.storeId,
              name: u.name,
              email: u.email,
              role: u.role,
              avatarInitials: u.name.charAt(0).toUpperCase(),
              pin: u.pin,
              permissions: u.permissions,
              status: u.status,
              phone: u.phone,
              lastLogin: u.lastLogin,
            }));
            setStaffUsers(normalizedStaff);
            cacheStaffUsersLocally(normalizedStaff, activeScope);
          }
        }).catch((err) => {
          console.warn('[Offline Fallback] Staff users notice, loading from cache:', err.message);
          const cachedStaff = getLocallyCachedStaffUsers(activeScope);
          if (cachedStaff) setStaffUsers(cachedStaff);
        }),

        api.getCustomers().then((res) => {
          if (res.customers) {
            setCustomers(res.customers);
            cacheCustomersLocally(res.customers, activeScope);
          }
        }).catch((err) => {
          console.warn('[Offline Fallback] Customers fetch notice, loading from cache:', err.message);
          const cached = getLocallyCachedCustomers(activeScope);
          if (cached && cached.length > 0) setCustomers(cached);
        }),

        api.getSubscription().then((res) => {
          if (res?.subscription) {
            setSubscriptionSnapshot(res.subscription);
            cacheSubscriptionLocally(res.subscription, activeScope);
          }
          if (res?.gateway) {
            setGatewayCapabilities(res.gateway);
          }
        }).catch(() => {
          const cachedSub = getLocallyCachedSubscription(activeScope);
          if (cachedSub) setSubscriptionSnapshot(cachedSub);
        }),

        api.getAnalyticsSummary().then((res) => {
          if (res && res.today) {
            setAnalyticsSummary(res);
            cacheAnalyticsSummaryLocally(res, activeScope);
          }
        }).catch(() => {
          const cachedSum = getLocallyCachedAnalyticsSummary(activeScope);
          if (cachedSum) setAnalyticsSummary(cachedSum);
        }),
      ]);
    } finally {
      setIsLoading(false);
      setIsInitialLoading(false);
    }
  }, []);

  const refreshAllData = useCallback(async () => {
    invalidateClientCache();
    await fetchAllData();
  }, [fetchAllData]);

  // Subscribe to background syncEngine state & offline events
  useEffect(() => {
    const unsub = syncEngine.subscribe((state) => {
      setSyncState(state);
    });
    return unsub;
  }, []);

  useEffect(() => {
    const handleSyncComplete = (e: any) => {
      const count = e?.detail?.count || 0;
      if (count > 0) {
        invalidateClientCache();
        fetchAllData();
      }
    };
    window.addEventListener('shoppos:offline_sync_completed', handleSyncComplete);
    return () => window.removeEventListener('shoppos:offline_sync_completed', handleSyncComplete);
  }, [fetchAllData]);

  const syncOfflineNow = async () => {
    await syncEngine.syncOfflineSales(true);
  };

  const clearSyncBlockedNotice = () => {
    syncEngine.clearBlockedNotice();
  };

  const clearStorageFullError = () => {
    syncEngine.clearStorageFullError();
  };

  const discardBlockedSyncItem = (id: string, kind: 'sale' | 'operation') => {
    syncEngine.discardBlockedItem(id, kind);
  };

  const discardAllBlockedSyncItems = () => {
    syncEngine.discardAllBlockedItems();
  };

  useEffect(() => {
    if (currentUser) {
      setActiveOfflineScope(impersonatedStore?.storeId || currentUser.storeId || currentUser.id);
    }
  }, [currentUser?.storeId, currentUser?.id, impersonatedStore?.storeId]);

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  const wasOnlineRef = useRef<boolean>(syncState.isOnline);
  useEffect(() => {
    const transitionedOnline = !wasOnlineRef.current && syncState.isOnline;
    wasOnlineRef.current = syncState.isOnline;
    if (!syncState.isOnline || !currentUser) return;

    const token = getStoredToken();
    if (token && !isSocketConnected()) {
      connectSocket(token);
    }
    if (transitionedOnline) {
      const pending = getOfflineQueueCount(impersonatedStoreRef.current?.storeId || currentUser.storeId || currentUser.id);
      if (pending > 0) {
        // Sync queued offline mutations FIRST before refreshing from server to avoid reverting stock/due briefly
        syncEngine.syncOfflineSales(false).finally(() => {
          invalidateClientCache();
          fetchAllData();
        });
      } else {
        invalidateClientCache();
        fetchAllData();
      }
    }
  }, [syncState.isOnline, currentUser?.id, fetchAllData]);

  useEffect(() => {
    const token = getStoredToken();
    if (token) {
      connectSocket(token);
    }

    const unsubConnect = subscribeToRealtimeEvent('connect', () => setSocketConnected(true));
    const unsubDisconnect = subscribeToRealtimeEvent('disconnect', () => setSocketConnected(false));
    const unsubSuspended = subscribeToRealtimeEvent('ACCOUNT_SUSPENDED', (data: any) => {
      handleAccountSuspended({
        type: 'store',
        code: 'ACCOUNT_SUSPENDED',
        storeId: data?.storeId,
        message: data?.message,
      });
    });
    const unsubUserSuspended = subscribeToRealtimeEvent('USER_SUSPENDED', (data: any) => {
      const activeUser = currentUserRef.current;
      if (data?.userId && activeUser && data.userId === activeUser.id) {
        handleAccountSuspended({
          type: 'user',
          code: 'USER_SUSPENDED',
          userId: data.userId,
          storeId: data.storeId,
          message: data?.message,
        });
      } else if (data?.userId) {
        setStaffUsers((prev) => {
          const next = prev.map((u) => (u.id === data.userId ? { ...u, status: 'suspended' as const } : u));
          cacheStaffUsersLocally(next, getActiveOfflineScope());
          return next;
        });
      }
    });
    const unsubUserActivated = subscribeToRealtimeEvent('USER_ACTIVATED', (data: any) => {
      if (data?.userId) {
        markOfflineAuthSuspended({ userId: data.userId, suspended: false });
        setStaffUsers((prev) => {
          const next = prev.map((u) => (u.id === data.userId ? { ...u, status: 'active' as const } : u));
          cacheStaffUsersLocally(next, getActiveOfflineScope());
          return next;
        });
      }
    });
    const unsubActivated = subscribeToRealtimeEvent('ACCOUNT_ACTIVATED', (data: any) => {
      if (data?.storeId) {
        markOfflineAuthSuspended({ storeId: data.storeId, suspended: false });
      }
      setSuspendedAlertMessage(null);
      fetchAllData();
    });
    const unsubStoreUpdated = subscribeToRealtimeEvent('STORE_UPDATED', (data: any) => {
      if (data?.store) {
        setStoreInfo((prev) => ({ ...prev, ...data.store }));
      }
    });
    const unsubFeaturesUpdated = subscribeToRealtimeEvent('FEATURES_UPDATED', (data: any) => {
      if (data?.features) {
        setStoreInfo((prev) => ({
          ...prev,
          features: { ...(prev.features || {}), ...data.features },
        }));
      }
      refreshSubscription();
    });
    const unsubSubUpdated = subscribeToRealtimeEvent('SUBSCRIPTION_UPDATED', () => {
      refreshStoreInfo();
      refreshSubscription();
    });
    const unsubSubExpired = subscribeToRealtimeEvent('SUBSCRIPTION_EXPIRED', () => {
      refreshStoreInfo();
      refreshSubscription();
    });
    const unsubPaymentApproved = subscribeToRealtimeEvent('PAYMENT_APPROVED', () => {
      refreshStoreInfo();
      refreshSubscription();
    });

    const handleUnauthorized = (e: any) => {
      if (!currentUserRef.current) return;
      const msg = e?.detail?.message || 'User account no longer exists or session expired. Please sign in again.';
      setSessionNoticeMessage(msg);
      logoutUser({ skipNavigate: true });
    };
    const handleWindowSuspended = (e: any) => {
      const code = e?.detail?.code;
      handleAccountSuspended({
        code,
        type: code === 'USER_SUSPENDED' ? 'user' : 'store',
        message: e?.detail?.message,
      });
    };
    window.addEventListener('shoppos:auth_unauthorized', handleUnauthorized);
    window.addEventListener('shoppos:account_suspended', handleWindowSuspended);

    return () => {
      window.removeEventListener('shoppos:auth_unauthorized', handleUnauthorized);
      window.removeEventListener('shoppos:account_suspended', handleWindowSuspended);
      unsubConnect();
      unsubDisconnect();
      unsubSuspended();
      unsubUserSuspended();
      unsubUserActivated();
      unsubActivated();
      unsubStoreUpdated();
      unsubFeaturesUpdated();
      unsubSubUpdated();
      unsubSubExpired();
      unsubPaymentApproved();
    };
  }, [fetchAllData, refreshSubscription]);

  const playBeep = useCallback((type: 'beep' | 'success' | 'delete' = 'beep') => {
    if (soundEnabled) {
      playSound(type);
    }
  }, [soundEnabled]);

  const cartSubtotal = cart.reduce((sum, item) => {
    const unitPrice = typeof item.customPrice === 'number' ? item.customPrice : item.product.price;
    return sum + unitPrice * item.quantity;
  }, 0);
  const discountAmount =
    discountType === 'percentage'
      ? Math.round((cartSubtotal * Math.min(100, Math.max(0, discountValue))) / 100)
      : Math.min(cartSubtotal, Math.max(0, discountValue));
  const amountAfterDiscount = Math.max(0, cartSubtotal - discountAmount);
  const cartTaxAmount = Math.round((amountAfterDiscount * storeInfo.taxRate) / 100);
  const cartTotal = amountAfterDiscount + cartTaxAmount;
  const cartItemCount = cart.reduce((count, item) => count + item.quantity, 0);

  const addToCart = (product: Product, quantity = 1) => {
    if (product.stock <= 0) return;
    playBeep('beep');
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        const newQty = Math.min(product.stock, existing.quantity + quantity);
        return prev.map((item) =>
          item.product.id === product.id ? { ...item, quantity: newQty } : item
        );
      }
      return [...prev, { product, quantity: Math.min(product.stock, quantity) }];
    });
  };

  const removeFromCart = (productId: string) => {
    playBeep('delete');
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const updateCartQuantity = (productId: string, delta: number) => {
    setCart((prev) => {
      return prev
        .map((item) => {
          if (item.product.id === productId) {
            const newQty = item.quantity + delta;
            if (newQty <= 0) return null;
            if (newQty > item.product.stock) return item;
            return { ...item, quantity: newQty };
          }
          return item;
        })
        .filter(Boolean) as CartItem[];
    });
  };

  const setCartQuantity = (productId: string, quantity: number) => {
    if (quantity <= 0) {
      removeFromCart(productId);
      return;
    }
    setCart((prev) =>
      prev.map((item) => {
        if (item.product.id === productId) {
          return { ...item, quantity: Math.min(item.product.stock, quantity) };
        }
        return item;
      })
    );
  };

  const updateCartItemPrice = (productId: string, newPrice: number | undefined) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.product.id === productId) {
          if (newPrice === undefined || Number.isNaN(newPrice) || newPrice === item.product.price) {
            const { customPrice: _removed, ...rest } = item;
            return rest;
          }
          return { ...item, customPrice: Math.max(0, newPrice) };
        }
        return item;
      })
    );
  };

  const clearCart = () => {
    setCart([]);
    setDiscountValue(0);
    setCashReceived('');
  };

  const setDiscount = (type: 'percentage' | 'flat', value: number) => {
    setDiscountType(type);
    setDiscountValue(value);
  };

  const hasPermission = (permission: string): boolean => {
    if (!currentUser) return false;
    if (currentUser.role === 'SuperAdmin') return true;
    return currentUser.permissions?.includes(permission) ?? false;
  };

  const getOfflineScope = () => currentUser?.storeId || storeInfo?.id || getActiveOfflineScope();
  const isCurrentlyOffline = () => !syncState.isOnline || (typeof navigator !== 'undefined' && !navigator.onLine);

  const completeSale = async (customerInfo?: { name?: string; phone?: string }): Promise<Sale | null> => {
    if (cart.length === 0) return null;
    const isDigital = paymentMethod === 'bKash' || paymentMethod === 'Nagad' || paymentMethod === 'Card';
    const isDue = paymentMethod === 'Due';
    const receivedNum = isDigital
      ? cartTotal
      : isDue
      ? 0
      : cashReceived.trim() !== ''
      ? parseFloat(cashReceived)
      : undefined;
    const changeGiven = !isDue && typeof receivedNum === 'number' && receivedNum >= cartTotal ? receivedNum - cartTotal : 0;
    const isOffline =
      !syncState.isOnline || (typeof navigator !== 'undefined' && !navigator.onLine);
    const activeScope = currentUser?.storeId || storeInfo?.id || getActiveOfflineScope();
    const nextInvoiceNo = isOffline
      ? generateOfflineInvoiceNo()
      : (1000 + sales.length + 1).toString();

    const salePayload = {
      storeId: activeScope !== 'default' ? activeScope : undefined,
      invoiceNo: nextInvoiceNo,
      createdAt: new Date().toISOString(),
      items: cart.map((item) => {
        const unitPrice = typeof item.customPrice === 'number' ? item.customPrice : item.product.price;
        return {
          productId: item.product.id,
          productName: item.product.name,
          quantity: item.quantity,
          unitPrice,
          totalPrice: unitPrice * item.quantity,
          costPrice: typeof item.product.costPrice === 'number' ? item.product.costPrice : 0,
        };
      }),
      subtotal: cartSubtotal,
      discountType,
      discountValue,
      discountAmount,
      taxAmount: cartTaxAmount,
      total: cartTotal,
      paymentMethod,
      amountReceived: receivedNum,
      changeGiven,
      cashierId: currentUser?.id,
      cashierName: currentUser?.name || 'Cashier',
      customerName: customerInfo?.name,
      customerPhone: customerInfo?.phone,
      status: 'completed' as const,
    };

    const finalizeOfflineCheckout = (overrideInvoiceNo?: string): Sale => {
      const offlineInvoice = overrideInvoiceNo?.startsWith('OFF-')
        ? overrideInvoiceNo
        : generateOfflineInvoiceNo();
      const offlineSale = queueOfflineSale({ ...salePayload, invoiceNo: offlineInvoice });

      setSales((prev) => {
        const nextSales = [offlineSale, ...prev];
        cacheSalesLocally(nextSales, activeScope);
        return nextSales;
      });
      setProducts((prev) => {
        const qtyMap = new Map<string, number>();
        for (const item of cart) {
          qtyMap.set(item.product.id, (qtyMap.get(item.product.id) || 0) + item.quantity);
        }
        const nextProducts = prev.map((p) => {
          const soldQty = qtyMap.get(p.id);
          if (soldQty && soldQty > 0) {
            return { ...p, stock: Math.max(0, p.stock - soldQty) };
          }
          return p;
        });
        cacheProductsLocally(nextProducts, activeScope);
        return nextProducts;
      });
      clearCart();
      setIsMobileCartOpen(false);
      setSelectedSaleForReceipt(offlineSale);
      playBeep('success');

      if (!isDigital && (salePayload.paymentMethod === 'Due' || (typeof salePayload.amountReceived === 'number' && salePayload.amountReceived < salePayload.total))) {
        const dueAmt = salePayload.paymentMethod === 'Due' ? salePayload.total : (salePayload.total - (salePayload.amountReceived || 0));
        if (dueAmt > 0 && (salePayload.customerPhone || salePayload.customerName)) {
          setCustomers((prev) => {
            const rawPhone = (salePayload.customerPhone || '').trim();
            const normPhone = normalizeBdPhoneClient(rawPhone);
            const cleanName = (salePayload.customerName || '').trim();
            const existing = prev.find((c) => {
              if (normPhone && normalizeBdPhoneClient(c.phone) === normPhone) return true;
              if (rawPhone && c.phone === rawPhone) return true;
              if (!normPhone && cleanName && c.name.trim().toLowerCase() === cleanName.toLowerCase()) return true;
              return false;
            });
            const now = new Date().toISOString();
            const txId = `tx_off_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            if (existing) {
              const newDue = (existing.totalDue || 0) + dueAmt;
              const next = prev.map((c) => c.id === existing.id ? {
                ...c,
                totalDue: newDue,
                lastTransactionDate: now,
                transactions: [{
                  id: txId,
                  customerId: c.id,
                  type: 'due' as const,
                  amount: dueAmt,
                  balanceAfter: newDue,
                  date: now,
                  invoiceNo: offlineSale.invoiceNo,
                  note: `বাকি বিক্রয় (অফলাইন - Invoice #${offlineSale.invoiceNo})`,
                }, ...(c.transactions || [])],
              } : c);
              cacheCustomersLocally(next, activeScope);
              return next;
            } else {
              const newCustId = `cust_off_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
              const newCust: Customer = {
                id: newCustId,
                name: cleanName || 'Customer',
                phone: normPhone || rawPhone || '',
                totalDue: dueAmt,
                totalPaid: 0,
                createdAt: now,
                lastTransactionDate: now,
                transactions: [{
                  id: txId,
                  customerId: newCustId,
                  type: 'due' as const,
                  amount: dueAmt,
                  balanceAfter: dueAmt,
                  date: now,
                  invoiceNo: offlineSale.invoiceNo,
                  note: `বাকি বিক্রয় (অফলাইন - Invoice #${offlineSale.invoiceNo})`,
                }],
              };
              const next = [newCust, ...prev];
              cacheCustomersLocally(next, activeScope);
              return next;
            }
          });
        }
      }

      scheduleAutoBackup();
      return offlineSale;
    };

    // 1. If currently offline, queue immediately and complete checkout locally
    if (isOffline) {
      return finalizeOfflineCheckout(nextInvoiceNo);
    }

    try {
      const res = await api.createSale(salePayload);
      const created = res.sale;
      setSales((prev) => {
        const nextSales = [created, ...prev];
        cacheSalesLocally(nextSales, activeScope);
        return nextSales;
      });
      setProducts((prev) => {
        const qtyMap = new Map<string, number>();
        for (const item of cart) {
          qtyMap.set(item.product.id, (qtyMap.get(item.product.id) || 0) + item.quantity);
        }
        const nextProducts = prev.map((p) => {
          const soldQty = qtyMap.get(p.id);
          if (soldQty && soldQty > 0) {
            return { ...p, stock: Math.max(0, p.stock - soldQty) };
          }
          return p;
        });
        cacheProductsLocally(nextProducts, activeScope);
        return nextProducts;
      });
      clearCart();
      setIsMobileCartOpen(false);
      setSelectedSaleForReceipt(created);
      playBeep('success');

      if (salePayload.paymentMethod === 'Due' || (typeof salePayload.amountReceived === 'number' && salePayload.amountReceived < salePayload.total)) {
        api.getCustomers().then((cRes) => {
          if (cRes.customers) {
            setCustomers(cRes.customers);
            cacheCustomersLocally(cRes.customers, activeScope);
          }
        }).catch(() => {});
      }

      refreshSubscription();
      scheduleAutoBackup();
      return created;
    } catch (err: any) {
      // 2. If network/gateway fails mid-checkout, gracefully save to offline queue so the sale is never lost
      if (isLikelyNetworkError(err)) {
        console.warn('[POS] Network dropped during checkout, saving to offline queue...');
        return finalizeOfflineCheckout();
      }

      console.error('Failed to complete sale on server:', err);
      throw err;
    }
  };

  const addProduct = async (newProdData: Omit<Product, 'id'>) => {
    const activeScope = getOfflineScope();
    const saveOfflineProduct = () => {
      const skuClean = (newProdData.sku || '').trim().toLowerCase();
      const barcodeClean = (newProdData.barcode || '').trim().toLowerCase();
      if (skuClean && products.some((p) => (p.sku || '').trim().toLowerCase() === skuClean)) {
        throw new Error(`এই SKU ("${newProdData.sku}") ইতোমধ্যে অন্য পণ্যে ব্যবহৃত হয়েছে।`);
      }
      if (barcodeClean && products.some((p) => (p.barcode || '').trim().toLowerCase() === barcodeClean)) {
        throw new Error(`এই বারকোড ("${newProdData.barcode}") ইতোমধ্যে অন্য পণ্যে ব্যবহৃত হয়েছে।`);
      }
      const tempId = `prod_off_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const localProd: Product = {
        ...newProdData,
        id: tempId,
        storeId: activeScope !== 'default' ? activeScope : undefined,
      };
      setProducts((prev) => {
        const next = [localProd, ...prev];
        cacheProductsLocally(next, activeScope);
        return next;
      });
      queueOfflineOperation(
        'product_create',
        { tempProductId: tempId, product: newProdData },
        activeScope
      );
      scheduleAutoBackup();
    };

    if (isCurrentlyOffline()) {
      saveOfflineProduct();
      return;
    }

    try {
      const res = await api.createProduct(newProdData);
      setProducts((prev) => {
        const next = [res.product, ...prev];
        cacheProductsLocally(next, activeScope);
        return next;
      });
      refreshSubscription();
      scheduleAutoBackup();
    } catch (err: any) {
      if (isLikelyNetworkError(err)) {
        saveOfflineProduct();
        return;
      }
      console.error('Failed to create product:', err);
      throw err;
    }
  };

  const updateProduct = async (id: string, updates: Partial<Product>) => {
    const activeScope = getOfflineScope();
    const saveOfflineProductUpdate = () => {
      setProducts((prev) => {
        const next = prev.map((p) => (p.id === id ? { ...p, ...updates } : p));
        cacheProductsLocally(next, activeScope);
        return next;
      });
      queueOfflineOperation('product_update', { productId: id, updates }, activeScope);
      scheduleAutoBackup();
    };

    if (isCurrentlyOffline()) {
      saveOfflineProductUpdate();
      return;
    }

    try {
      const res = await api.updateProduct(id, updates);
      setProducts((prev) => {
        const next = prev.map((p) => (p.id === id ? res.product : p));
        cacheProductsLocally(next, activeScope);
        return next;
      });
      scheduleAutoBackup();
    } catch (err: any) {
      if (isLikelyNetworkError(err)) {
        saveOfflineProductUpdate();
        return;
      }
      console.error('Failed to update product:', err);
      throw err;
    }
  };

  const deleteProduct = async (id: string) => {
    const activeScope = getOfflineScope();
    const saveOfflineProductDelete = () => {
      setProducts((prev) => {
        const next = prev.filter((p) => p.id !== id);
        cacheProductsLocally(next, activeScope);
        return next;
      });
      removeFromCart(id);
      queueOfflineOperation('product_delete', { productId: id }, activeScope);
      scheduleAutoBackup();
    };

    if (isCurrentlyOffline()) {
      saveOfflineProductDelete();
      return;
    }

    try {
      await api.deleteProduct(id);
      setProducts((prev) => {
        const next = prev.filter((p) => p.id !== id);
        cacheProductsLocally(next, activeScope);
        return next;
      });
      removeFromCart(id);
      refreshSubscription();
      scheduleAutoBackup();
    } catch (err: any) {
      if (isLikelyNetworkError(err)) {
        saveOfflineProductDelete();
        return;
      }
      console.error('Failed to delete product on server:', err);
      throw err;
    }
  };

  const adjustStock = async (id: string, newStock: number) => {
    const activeScope = getOfflineScope();
    const safeStock = Math.max(0, newStock);
    const saveOfflineStock = () => {
      setProducts((prev) => {
        const next = prev.map((p) => (p.id === id ? { ...p, stock: safeStock } : p));
        cacheProductsLocally(next, activeScope);
        return next;
      });
      queueOfflineOperation('stock_adjust', { productId: id, stock: safeStock }, activeScope);
      scheduleAutoBackup();
    };

    if (isCurrentlyOffline()) {
      saveOfflineStock();
      return;
    }

    try {
      const res = await api.adjustStock(id, safeStock);
      setProducts((prev) => {
        const next = prev.map((p) => (p.id === id ? res.product : p));
        cacheProductsLocally(next, activeScope);
        return next;
      });
      scheduleAutoBackup();
    } catch (err: any) {
      if (isLikelyNetworkError(err)) {
        saveOfflineStock();
        return;
      }
      throw err;
    }
  };

  const addCategory = async (name: string): Promise<string> => {
    const trimmed = name.trim();
    if (!trimmed) return '';
    const activeScope = getOfflineScope();
    const saveOfflineCat = () => {
      setCategories((prev) => {
        const next = prev.includes(trimmed) ? prev : [...prev, trimmed];
        cacheCategoriesLocally(next, activeScope);
        return next;
      });
      queueOfflineOperation('category_create', { name: trimmed }, activeScope);
      scheduleAutoBackup();
      return trimmed;
    };

    if (isCurrentlyOffline()) {
      return saveOfflineCat();
    }

    try {
      const res = await api.createCategory(trimmed);
      setCategories((prev) => {
        const next = prev.includes(res.category) ? prev : [...prev, res.category];
        cacheCategoriesLocally(next, activeScope);
        return next;
      });
      scheduleAutoBackup();
      return res.category;
    } catch (err: any) {
      if (isLikelyNetworkError(err)) {
        return saveOfflineCat();
      }
      throw err;
    }
  };

  const deleteCategory = async (name: string): Promise<void> => {
    const activeScope = getOfflineScope();
    const saveOfflineCatDelete = () => {
      setCategories((prev) => {
        const next = prev.filter((c) => c !== name);
        cacheCategoriesLocally(next, activeScope);
        return next;
      });
      setProducts((prev) => {
        const next = prev.map((p) =>
          p.category.toLowerCase() === name.toLowerCase() ? { ...p, category: 'Grocery' } : p
        );
        cacheProductsLocally(next, activeScope);
        return next;
      });
      queueOfflineOperation('category_delete', { name }, activeScope);
      scheduleAutoBackup();
    };

    if (isCurrentlyOffline()) {
      saveOfflineCatDelete();
      return;
    }

    try {
      await api.deleteCategory(name);
      setCategories((prev) => {
        const next = prev.filter((c) => c !== name);
        cacheCategoriesLocally(next, activeScope);
        return next;
      });
      setProducts((prev) => {
        const next = prev.map((p) =>
          p.category.toLowerCase() === name.toLowerCase() ? { ...p, category: 'Grocery' } : p
        );
        cacheProductsLocally(next, activeScope);
        return next;
      });
      scheduleAutoBackup();
    } catch (err: any) {
      if (isLikelyNetworkError(err)) {
        saveOfflineCatDelete();
        return;
      }
      console.error('Failed to delete category on server:', err);
      throw new Error(err?.message || 'Failed to delete category from server.');
    }
  };

  const updateStoreInfo = async (updates: Partial<StoreInfo>) => {
    const activeScope = getOfflineScope();
    const saveOfflineStore = () => {
      setStoreInfo((prev) => {
        const next = { ...prev, ...updates };
        cacheStoreInfoLocally(next, activeScope);
        return next;
      });
      queueOfflineOperation('store_update', { updates }, activeScope);
      scheduleAutoBackup();
    };

    if (isCurrentlyOffline()) {
      saveOfflineStore();
      return;
    }

    try {
      const res = await api.updateStore(updates);
      setStoreInfo(res.store);
      cacheStoreInfoLocally(res.store, activeScope);
      refreshSubscription();
      scheduleAutoBackup();
    } catch (err: any) {
      if (isLikelyNetworkError(err)) {
        saveOfflineStore();
        return;
      }
      throw err;
    }
  };

  const refreshStoreInfo = async () => {
    const activeScope = getOfflineScope();
    try {
      const res = await api.getStore();
      if (res && res.store) {
        setStoreInfo(res.store);
        cacheStoreInfoLocally(res.store, activeScope);
        setSubscriptionExpired(res.store.subscription?.status === 'expired');
      }
    } catch (err: any) {
      console.warn('Failed to refresh store info:', err.message);
    }
  };

  const fetchCustomers = useCallback(async () => {
    const activeScope = currentUser?.storeId || storeInfo?.id || getActiveOfflineScope();
    try {
      const res = await api.getCustomers();
      if (res.customers) {
        setCustomers(res.customers);
        cacheCustomersLocally(res.customers, activeScope);
      }
    } catch {
      const cached = getLocallyCachedCustomers(activeScope);
      if (cached) setCustomers(cached);
    }
  }, [currentUser?.storeId, storeInfo?.id]);

  const createCustomer = async (data: { name: string; phone: string; address?: string; initialDue?: number }): Promise<Customer> => {
    const activeScope = getOfflineScope();
    const saveOfflineCustomer = (): Customer => {
      const cleanPhone = data.phone.trim();
      const normPhone = normalizeBdPhoneClient(cleanPhone);
      const cleanName = data.name.trim();
      const dueAmt = Math.max(0, Number(data.initialDue) || 0);
      const now = new Date().toISOString();
      const existing = customers.find(
        (c) => (normPhone && normalizeBdPhoneClient(c.phone) === normPhone) || (cleanPhone && c.phone === cleanPhone)
      );
      const tempId = existing?.id || `cust_off_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      const localCust: Customer = existing
        ? {
            ...existing,
            name: cleanName || existing.name,
            address: data.address !== undefined ? data.address : existing.address,
            totalDue: (existing.totalDue || 0) + dueAmt,
            transactions:
              dueAmt > 0
                ? [
                    {
                      id: `tx_off_${Date.now()}`,
                      customerId: existing.id,
                      type: 'due',
                      amount: dueAmt,
                      balanceAfter: (existing.totalDue || 0) + dueAmt,
                      date: now,
                      note: 'পূর্বের বকেয়া (অফলাইন)',
                    },
                    ...(existing.transactions || []),
                  ]
                : existing.transactions,
          }
        : {
            id: tempId,
            name: cleanName,
            phone: normPhone || cleanPhone,
            address: data.address,
            totalDue: dueAmt,
            totalPaid: 0,
            createdAt: now,
            lastTransactionDate: dueAmt > 0 ? now : undefined,
            transactions:
              dueAmt > 0
                ? [
                    {
                      id: `tx_off_${Date.now()}`,
                      customerId: tempId,
                      type: 'due',
                      amount: dueAmt,
                      balanceAfter: dueAmt,
                      date: now,
                      note: 'প্রারম্ভিক বকেয়া (অফলাইন)',
                    },
                  ]
                : [],
          };

      setCustomers((prev) => {
        const next = existing ? prev.map((c) => (c.id === existing.id ? localCust : c)) : [localCust, ...prev];
        cacheCustomersLocally(next, activeScope);
        return next;
      });

      queueOfflineOperation(
        'customer_create',
        {
          name: cleanName,
          phone: normPhone || cleanPhone,
          address: data.address,
          initialDue: dueAmt,
          tempCustomerId: tempId,
        },
        activeScope
      );

      scheduleAutoBackup();
      return localCust;
    };

    if (isCurrentlyOffline()) {
      return saveOfflineCustomer();
    }

    try {
      const res = await api.createCustomer(data);
      setCustomers((prev) => {
        const next = [res.customer, ...prev.filter((c) => c.id !== res.customer.id)];
        cacheCustomersLocally(next, activeScope);
        return next;
      });
      refreshSubscription();
      scheduleAutoBackup();
      return res.customer;
    } catch (err: any) {
      if (isLikelyNetworkError(err)) {
        return saveOfflineCustomer();
      }
      throw err;
    }
  };

  const collectCustomerPayment = async (
    customerId: string,
    payload: { amount: number; paymentMethod?: string; note?: string }
  ): Promise<{ customer: Customer; transaction: CustomerTransaction }> => {
    const activeScope = getOfflineScope();
    const saveOfflinePayment = () => {
      const amt = Math.max(0, Number(payload.amount) || 0);
      if (amt <= 0) {
        throw new Error('টাকার পরিমাণ শূন্যের চেয়ে বেশি হতে হবে।');
      }
      const target = customers.find((c) => c.id === customerId);
      if (!target) {
        throw new Error('কাস্টমার খুঁজে পাওয়া যায়নি।');
      }
      const currentDue = Number(target.totalDue) || 0;
      if (currentDue <= 0) {
        throw new Error('কাস্টমারের কোনো বকেয়া নেই।');
      }
      if (amt > currentDue + 0.01) {
        throw new Error(`জমার পরিমাণ বকেয়ার (৳ ${currentDue}) চেয়ে বেশি হতে পারবে না।`);
      }

      const now = new Date().toISOString();
      const newDue = Math.max(0, Math.round((currentDue - amt) * 100) / 100);
      const newPaid = Math.round(((target.totalPaid || 0) + amt) * 100) / 100;
      const createdTx: CustomerTransaction = {
        id: `tx_off_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        customerId: target.id,
        type: 'payment',
        amount: amt,
        balanceAfter: newDue,
        date: now,
        paymentMethod: payload.paymentMethod || 'Cash',
        note: payload.note || 'বকেয়া টাকা জমা (অফলাইন)',
      };
      const updatedCust: Customer = {
        ...target,
        totalDue: newDue,
        totalPaid: newPaid,
        lastTransactionDate: now,
        transactions: [createdTx, ...(target.transactions || [])],
      };

      setCustomers((prev) => {
        const next = prev.map((c) => (c.id === customerId ? updatedCust : c));
        cacheCustomersLocally(next, activeScope);
        return next;
      });
      queueOfflineOperation(
        'customer_payment',
        {
          customerId,
          customerPhone: target.phone,
          customerName: target.name,
          amount: amt,
          paymentMethod: payload.paymentMethod || 'Cash',
          note: payload.note || 'বকেয়া টাকা জমা (অফলাইন)',
          receivedBy: currentUser?.name || 'Staff',
        },
        activeScope
      );
      playBeep('success');
      scheduleAutoBackup();
      return { customer: updatedCust, transaction: createdTx };
    };

    if (isCurrentlyOffline()) {
      return saveOfflinePayment();
    }

    try {
      const res = await api.collectCustomerPayment(customerId, payload);
      setCustomers((prev) => {
        const next = prev.map((c) => (c.id === customerId ? res.customer : c));
        cacheCustomersLocally(next, activeScope);
        return next;
      });
      playBeep('success');
      scheduleAutoBackup();
      return res;
    } catch (err: any) {
      if (isLikelyNetworkError(err)) {
        return saveOfflinePayment();
      }
      throw err;
    }
  };

  const addCustomerDue = async (customerId: string, payload: { amount: number; note?: string }): Promise<Customer> => {
    const activeScope = getOfflineScope();
    const saveOfflineDue = (): Customer => {
      const amt = Math.max(0, Number(payload.amount) || 0);
      if (amt <= 0) {
        throw new Error('বকেয়ার পরিমাণ শূন্যের চেয়ে বেশি হতে হবে।');
      }
      const target = customers.find((c) => c.id === customerId);
      if (!target) {
        throw new Error('কাস্টমার খুঁজে পাওয়া যায়নি।');
      }
      const now = new Date().toISOString();
      const newDue = Math.round(((target.totalDue || 0) + amt) * 100) / 100;
      const tx: CustomerTransaction = {
        id: `tx_off_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        customerId: target.id,
        type: 'due',
        amount: amt,
        balanceAfter: newDue,
        date: now,
        note: payload.note || 'ম্যানুয়াল বকেয়া যোগ (অফলাইন)',
      };
      const updatedCust: Customer = {
        ...target,
        totalDue: newDue,
        lastTransactionDate: now,
        transactions: [tx, ...(target.transactions || [])],
      };

      setCustomers((prev) => {
        const next = prev.map((c) => (c.id === customerId ? updatedCust : c));
        cacheCustomersLocally(next, activeScope);
        return next;
      });
      queueOfflineOperation(
        'customer_due',
        {
          customerId,
          customerPhone: target.phone,
          customerName: target.name,
          amount: amt,
          note: payload.note || 'ম্যানুয়াল বকেয়া যোগ (অফলাইন)',
        },
        activeScope
      );
      scheduleAutoBackup();
      return updatedCust;
    };

    if (isCurrentlyOffline()) {
      return saveOfflineDue();
    }

    try {
      const res = await api.addCustomerDue(customerId, payload);
      setCustomers((prev) => {
        const next = prev.map((c) => (c.id === customerId ? res.customer : c));
        cacheCustomersLocally(next, activeScope);
        return next;
      });
      scheduleAutoBackup();
      return res.customer;
    } catch (err: any) {
      if (isLikelyNetworkError(err)) {
        return saveOfflineDue();
      }
      throw err;
    }
  };

  const deleteCustomer = async (customerId: string): Promise<void> => {
    const activeScope = getOfflineScope();
    const saveOfflineCustomerDelete = () => {
      const target = customers.find((c) => c.id === customerId);
      if (target && (target.totalDue || 0) > 0) {
        throw new Error(`কাস্টমারের বকেয়া (৳ ${target.totalDue}) পরিশোধ না করা পর্যন্ত ডিলিট করা যাবে না।`);
      }
      setCustomers((prev) => {
        const next = prev.filter((c) => c.id !== customerId);
        cacheCustomersLocally(next, activeScope);
        return next;
      });
      queueOfflineOperation(
        'customer_delete',
        { customerId, customerPhone: target?.phone },
        activeScope
      );
      scheduleAutoBackup();
    };

    if (isCurrentlyOffline()) {
      saveOfflineCustomerDelete();
      return;
    }

    try {
      await api.deleteCustomer(customerId);
      setCustomers((prev) => {
        const next = prev.filter((c) => c.id !== customerId);
        cacheCustomersLocally(next, activeScope);
        return next;
      });
      refreshSubscription();
      scheduleAutoBackup();
    } catch (err: any) {
      if (isLikelyNetworkError(err)) {
        saveOfflineCustomerDelete();
        return;
      }
      throw err;
    }
  };

  const isPageEnabled = useCallback(
    (page: ScreenType): boolean => {
      if (page === 'pricing') return true;
      if (!storeInfo?.features) return true;
      const key = `page_${page}`;
      if (typeof storeInfo.features[key] === 'boolean') {
        return storeInfo.features[key];
      }
      return true;
    },
    [storeInfo?.features]
  );

  const isFeatureEnabled = useCallback(
    (featureKey: string, defaultValue = true): boolean => {
      if (!storeInfo?.features) return defaultValue;
      if (typeof storeInfo.features[featureKey] === 'boolean') {
        return storeInfo.features[featureKey];
      }
      return defaultValue;
    },
    [storeInfo?.features]
  );

  const canUseFeature = useCallback(
    (featureKey: PlanFeatureKey): boolean => {
      if (subscriptionSnapshot?.features && typeof subscriptionSnapshot.features[featureKey] === 'boolean') {
        return subscriptionSnapshot.features[featureKey];
      }
      const planRaw = (storeInfo?.subscription?.plan || 'Free').toLowerCase();
      const isStandard = planRaw === 'standard' || storeInfo?.subscription?.planId === 'plan_standard';
      if (featureKey === 'pos_register' || featureKey === 'receipt_printing' || featureKey === 'long_term_summary') {
        return true;
      }
      return isStandard;
    },
    [subscriptionSnapshot, storeInfo?.subscription]
  );

  const switchStorePreset = (storeKey: 'grocery' | 'fashion' | 'electronics') => {
    const preset = STORE_PRESETS[storeKey];
    if (preset) {
      const updated = { ...storeInfo, ...preset };
      setStoreInfo(updated);
      api.updateStore(updated).catch(() => {});
    }
  };

  const fetchStaffUsers = async () => {
    const activeScope = getOfflineScope();
    try {
      const res = await api.getUsers();
      if (res.users) {
        const list: StaffUser[] = res.users.map((u) => ({
          id: u._id,
          storeId: u.storeId,
          name: u.name,
          email: u.email,
          role: u.role,
          avatarInitials: u.name.charAt(0).toUpperCase(),
          pin: u.pin,
          permissions: u.permissions,
          status: u.status,
          phone: u.phone,
          lastLogin: u.lastLogin,
        }));
        setStaffUsers(list);
        cacheStaffUsersLocally(list, activeScope);
      }
    } catch (err) {
      console.warn('Could not fetch staff users, loading from cache:', err);
      const cached = getLocallyCachedStaffUsers(activeScope);
      if (cached) setStaffUsers(cached);
    }
  };

  const createStaffUser = async (payload: any) => {
    const res = await api.createUser(payload);
    const newStaff: StaffUser = {
      id: res.user._id,
      storeId: res.user.storeId,
      name: res.user.name,
      email: res.user.email,
      role: res.user.role,
      avatarInitials: res.user.name.charAt(0).toUpperCase(),
      pin: res.user.pin,
      permissions: res.user.permissions,
      status: res.user.status,
      phone: res.user.phone,
    };
    setStaffUsers((prev) => [...prev, newStaff]);
  };

  const updateStaffUser = async (id: string, updates: any) => {
    const res = await api.updateUser(id, updates);
    setStaffUsers((prev) =>
      prev.map((u) =>
        u.id === id
          ? {
              ...u,
              name: res.user.name,
              role: res.user.role,
              permissions: res.user.permissions,
              status: res.user.status,
              pin: res.user.pin,
              phone: res.user.phone,
            }
          : u
      )
    );
  };

  const deleteStaffUser = async (id: string) => {
    await api.deleteUser(id);
    setStaffUsers((prev) => prev.filter((u) => u.id !== id));
  };

  const switchStaffUser = (user: StaffUser) => {
    setCurrentUser(user);
    try {
      localStorage.setItem('shoppos_current_user', JSON.stringify(user));
    } catch {}
  };

  const loginUser = (user: StaffUser) => {
    setActiveOfflineScope(user.storeId || user.id);
    currentUserRef.current = user;
    setCurrentUser(user);
    try {
      localStorage.setItem('shoppos_current_user', JSON.stringify(user));
    } catch {}
  };

  const loginWithCredentials = async (creds: {
    number?: string;
    phone?: string;
    identifier?: string;
    password?: string;
    pin?: string;
  }): Promise<boolean> => {
    setSuspendedAlertMessage(null);
    setSessionNoticeMessage(null);

    const attemptOfflineLogin = async (): Promise<boolean> => {
      const inputPhone = (creds.number || creds.phone || creds.identifier || '').trim();
      const secret = creds.password || creds.pin || '';
      const verified = await verifyOfflineAuthCredentials(inputPhone, secret);
      if (verified?.user) {
        const scope = verified.user.storeId || verified.user.id;
        if (verified.token) {
          setStoredToken(verified.token);
        }
        try {
          localStorage.setItem('shoppos_current_user', JSON.stringify(verified.user));
        } catch {}
        setActiveOfflineScope(scope);
        setCurrentUser(verified.user);

        // Immediately hydrate state from store-scoped local caches
        const cachedProds = getLocallyCachedProducts(scope);
        if (cachedProds) setProducts(cachedProds);
        const cachedCusts = getLocallyCachedCustomers(scope);
        if (cachedCusts) setCustomers(cachedCusts);
        const cachedStore = getLocallyCachedStoreInfo(scope);
        if (cachedStore) {
          setStoreInfo(cachedStore);
          setSubscriptionExpired(cachedStore.subscription?.status === 'expired');
        }
        const cachedCats = getLocallyCachedCategories(scope);
        if (cachedCats) setCategories(cachedCats);
        const cachedSales = getLocallyCachedSales(scope) || [];
        setSales(mergeQueuedSalesWithList(cachedSales, scope));
        const cachedSub = getLocallyCachedSubscription(scope);
        if (cachedSub) setSubscriptionSnapshot(cachedSub);
        const cachedSum = getLocallyCachedAnalyticsSummary(scope);
        if (cachedSum) setAnalyticsSummary(cachedSum);
        const cachedStaff = getLocallyCachedStaffUsers(scope);
        if (cachedStaff) setStaffUsers(cachedStaff);
        setIsLoading(false);
        setIsInitialLoading(false);
        return true;
      }

      if (!hasOfflineAuthProfiles()) {
        throw new Error('এই ডিভাইসে এখনো কোনো অ্যাকাউন্ট অফলাইনের জন্য সংরক্ষিত নেই। প্রথমবার লগইন করতে ইন্টারনেট সংযোগ প্রয়োজন।');
      }
      throw new Error('অফলাইনে ভুল মোবাইল নম্বর বা পাসওয়ার্ড দেওয়া হয়েছে, অথবা এই অ্যাকাউন্টে পূর্বে এই ডিভাইসে লগইন করা হয়নি।');
    };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return await attemptOfflineLogin();
    }

    try {
      const data = await api.login(
        creds,
        !syncState.isOnline ? { timeoutMs: 5000 } : undefined
      );
      const loggedUser: StaffUser = {
        id: data.user._id,
        storeId: data.user.storeId,
        name: data.user.name,
        email: data.user.email,
        role: data.user.role,
        avatarInitials: data.user.name.charAt(0).toUpperCase(),
        pin: data.user.pin,
        permissions: data.user.permissions,
        status: data.user.status,
        phone: data.user.phone,
        altPhone: data.user.altPhone,
        nid: data.user.nid,
        address: data.user.address,
        extraInfo: data.user.extraInfo,
        lastLogin: data.user.lastLogin,
      };
      await saveOfflineAuthProfile({
        user: loggedUser,
        token: data.token,
        password: creds.password || creds.pin,
      });
      invalidateClientCache();
      loginUser(loggedUser);
      try {
        window.dispatchEvent(new CustomEvent('shoppos:network_online'));
      } catch {}
      if (data.token) {
        connectSocket(data.token);
      }
      fetchAllData();
      return true;
    } catch (err: any) {
      if (isLikelyNetworkError(err)) {
        return await attemptOfflineLogin();
      }
      throw err;
    }
  };

  const impersonateStore = async (storeId: string): Promise<boolean> => {
    const data = await api.adminImpersonateStore(storeId);
    if (!data?.token || !data?.user) {
      throw new Error('Unable to open store POS.');
    }

    const resolvedUserId = String(data.user._id || data.user.id || '');
    const resolvedName = String(data.user.name || 'Admin');
    const targetStoreId = String(
      data.impersonation?.storeId || data.store?.id || data.store?._id || storeId
    );
    const targetStoreName = String(
      data.impersonation?.storeName || data.store?.name || 'Store'
    );
    const targetStoreStatus = String(
      data.impersonation?.storeStatus || data.store?.status || 'active'
    );

    const impMeta = {
      storeId: targetStoreId,
      storeName: targetStoreName,
      storeStatus: targetStoreStatus,
    };

    invalidateClientCache();
    setStoredToken(data.token);
    setCart([]);
    setProducts([]);
    setSales([]);
    setCustomers([]);
    setStaffUsers([]);
    setCategories([]);
    setSubscriptionSnapshot(null);
    setAnalyticsSummary(null);

    const adminUser: StaffUser = {
      id: resolvedUserId,
      storeId: data.user.storeId || '',
      name: resolvedName,
      email: data.user.email || '',
      role: data.user.role || currentUserRef.current?.role || 'SuperAdmin',
      avatarInitials: resolvedName.charAt(0).toUpperCase(),
      pin: data.user.pin,
      permissions: data.user.permissions,
      status: data.user.status || 'active',
      phone: data.user.phone,
      lastLogin: data.user.lastLogin,
    };

    impersonatedStoreRef.current = impMeta;
    setImpersonatedStore(impMeta);
    loginUser(adminUser);
    setActiveOfflineScope(targetStoreId);
    connectSocket(data.token);
    if (data.store) {
      const normalizedStore: StoreInfo = {
        ...data.store,
        id: data.store.id || data.store._id,
      };
      setStoreInfo(normalizedStore);
      setSubscriptionExpired(normalizedStore.subscription?.status === 'expired');
    }
    await fetchAllData();
    return true;
  };

  const exitImpersonation = async (): Promise<boolean> => {
    try {
      const data = await api.adminExitImpersonation();
      invalidateClientCache();
      impersonatedStoreRef.current = null;
      setImpersonatedStore(null);
      if (data?.token) {
        setStoredToken(data.token);
        connectSocket(data.token);
      }
      if (data?.user) {
        const resolvedUserId = String(data.user._id || data.user.id || '');
        const resolvedName = String(data.user.name || 'Admin');
        const adminUser: StaffUser = {
          id: resolvedUserId,
          storeId: data.user.storeId || '',
          name: resolvedName,
          email: data.user.email || '',
          role: data.user.role || currentUserRef.current?.role || 'SuperAdmin',
          avatarInitials: resolvedName.charAt(0).toUpperCase(),
          pin: data.user.pin,
          permissions: data.user.permissions,
          status: data.user.status || 'active',
          phone: data.user.phone,
          lastLogin: data.user.lastLogin,
        };
        loginUser(adminUser);
        setActiveOfflineScope(adminUser.storeId || adminUser.id);
      }
      setCart([]);
      setProducts([]);
      setSales([]);
      setCustomers([]);
      setStaffUsers([]);
      setCategories([]);
      setSubscriptionSnapshot(null);
      setAnalyticsSummary(null);
      setStoreInfo(INITIAL_STORE_INFO);
      setSubscriptionExpired(false);
      return true;
    } catch (err) {
      console.error('Failed to exit impersonation cleanly:', err);
      return false;
    }
  };

  const updateProfile = async (payload: {
    name?: string;
    email?: string;
    altPhone?: string;
    nid?: string;
    address?: string;
    extraInfo?: string;
    currentPassword?: string;
    password?: string;
  }) => {
    const activeScope = getOfflineScope();
    const saveOfflineProfile = () => {
      if (payload.password || payload.currentPassword) {
        throw new Error('অফলাইনে পাসওয়ার্ড পরিবর্তন করা যাবে না। পাসওয়ার্ড পরিবর্তনের জন্য ইন্টারনেটে যুক্ত হোন।');
      }
      if (!currentUser) return;
      const cleanName = payload.name !== undefined ? String(payload.name).trim() : currentUser.name;
      if (!cleanName) {
        throw new Error('নাম খালি রাখা যাবে না।');
      }
      const { currentPassword: _cp, password: _p, ...safeUpdates } = payload;
      const updatedUser: StaffUser = {
        ...currentUser,
        ...safeUpdates,
        name: cleanName,
        avatarInitials: cleanName.charAt(0).toUpperCase(),
      };
      setCurrentUser(updatedUser);
      updateOfflineAuthProfileUser(updatedUser);
      try {
        localStorage.setItem('shoppos_current_user', JSON.stringify(updatedUser));
      } catch {}
      queueOfflineOperation('profile_update', { updates: safeUpdates }, activeScope);
    };

    if (isCurrentlyOffline()) {
      saveOfflineProfile();
      return;
    }

    try {
      const res = await api.updateProfile(payload);
      if (res?.user) {
        const updatedUser: StaffUser = {
          id: res.user._id,
          storeId: res.user.storeId,
          name: res.user.name,
          email: res.user.email,
          role: res.user.role,
          avatarInitials: (res.user.name || 'A').charAt(0).toUpperCase(),
          pin: res.user.pin,
          permissions: res.user.permissions,
          status: res.user.status,
          phone: res.user.phone,
          altPhone: res.user.altPhone,
          nid: res.user.nid,
          address: res.user.address,
          extraInfo: res.user.extraInfo,
          lastLogin: res.user.lastLogin,
        };
        setCurrentUser(updatedUser);
        if (payload.password && payload.password.trim()) {
          await updateOfflineAuthProfileCredentials({
            user: updatedUser,
            password: payload.password.trim(),
            token: getStoredToken(),
          });
        } else {
          updateOfflineAuthProfileUser(updatedUser);
        }
        try {
          localStorage.setItem('shoppos_current_user', JSON.stringify(updatedUser));
        } catch {}
      }
    } catch (err: any) {
      if (isLikelyNetworkError(err)) {
        saveOfflineProfile();
        return;
      }
      throw err;
    }
  };

  const logoutUser = (options?: { skipNavigate?: boolean } | any) => {
    const skipNavigate =
      options && typeof options === 'object' && 'skipNavigate' in options
        ? Boolean(options.skipNavigate)
        : false;
    if (autoBackupTimerRef.current) {
      clearTimeout(autoBackupTimerRef.current);
      autoBackupTimerRef.current = null;
    }
    disconnectSocket();
    setSocketConnected(false);
    impersonatedStoreRef.current = null;
    setImpersonatedStore(null);
    currentUserRef.current = null;
    setCurrentUser(null);
    setStoredToken(null);
    invalidateClientCache();
    setCart([]);
    setProducts([]);
    setSales([]);
    setCustomers([]);
    setCategories([]);
    setSubscriptionSnapshot(null);
    setAnalyticsSummary(null);
    setStoreInfo(INITIAL_STORE_INFO);
    setActiveScreenState('dashboard');
    try {
      localStorage.removeItem('shoppos_current_user');
      localStorage.removeItem('shoppos_jwt_token');
    } catch {}
    if (!skipNavigate) {
      setSessionNoticeMessage(null);
      setSuspendedAlertMessage(null);
      navigateToUrl('/');
    }
  };

  function handleAccountSuspended(params: {
    message?: string;
    code?: string;
    type?: 'store' | 'user';
    userId?: string;
    storeId?: string;
  }) {
    const activeUser = currentUserRef.current;
    if (!activeUser) return;
    const isPlatformAdmin = activeUser.role === 'SuperAdmin' || activeUser.role === 'Admin';
    if (isPlatformAdmin) return;

    const isUserScope = params.type === 'user' || params.code === 'USER_SUSPENDED';
    const msg =
      params.message ||
      (isUserScope
        ? 'আপনার ইউজার অ্যাকাউন্টটি স্থগিত করা হয়েছে। অ্যাডমিনের সাথে যোগাযোগ করুন।'
        : 'আপনার দোকানের অ্যাকাউন্টটি স্থগিত করা হয়েছে। সাপোর্টে যোগাযোগ করুন।');

    if (isUserScope) {
      markOfflineAuthSuspended({
        userId: params.userId || activeUser.id,
        suspended: true,
        suspendReason: msg,
      });
    } else {
      markOfflineAuthSuspended({
        userId: activeUser.id,
        storeId: params.storeId || activeUser.storeId,
        suspended: true,
        suspendReason: msg,
      });
    }

    setSessionNoticeMessage(null);
    setSuspendedAlertMessage(msg);
    logoutUser({ skipNavigate: true });
  }

  const refreshAfterSaleAdjustment = async () => {
    invalidateClientCache(['/api/sales', '/api/products', '/api/customers', '/api/analytics']);
    const [prodRes, summaryRes] = await Promise.all([
      api.getProducts().catch(() => null),
      api.getAnalyticsSummary().catch(() => null),
    ]);
    if (prodRes?.products) {
      setProducts(prodRes.products);
      cacheProductsLocally(prodRes.products);
    }
    if (summaryRes && summaryRes.today) {
      setAnalyticsSummary(summaryRes);
      cacheAnalyticsSummaryLocally(summaryRes);
    }
    await fetchCustomers();
    refreshSubscription();
  };

  const refundSale = async (saleId: string, note?: string): Promise<Sale> => {
    try {
      const res = await api.refundSale(saleId, note);
      setSales((prev) => {
        const next = prev.map((s) => (s.id === saleId ? res.sale : s));
        cacheSalesLocally(next);
        return next;
      });
      await refreshAfterSaleAdjustment();
      scheduleAutoBackup();
      return res.sale;
    } catch (err: any) {
      console.error('Failed to refund sale on server:', err);
      throw new Error(err?.message || 'Failed to refund sale. Permission denied or sale already refunded.');
    }
  };

  const partialRefundSale = async (
    saleId: string,
    payload: { returnedItems: Array<{ productId: string; quantity: number }>; note?: string }
  ): Promise<{ sale: Sale; record: any }> => {
    try {
      const res = await api.partialRefundSale(saleId, payload);
      setSales((prev) => {
        const next = prev.map((s) => (s.id === saleId ? res.sale : s));
        cacheSalesLocally(next);
        return next;
      });
      await refreshAfterSaleAdjustment();
      scheduleAutoBackup();
      return res;
    } catch (err: any) {
      console.error('Failed to process partial refund on server:', err);
      throw new Error(err?.message || 'আংশিক রিফান্ড সম্পন্ন করা সম্ভব হয়নি।');
    }
  };

  const exchangeSale = async (
    saleId: string,
    payload: {
      returnedItems: Array<{ productId: string; quantity: number }>;
      exchangeItems: Array<{ productId: string; quantity: number }>;
      settlementMethod?: PaymentMethod;
      note?: string;
    }
  ): Promise<{ originalSale: Sale; exchangeSale: Sale; record: any }> => {
    try {
      const res = await api.exchangeSale(saleId, payload);
      setSales((prev) => {
        const updated = prev.map((s) => (s.id === saleId ? res.originalSale : s));
        const existsExchange = updated.some((s) => s.id === res.exchangeSale.id);
        const next = existsExchange ? updated : [res.exchangeSale, ...updated];
        cacheSalesLocally(next);
        return next;
      });
      await refreshAfterSaleAdjustment();
      scheduleAutoBackup();
      return res;
    } catch (err: any) {
      console.error('Failed to process product exchange on server:', err);
      throw new Error(err?.message || 'পণ্য পরিবর্তন সম্পন্ন করা সম্ভব হয়নি।');
    }
  };

  const resetToDemoData = () => {
    fetchAllData();
    clearCart();
  };

  return (
    <PosContext.Provider
      value={{
        isOnline: syncState.isOnline,
        pendingOfflineCount: syncState.pendingCount,
        isSyncing: syncState.isSyncing,
        blockedSyncItems: syncState.blockedItems,
        syncLastError: syncState.lastError,
        storageFullError: syncState.storageFullError,
        clearSyncBlockedNotice,
        clearStorageFullError,
        discardBlockedSyncItem,
        discardAllBlockedSyncItems,
        syncOfflineNow,
        products,
        cart,
        sales,
        customers,
        fetchCustomers,
        createCustomer,
        collectCustomerPayment,
        addCustomerDue,
        deleteCustomer,
        storeInfo,
        subscriptionSnapshot,
        analyticsSummary,
        gatewayCapabilities,
        refreshSubscription,
        canUseFeature,
        currentUser,
        staffUsers,
        activeScreen,
        setActiveScreen,
        isMobileCartOpen,
        setIsMobileCartOpen,
        selectedSaleForReceipt,
        setSelectedSaleForReceipt,
        dbStatus,
        isLoading,
        isInitialLoading,
        socketConnected,
        suspendedAlertMessage,
        setSuspendedAlertMessage,
        sessionNoticeMessage,
        setSessionNoticeMessage,
        subscriptionExpired,
        addToCart,
        removeFromCart,
        updateCartQuantity,
        setCartQuantity,
        updateCartItemPrice,
        clearCart,
        discountType,
        discountValue,
        setDiscount,
        paymentMethod,
        setPaymentMethod,
        cashReceived,
        setCashReceived,
        cartSubtotal,
        discountAmount,
        cartTaxAmount,
        cartTotal,
        cartItemCount,
        completeSale,
        categories,
        addCategory,
        deleteCategory,
        addProduct,
        updateProduct,
        deleteProduct,
        adjustStock,
        updateStoreInfo,
        refreshStoreInfo,
        isPageEnabled,
        isFeatureEnabled,
        switchStorePreset,
        switchStaffUser,
        logoutUser,
        loginUser,
        updateProfile,
        loginWithCredentials,
        impersonatedStore,
        impersonateStore,
        exitImpersonation,
        refundSale,
        partialRefundSale,
        exchangeSale,
        resetToDemoData,
        fetchStaffUsers,
        createStaffUser,
        updateStaffUser,
        deleteStaffUser,
        hasPermission,
        soundEnabled,
        setSoundEnabled,
        playBeep,
        refreshAllData,
        isSidebarCollapsed,
        setIsSidebarCollapsed,
        toggleSidebar,
        getBackupSnapshot,
      }}
    >
      {children}
    </PosContext.Provider>
  );
};

export const usePos = () => {
  const context = useContext(PosContext);
  if (!context) {
    throw new Error('usePos must be used within a PosProvider');
  }
  return context;
};
