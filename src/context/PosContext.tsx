import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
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
import { api, DbStatusResponse, setStoredToken, getStoredToken, invalidateClientCache } from '../services/api';
import { playSound } from '../utils/sound';
import {
  connectSocket,
  disconnectSocket,
  subscribeToRealtimeEvent,
  isSocketConnected,
} from '../services/socket';
import {
  queueOfflineSale,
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
  getOfflineSalesQueue,
} from '../services/offlineQueue';
import { syncEngine, SyncState } from '../services/syncEngine';
import { parseRoute, getStorePath, navigateToUrl } from '../utils/router';

export type ScreenType = 'dashboard' | 'pos' | 'products' | 'sales' | 'due' | 'profit' | 'pricing' | 'settings';

interface PosContextType {
  isOnline: boolean;
  pendingOfflineCount: number;
  isSyncing: boolean;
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
  logoutUser: () => void;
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
  impersonateStore: (storeId: string) => Promise<boolean>;
  refundSale: (saleId: string) => Promise<void>;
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
}

const PosContext = createContext<PosContextType | undefined>(undefined);

export const PosProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [products, setProducts] = useState<Product[]>(() => getLocallyCachedProducts() || []);
  const [sales, setSales] = useState<Sale[]>([]);
  const [storeInfo, setStoreInfo] = useState<StoreInfo>(INITIAL_STORE_INFO);
  const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);
  const [categories, setCategories] = useState<string[]>([]);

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
      return saved ? JSON.parse(saved) : null;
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

  const [cart, setCart] = useState<CartItem[]>([]);
  const [discountType, setDiscountType] = useState<'percentage' | 'flat'>('flat');
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Cash');
  const [cashReceived, setCashReceived] = useState<string>('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [customers, setCustomers] = useState<Customer[]>(() => getLocallyCachedCustomers() || []);
  const [subscriptionSnapshot, setSubscriptionSnapshot] = useState<SubscriptionSnapshot | null>(null);
  const [analyticsSummary, setAnalyticsSummary] = useState<DashboardAnalyticsSummary | null>(null);
  const [gatewayCapabilities, setGatewayCapabilities] = useState<{
    sslcommerzEnabled: boolean;
    manualPendingEnabled: boolean;
    webhookConfigured: boolean;
  } | null>(null);

  const refreshSubscription = useCallback(async () => {
    const token = getStoredToken();
    if (!token) return;
    invalidateClientCache('/api/subscription');
    invalidateClientCache('/api/analytics/summary');
    await Promise.allSettled([
      api.getSubscription().then((res) => {
        if (res?.subscription) {
          setSubscriptionSnapshot(res.subscription);
        }
        if (res?.gateway) {
          setGatewayCapabilities(res.gateway);
        }
      }).catch(() => {}),
      api.getAnalyticsSummary().then((res) => {
        if (res && res.today) {
          setAnalyticsSummary(res);
        }
      }).catch(() => {}),
    ]);
  }, []);

  const fetchAllData = useCallback(async () => {
    setIsLoading(true);
    try {
      api.getDbStatus().then(setDbStatus).catch(() => {});
      const token = getStoredToken();
      if (!token) {
        setIsLoading(false);
        setIsInitialLoading(false);
        return;
      }

      await Promise.allSettled([
        api.getStore().then((res) => {
          if (res && res.store) {
            setStoreInfo(res.store);
            cacheStoreInfoLocally(res.store);
            setSubscriptionExpired(res.store.subscription?.status === 'expired');
          }
        }).catch((err) => {
          console.warn('[Offline Fallback] Store fetch notice, loading from cache:', err.message);
          const cached = getLocallyCachedStoreInfo();
          if (cached) setStoreInfo(cached);
        }),

        api.getCategories().then((res) => {
          if (res.categories) {
            setCategories(res.categories);
            cacheCategoriesLocally(res.categories);
          }
        }).catch((err) => {
          console.warn('[Offline Fallback] Categories fetch notice, loading from cache:', err.message);
          const cached = getLocallyCachedCategories();
          if (cached && cached.length > 0) setCategories(cached);
        }),

        api.getProducts().then((res) => {
          if (res.products) {
            setProducts(res.products);
            cacheProductsLocally(res.products);
          }
        }).catch((err) => {
          console.warn('[Offline Fallback] Products fetch notice, loading from local cache:', err.message);
          const cached = getLocallyCachedProducts();
          if (cached && cached.length > 0) {
            setProducts(cached);
          }
        }),

        api.getSales().then((res) => {
          if (res.sales) {
            // Merge queued offline sales that have not yet synced
            const queue = getOfflineSalesQueue();
            const queueSales = queue.map((q) => ({
              id: q.offlineId,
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
            const existingIds = new Set(res.sales.map((s) => s.id || s.invoiceNo));
            const newOffline = queueSales.filter((s) => !existingIds.has(s.id) && !existingIds.has(s.invoiceNo));
            const merged = [...newOffline, ...res.sales];
            setSales(merged);
            cacheSalesLocally(merged);
          }
        }).catch((err) => {
          console.warn('[Offline Fallback] Sales fetch notice, loading from local cache:', err.message);
          const cached = getLocallyCachedSales() || [];
          const queue = getOfflineSalesQueue();
          const queueSales = queue.map((q) => ({
            id: q.offlineId,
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
          const existingIds = new Set(cached.map((s) => s.id || s.invoiceNo));
          const newOffline = queueSales.filter((s) => !existingIds.has(s.id) && !existingIds.has(s.invoiceNo));
          setSales([...newOffline, ...cached]);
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
            setCurrentUser(normalizedUser);
            try {
              localStorage.setItem('shoppos_current_user', JSON.stringify(normalizedUser));
            } catch {}
          }
        }).catch((err) => {
          console.warn('[MongoDB] User profile notice:', err.message);
          if (err.status === 401 || (err.message && err.message.includes('User account no longer exists'))) {
            setSessionNoticeMessage(err.message || 'User account no longer exists. Please sign in again.');
            logoutUser();
          }
        }),

        api.getUsers().then((res) => {
          if (res.users) {
            setStaffUsers(res.users.map((u) => ({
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
            })));
          }
        }).catch((err) => console.warn('[MongoDB] Staff users notice:', err.message)),

        api.getCustomers().then((res) => {
          if (res.customers) {
            setCustomers(res.customers);
            cacheCustomersLocally(res.customers);
          }
        }).catch((err) => {
          console.warn('[Offline Fallback] Customers fetch notice, loading from cache:', err.message);
          const cached = getLocallyCachedCustomers();
          if (cached && cached.length > 0) setCustomers(cached);
        }),

        api.getSubscription().then((res) => {
          if (res?.subscription) {
            setSubscriptionSnapshot(res.subscription);
          }
          if (res?.gateway) {
            setGatewayCapabilities(res.gateway);
          }
        }).catch(() => {}),

        api.getAnalyticsSummary().then((res) => {
          if (res && res.today) {
            setAnalyticsSummary(res);
          }
        }).catch(() => {}),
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
        fetchAllData();
      }
    };
    window.addEventListener('shoppos:offline_sync_completed', handleSyncComplete);
    return () => window.removeEventListener('shoppos:offline_sync_completed', handleSyncComplete);
  }, [fetchAllData]);

  const syncOfflineNow = async () => {
    await syncEngine.syncOfflineSales();
  };

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  useEffect(() => {
    const token = getStoredToken();
    if (token) {
      connectSocket(token);
    }

    const unsubConnect = subscribeToRealtimeEvent('connect', () => setSocketConnected(true));
    const unsubDisconnect = subscribeToRealtimeEvent('disconnect', () => setSocketConnected(false));
    const unsubSuspended = subscribeToRealtimeEvent('ACCOUNT_SUSPENDED', (data: any) => {
      setSuspendedAlertMessage(data?.message || 'Your account has been suspended.');
      disconnectSocket();
      setSocketConnected(false);
      setStoredToken(null);
      setCurrentUser(null);
    });
    const unsubActivated = subscribeToRealtimeEvent('ACCOUNT_ACTIVATED', () => {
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
      const msg = e?.detail?.message || 'User account no longer exists or session expired. Please sign in again.';
      setSessionNoticeMessage(msg);
      logoutUser();
    };
    window.addEventListener('shoppos:auth_unauthorized', handleUnauthorized);

    return () => {
      window.removeEventListener('shoppos:auth_unauthorized', handleUnauthorized);
      unsubConnect();
      unsubDisconnect();
      unsubSuspended();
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

  const completeSale = async (customerInfo?: { name?: string; phone?: string }): Promise<Sale | null> => {
    if (cart.length === 0) return null;
    const isDigital = paymentMethod === 'bKash' || paymentMethod === 'Nagad';
    const isDue = paymentMethod === 'Due';
    const receivedNum = isDigital
      ? cartTotal
      : isDue
      ? 0
      : cashReceived.trim() !== ''
      ? parseFloat(cashReceived)
      : undefined;
    const changeGiven = !isDue && typeof receivedNum === 'number' && receivedNum >= cartTotal ? receivedNum - cartTotal : 0;
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    const nextInvoiceNo = isOffline
      ? `OFF-${Date.now().toString().slice(-6)}${Math.floor(10 + Math.random() * 90)}`
      : (1000 + sales.length + 1).toString();

    const salePayload = {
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
      cashierName: currentUser?.name || 'Cashier',
      customerName: customerInfo?.name,
      customerPhone: customerInfo?.phone,
      status: 'completed' as const,
    };

    // 1. If currently offline, queue immediately and complete checkout locally
    if (isOffline) {
      const offlineSale = queueOfflineSale(salePayload);
      setSales((prev) => [offlineSale, ...prev]);
      setProducts((prev) =>
        prev.map((p) => {
          const cartItem = cart.find((item) => item.product.id === p.id);
          if (cartItem) {
            return { ...p, stock: Math.max(0, p.stock - cartItem.quantity) };
          }
          return p;
        })
      );
      clearCart();
      setIsMobileCartOpen(false);
      setSelectedSaleForReceipt(offlineSale);
      playBeep('success');

      if (!isDigital && (salePayload.paymentMethod === 'Due' || (typeof salePayload.amountReceived === 'number' && salePayload.amountReceived < salePayload.total))) {
        const dueAmt = salePayload.paymentMethod === 'Due' ? salePayload.total : (salePayload.total - (salePayload.amountReceived || 0));
        if (dueAmt > 0 && (salePayload.customerPhone || salePayload.customerName)) {
          setCustomers((prev) => {
            const phone = (salePayload.customerPhone || '').trim();
            const existing = prev.find((c) => phone && c.phone === phone);
            const now = new Date().toISOString();
            if (existing) {
              const newDue = (existing.totalDue || 0) + dueAmt;
              const next = prev.map((c) => c.id === existing.id ? {
                ...c,
                totalDue: newDue,
                lastTransactionDate: now,
                transactions: [{
                  id: `tx_off_${Date.now()}`,
                  customerId: c.id,
                  type: 'due' as const,
                  amount: dueAmt,
                  balanceAfter: newDue,
                  date: now,
                  invoiceNo: offlineSale.invoiceNo,
                  note: `বাকি বিক্রয় (অফলাইন - Invoice #${offlineSale.invoiceNo})`,
                }, ...(c.transactions || [])],
              } : c);
              cacheCustomersLocally(next);
              return next;
            } else {
              const newCust: Customer = {
                id: `cust_off_${Date.now()}`,
                name: salePayload.customerName || 'Customer',
                phone: phone || 'N/A',
                totalDue: dueAmt,
                totalPaid: 0,
                createdAt: now,
                lastTransactionDate: now,
                transactions: [{
                  id: `tx_off_${Date.now()}`,
                  customerId: `cust_off_${Date.now()}`,
                  type: 'due' as const,
                  amount: dueAmt,
                  balanceAfter: dueAmt,
                  date: now,
                  invoiceNo: offlineSale.invoiceNo,
                  note: `বাকি বিক্রয় (অফলাইন - Invoice #${offlineSale.invoiceNo})`,
                }],
              };
              const next = [newCust, ...prev];
              cacheCustomersLocally(next);
              return next;
            }
          });
        }
      }

      return offlineSale;
    }

    try {
      const res = await api.createSale(salePayload);
      const created = res.sale;
      setSales((prev) => [created, ...prev]);
      setProducts((prev) =>
        prev.map((p) => {
          const cartItem = cart.find((item) => item.product.id === p.id);
          if (cartItem) {
            return { ...p, stock: Math.max(0, p.stock - cartItem.quantity) };
          }
          return p;
        })
      );
      clearCart();
      setIsMobileCartOpen(false);
      setSelectedSaleForReceipt(created);
      playBeep('success');

      if (salePayload.paymentMethod === 'Due' || (typeof salePayload.amountReceived === 'number' && salePayload.amountReceived < salePayload.total)) {
        api.getCustomers().then((cRes) => {
          if (cRes.customers) {
            setCustomers(cRes.customers);
            cacheCustomersLocally(cRes.customers);
          }
        }).catch(() => {});
      }

      refreshSubscription();
      return created;
    } catch (err: any) {
      const msg = err?.message || '';
      const isNetworkErr =
        msg.toLowerCase().includes('failed to fetch') ||
        msg.toLowerCase().includes('network') ||
        msg.toLowerCase().includes('timeout');

      // 2. If network fails mid-checkout, gracefully save to offline queue so the sale is never lost!
      if (isNetworkErr) {
        console.warn('[POS] Network dropped during checkout, saving to offline queue...');
        const offlineSale = queueOfflineSale(salePayload);
        setSales((prev) => [offlineSale, ...prev]);
        setProducts((prev) =>
          prev.map((p) => {
            const cartItem = cart.find((item) => item.product.id === p.id);
            if (cartItem) {
              return { ...p, stock: Math.max(0, p.stock - cartItem.quantity) };
            }
            return p;
          })
        );
        clearCart();
        setIsMobileCartOpen(false);
        setSelectedSaleForReceipt(offlineSale);
        playBeep('success');

        if (!isDigital && (salePayload.paymentMethod === 'Due' || (typeof salePayload.amountReceived === 'number' && salePayload.amountReceived < salePayload.total))) {
          const dueAmt = salePayload.paymentMethod === 'Due' ? salePayload.total : (salePayload.total - (salePayload.amountReceived || 0));
          if (dueAmt > 0 && (salePayload.customerPhone || salePayload.customerName)) {
            setCustomers((prev) => {
              const phone = (salePayload.customerPhone || '').trim();
              const existing = prev.find((c) => phone && c.phone === phone);
              const now = new Date().toISOString();
              if (existing) {
                const newDue = (existing.totalDue || 0) + dueAmt;
                const next = prev.map((c) => c.id === existing.id ? {
                  ...c,
                  totalDue: newDue,
                  lastTransactionDate: now,
                  transactions: [{
                    id: `tx_off_${Date.now()}`,
                    customerId: c.id,
                    type: 'due' as const,
                    amount: dueAmt,
                    balanceAfter: newDue,
                    date: now,
                    invoiceNo: offlineSale.invoiceNo,
                    note: `বাকি বিক্রয় (অফলাইন - Invoice #${offlineSale.invoiceNo})`,
                  }, ...(c.transactions || [])],
                } : c);
                cacheCustomersLocally(next);
                return next;
              } else {
                const newCust: Customer = {
                  id: `cust_off_${Date.now()}`,
                  name: salePayload.customerName || 'Customer',
                  phone: phone || 'N/A',
                  totalDue: dueAmt,
                  totalPaid: 0,
                  createdAt: now,
                  lastTransactionDate: now,
                  transactions: [{
                    id: `tx_off_${Date.now()}`,
                    customerId: `cust_off_${Date.now()}`,
                    type: 'due' as const,
                    amount: dueAmt,
                    balanceAfter: dueAmt,
                    date: now,
                    invoiceNo: offlineSale.invoiceNo,
                    note: `বাকি বিক্রয় (অফলাইন - Invoice #${offlineSale.invoiceNo})`,
                  }],
                };
                const next = [newCust, ...prev];
                cacheCustomersLocally(next);
                return next;
              }
            });
          }
        }

        return offlineSale;
      }

      console.error('Failed to complete sale on server:', err);
      throw err;
    }
  };

  const addProduct = async (newProdData: Omit<Product, 'id'>) => {
    try {
      const res = await api.createProduct(newProdData);
      setProducts((prev) => [res.product, ...prev]);
      refreshSubscription();
    } catch (err: any) {
      console.error('Failed to create product:', err);
      throw err;
    }
  };

  const updateProduct = async (id: string, updates: Partial<Product>) => {
    try {
      const res = await api.updateProduct(id, updates);
      setProducts((prev) => prev.map((p) => (p.id === id ? res.product : p)));
    } catch (err: any) {
      console.error('Failed to update product:', err);
      throw err;
    }
  };

  const deleteProduct = async (id: string) => {
    try {
      await api.deleteProduct(id);
      setProducts((prev) => prev.filter((p) => p.id !== id));
      removeFromCart(id);
      refreshSubscription();
    } catch (err: any) {
      console.error('Failed to delete product on server:', err);
      throw err;
    }
  };

  const adjustStock = async (id: string, newStock: number) => {
    try {
      const res = await api.adjustStock(id, newStock);
      setProducts((prev) => prev.map((p) => (p.id === id ? res.product : p)));
    } catch {
      setProducts((prev) =>
        prev.map((p) => (p.id === id ? { ...p, stock: Math.max(0, newStock) } : p))
      );
    }
  };

  const addCategory = async (name: string): Promise<string> => {
    const trimmed = name.trim();
    if (!trimmed) return '';
    try {
      const res = await api.createCategory(trimmed);
      setCategories((prev) => (prev.includes(res.category) ? prev : [...prev, res.category]));
      return res.category;
    } catch {
      setCategories((prev) => (prev.includes(trimmed) ? prev : [...prev, trimmed]));
      return trimmed;
    }
  };

  const deleteCategory = async (name: string): Promise<void> => {
    try {
      await api.deleteCategory(name);
      setCategories((prev) => prev.filter((c) => c !== name));
    } catch (err: any) {
      console.error('Failed to delete category on server:', err);
      throw new Error(err?.message || 'Failed to delete category from server.');
    }
  };

  const updateStoreInfo = async (updates: Partial<StoreInfo>) => {
    try {
      const res = await api.updateStore(updates);
      setStoreInfo(res.store);
      refreshSubscription();
    } catch {
      setStoreInfo((prev) => ({ ...prev, ...updates }));
    }
  };

  const refreshStoreInfo = async () => {
    try {
      const res = await api.getStore();
      if (res && res.store) {
        setStoreInfo(res.store);
        setSubscriptionExpired(res.store.subscription?.status === 'expired');
      }
    } catch (err: any) {
      console.warn('Failed to refresh store info:', err.message);
    }
  };

  const fetchCustomers = useCallback(async () => {
    try {
      const res = await api.getCustomers();
      if (res.customers) {
        setCustomers(res.customers);
        cacheCustomersLocally(res.customers);
      }
    } catch {
      const cached = getLocallyCachedCustomers();
      if (cached) setCustomers(cached);
    }
  }, []);

  const createCustomer = async (data: { name: string; phone: string; address?: string; initialDue?: number }): Promise<Customer> => {
    try {
      const res = await api.createCustomer(data);
      setCustomers((prev) => {
        const next = [res.customer, ...prev.filter((c) => c.id !== res.customer.id)];
        cacheCustomersLocally(next);
        return next;
      });
      refreshSubscription();
      return res.customer;
    } catch (err: any) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const localCust: Customer = {
          id: `cust_off_${Date.now()}`,
          name: data.name,
          phone: data.phone,
          address: data.address,
          totalDue: Number(data.initialDue) || 0,
          totalPaid: 0,
          createdAt: new Date().toISOString(),
          transactions: data.initialDue ? [{
            id: `tx_${Date.now()}`,
            customerId: `cust_off_${Date.now()}`,
            type: 'due',
            amount: Number(data.initialDue),
            balanceAfter: Number(data.initialDue),
            date: new Date().toISOString(),
            note: 'প্রারম্ভিক বকেয়া',
          }] : [],
        };
        setCustomers((prev) => {
          const next = [localCust, ...prev];
          cacheCustomersLocally(next);
          return next;
        });
        return localCust;
      }
      throw err;
    }
  };

  const collectCustomerPayment = async (
    customerId: string,
    payload: { amount: number; paymentMethod?: string; note?: string }
  ): Promise<{ customer: Customer; transaction: CustomerTransaction }> => {
    try {
      const res = await api.collectCustomerPayment(customerId, payload);
      setCustomers((prev) => {
        const next = prev.map((c) => (c.id === customerId ? res.customer : c));
        cacheCustomersLocally(next);
        return next;
      });
      playBeep('success');
      return res;
    } catch (err: any) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const amt = Number(payload.amount);
        const now = new Date().toISOString();
        let updatedCust: Customer | null = null;
        let createdTx: CustomerTransaction | null = null;
        setCustomers((prev) => {
          const next = prev.map((c) => {
            if (c.id === customerId) {
              const newDue = Math.max(0, (c.totalDue || 0) - amt);
              const newPaid = (c.totalPaid || 0) + amt;
              createdTx = {
                id: `tx_off_${Date.now()}`,
                customerId: c.id,
                type: 'payment',
                amount: amt,
                balanceAfter: newDue,
                date: now,
                paymentMethod: payload.paymentMethod || 'Cash',
                note: payload.note || 'বকেয়া টাকা জমা (অফলাইন)',
              };
              updatedCust = {
                ...c,
                totalDue: newDue,
                totalPaid: newPaid,
                lastTransactionDate: now,
                transactions: [createdTx, ...(c.transactions || [])],
              };
              return updatedCust;
            }
            return c;
          });
          cacheCustomersLocally(next);
          return next;
        });
        playBeep('success');
        if (updatedCust && createdTx) {
          return { customer: updatedCust, transaction: createdTx };
        }
      }
      throw err;
    }
  };

  const addCustomerDue = async (customerId: string, payload: { amount: number; note?: string }): Promise<Customer> => {
    const res = await api.addCustomerDue(customerId, payload);
    setCustomers((prev) => {
      const next = prev.map((c) => (c.id === customerId ? res.customer : c));
      cacheCustomersLocally(next);
      return next;
    });
    return res.customer;
  };

  const deleteCustomer = async (customerId: string): Promise<void> => {
    await api.deleteCustomer(customerId);
    setCustomers((prev) => {
      const next = prev.filter((c) => c.id !== customerId);
      cacheCustomersLocally(next);
      return next;
    });
    refreshSubscription();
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
    try {
      const res = await api.getUsers();
      if (res.users) {
        setStaffUsers(
          res.users.map((u) => ({
            id: u._id,
            name: u.name,
            email: u.email,
            role: u.role,
            avatarInitials: u.name.charAt(0).toUpperCase(),
            pin: u.pin,
            permissions: u.permissions,
            status: u.status,
            phone: u.phone,
            lastLogin: u.lastLogin,
          }))
        );
      }
    } catch (err) {
      console.warn('Could not fetch staff users', err);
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
    try {
      const data = await api.login(creds);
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
      loginUser(loggedUser);
      if (data.token) {
        connectSocket(data.token);
      }
      fetchAllData();
      return true;
    } catch (err: any) {
      const isNetError =
        (typeof navigator !== 'undefined' && !navigator.onLine) ||
        (err?.message &&
          (err.message.toLowerCase().includes('fetch') ||
            err.message.toLowerCase().includes('network') ||
            err.message.toLowerCase().includes('failed to fetch') ||
            err.message.toLowerCase().includes('timed out') ||
            err.message.toLowerCase().includes('connection')));

      if (isNetError) {
        try {
          const cachedUserRaw = localStorage.getItem('shoppos_current_user');
          if (cachedUserRaw) {
            const cachedUser = JSON.parse(cachedUserRaw) as StaffUser;
            const inputPhone = (creds.number || creds.phone || creds.identifier || '').trim();
            if (
              !inputPhone ||
              cachedUser.phone === inputPhone ||
              cachedUser.email === inputPhone ||
              !cachedUser.phone
            ) {
              console.log('[Offline Login] Logging in with cached offline user profile');
              setCurrentUser(cachedUser);
              fetchAllData();
              return true;
            }
          }
        } catch {}
      }
      throw err;
    }
  };

  const impersonateStore = async (storeId: string): Promise<boolean> => {
    try {
      const data = await api.adminImpersonateStore(storeId);
      if (data.token && data.user) {
        setStoredToken(data.token);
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
          lastLogin: data.user.lastLogin,
        };
        loginUser(loggedUser);
        connectSocket(data.token);
        if (data.store) {
          setStoreInfo(data.store);
          setSubscriptionExpired(data.store.subscription?.status === 'expired');
        }
        await fetchAllData();
        return true;
      }
      return false;
    } catch (err) {
      console.error('Failed to impersonate store:', err);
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
      try {
        localStorage.setItem('shoppos_current_user', JSON.stringify(updatedUser));
      } catch {}
    }
  };

  const logoutUser = () => {
    disconnectSocket();
    setSocketConnected(false);
    setCurrentUser(null);
    setStoredToken(null);
    setCart([]);
    setActiveScreenState('dashboard');
    try {
      localStorage.removeItem('shoppos_current_user');
      localStorage.removeItem('shoppos_jwt_token');
    } catch {}
    navigateToUrl('/');
  };

  const refundSale = async (saleId: string): Promise<void> => {
    try {
      const res = await api.refundSale(saleId);
      setSales((prev) => prev.map((s) => (s.id === saleId ? res.sale : s)));
      const prodRes = await api.getProducts();
      setProducts(prodRes.products);
      await fetchCustomers();
      refreshSubscription();
    } catch (err: any) {
      console.error('Failed to refund sale on server:', err);
      throw new Error(err?.message || 'Failed to refund sale. Permission denied or sale already refunded.');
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
        impersonateStore,
        refundSale,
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
