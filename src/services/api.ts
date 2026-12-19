import {
  Product,
  Sale,
  PaymentMethod,
  StoreInfo,
  Customer,
  CustomerTransaction,
  PricingPlan,
  SubscriptionSnapshot,
  DashboardAnalyticsSummary,
  ProfitAnalyticsReport,
  ProfitRangePreset,
} from '../types';

const TOKEN_KEY = 'shoppos_jwt_token';

function formatBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/$/, '');
  if (!trimmed) return '';
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

function isPlaceholderApiUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes('your-shop-pos-backend') ||
    lower.includes('your-backend') ||
    lower.includes('example.com')
  );
}

export function getApiBaseUrl(): string {
  // 1. Check custom override saved in localStorage
  try {
    if (typeof localStorage !== 'undefined') {
      const custom = localStorage.getItem('shoppos_custom_api_url');
      if (custom && custom.trim() && !isPlaceholderApiUrl(custom)) {
        return formatBaseUrl(custom);
      }
    }
  } catch {}

  // When running on AI Studio (.run.app) or local fullstack server, always use same-origin /api
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host.endsWith('.run.app') || host === 'localhost' || host === '127.0.0.1') {
      return '';
    }
  }

  // 2. Vite environment variable baked during build
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL
      ? String(import.meta.env.VITE_API_URL).trim()
      : '';
  if (envUrl && !isPlaceholderApiUrl(envUrl)) {
    return formatBaseUrl(envUrl);
  }

  // 3. Automatic Render sub-domain matching:
  // If static site is https://<project>-owner.onrender.com
  // try to connect to https://<project>-backend.onrender.com automatically
  if (typeof window !== 'undefined' && window.location.hostname.endsWith('.onrender.com')) {
    const host = window.location.hostname;
    if (host.includes('-owner.')) {
      return `https://${host.replace('-owner.', '-backend.')}`;
    }
    if (host.includes('owner.')) {
      return `https://${host.replace('owner.', 'backend.')}`;
    }
  }

  return '';
}

export function setCustomApiUrl(url: string | null) {
  try {
    if (typeof localStorage !== 'undefined') {
      if (url && url.trim()) {
        localStorage.setItem('shoppos_custom_api_url', url.trim());
      } else {
        localStorage.removeItem('shoppos_custom_api_url');
      }
    }
  } catch {}
}

export function resolveApiUrl(endpoint: string): string {
  if (endpoint.startsWith('http://') || endpoint.startsWith('https://')) {
    return endpoint;
  }
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const baseUrl = getApiBaseUrl();
  return baseUrl ? `${baseUrl}${cleanEndpoint}` : cleanEndpoint;
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch (e) {
    console.warn('Storage error', e);
  }
}

interface ClientCacheEntry<T> {
  data: T;
  expiresAt: number;
}

const clientCache = new Map<string, ClientCacheEntry<any>>();
const inFlightRequests = new Map<string, Promise<any>>();
let clientHits = 0;
let clientMisses = 0;

export function invalidateClientCache(prefix?: string | string[]) {
  if (!prefix) {
    clientCache.clear();
    return;
  }
  const prefixes = Array.isArray(prefix) ? prefix : [prefix];
  for (const key of clientCache.keys()) {
    if (prefixes.some((p) => key.startsWith(p))) {
      clientCache.delete(key);
    }
  }
}

export function getClientCacheStats() {
  return {
    size: clientCache.size,
    hits: clientHits,
    misses: clientMisses,
    inFlightCount: inFlightRequests.size,
  };
}

export function isLikelyNetworkError(err: any): boolean {
  if (!err) return typeof navigator !== 'undefined' && !navigator.onLine;
  if (err.isNetworkError === true) return true;
  if (err.name === 'AbortError') return true;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const status = Number(err.status);
  if (status === 0 || status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 529)) {
    return true;
  }
  if (err instanceof TypeError || err instanceof SyntaxError) return true;
  const msg = String(err.message || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('load failed') ||
    msg.includes('networkerror') ||
    msg.includes('network') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('aborted') ||
    msg.includes('connection') ||
    msg.includes('offline') ||
    msg.includes('unexpected token') ||
    msg.includes('not valid json')
  );
}

function emitNetworkSignal(online: boolean, endpoint: string) {
  if (typeof window === 'undefined' || endpoint === '/api/health') return;
  try {
    window.dispatchEvent(new CustomEvent(online ? 'shoppos:network_online' : 'shoppos:network_offline'));
  } catch {}
}

async function fetchWithTimeout(url: string, options: RequestInit, timeoutMs = 12000): Promise<Response> {
  if (options.signal || typeof AbortController === 'undefined') {
    return fetch(url, options);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

interface RequestBehaviorOptions {
  skipNetworkSignal?: boolean;
  timeoutMs?: number;
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {},
  ttlMs = 0,
  behavior: RequestBehaviorOptions = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();

  if (method === 'GET' && ttlMs > 0) {
    const cached = clientCache.get(endpoint);
    if (cached && Date.now() < cached.expiresAt) {
      clientHits++;
      return cached.data as T;
    }

    const inFlight = inFlightRequests.get(endpoint);
    if (inFlight) {
      return inFlight as Promise<T>;
    }
  }

  if (method !== 'GET') {
    if (endpoint.startsWith('/api/products')) {
      invalidateClientCache('/api/products');
      invalidateClientCache('/api/subscription');
      invalidateClientCache('/api/analytics/profit');
    } else if (endpoint.startsWith('/api/sales')) {
      invalidateClientCache('/api/sales');
      invalidateClientCache('/api/products');
      invalidateClientCache('/api/customers');
      invalidateClientCache('/api/subscription');
      invalidateClientCache('/api/analytics/summary');
      invalidateClientCache('/api/analytics/profit');
      invalidateClientCache('/api/admin/metrics');
    } else if (endpoint.startsWith('/api/customers')) {
      invalidateClientCache('/api/customers');
      invalidateClientCache('/api/subscription');
    } else if (endpoint.startsWith('/api/categories')) {
      invalidateClientCache('/api/categories');
    } else if (endpoint.startsWith('/api/notices')) {
      invalidateClientCache('/api/notices');
      invalidateClientCache('/api/admin/notices');
    } else if (endpoint.startsWith('/api/support')) {
      invalidateClientCache('/api/support');
      invalidateClientCache('/api/admin/support');
      invalidateClientCache('/api/admin/metrics');
    } else if (endpoint.startsWith('/api/store') || endpoint.startsWith('/api/subscription')) {
      invalidateClientCache('/api/store');
      invalidateClientCache('/api/subscription');
      invalidateClientCache('/api/analytics/summary');
      invalidateClientCache('/api/analytics/profit');
      invalidateClientCache('/api/admin');
    } else if (endpoint.startsWith('/api/admin')) {
      invalidateClientCache('/api/admin');
      invalidateClientCache('/api/notices');
      invalidateClientCache('/api/support');
      invalidateClientCache('/api/subscription');
      invalidateClientCache('/api/analytics/profit');
      invalidateClientCache('/api/store');
    } else if (endpoint.startsWith('/api/auth/users')) {
      invalidateClientCache('/api/auth/users');
      invalidateClientCache('/api/store');
      invalidateClientCache('/api/admin');
    } else if (endpoint.startsWith('/api/auth/me')) {
      invalidateClientCache('/api/auth/me');
      invalidateClientCache('/api/auth/users');
    } else if (endpoint.startsWith('/api/offline')) {
      invalidateClientCache('/api/sales');
      invalidateClientCache('/api/products');
      invalidateClientCache('/api/customers');
      invalidateClientCache('/api/store');
      invalidateClientCache('/api/subscription');
      invalidateClientCache('/api/analytics');
    }
  }

  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const fetchPromise = (async () => {
    clientMisses++;
    const targetUrl = resolveApiUrl(endpoint);
    const timeoutMs =
      behavior.timeoutMs ?? (endpoint === '/api/health' ? 5000 : method === 'GET' ? 12000 : 15000);
    let res: Response;
    try {
      res = await fetchWithTimeout(
        targetUrl,
        {
          ...options,
          headers,
        },
        timeoutMs
      );
    } catch (networkErr: any) {
      if (method === 'GET' && endpoint !== '/api/health') {
        await new Promise((r) => setTimeout(r, 250));
        try {
          res = await fetchWithTimeout(
            targetUrl,
            {
              ...options,
              headers,
            },
            timeoutMs
          );
        } catch (retryErr: any) {
          if (retryErr && typeof retryErr === 'object') {
            retryErr.isNetworkError = true;
          }
          emitNetworkSignal(false, endpoint);
          throw retryErr;
        }
      } else {
        if (networkErr && typeof networkErr === 'object') {
          networkErr.isNetworkError = true;
        }
        emitNetworkSignal(false, endpoint);
        throw networkErr;
      }
    }

    if (!res.ok) {
      const errorData = await res.json().catch(() => ({ error: `Request failed with status ${res.status}` }));

      const isLoginOrPublicEndpoint =
        endpoint === '/api/auth/login' || endpoint.startsWith('/api/public/');

      const isSuspendedResponse =
        res.status === 403 &&
        (errorData.code === 'ACCOUNT_SUSPENDED' || errorData.code === 'USER_SUSPENDED');

      const isAuthExpired =
        Boolean(token) &&
        !isLoginOrPublicEndpoint &&
        !isSuspendedResponse &&
        errorData.code !== 'SUBSCRIPTION_EXPIRED' &&
        (res.status === 401 ||
          (res.status === 403 &&
            (errorData.code === 'UNAUTHORIZED' ||
              errorData.code === 'ADMIN_REQUIRED' ||
              errorData.code === 'USER_NOT_FOUND' ||
              errorData.error?.toLowerCase().includes('token') ||
              errorData.error?.toLowerCase().includes('expired') ||
              errorData.error?.toLowerCase().includes('authentication') ||
              errorData.error?.toLowerCase().includes('privileges required'))));

      if (isAuthExpired) {
        setStoredToken(null);
        try {
          localStorage.removeItem(TOKEN_KEY);
          localStorage.removeItem('shoppos_current_user');
        } catch {}
        invalidateClientCache();

        window.dispatchEvent(
          new CustomEvent('shoppos:auth_unauthorized', {
            detail: {
              message: errorData.error || 'User account no longer exists or session expired.',
              code: errorData.code || 'UNAUTHORIZED',
            },
          })
        );
      } else if (
        isSuspendedResponse &&
        !isLoginOrPublicEndpoint &&
        !endpoint.startsWith('/api/admin')
      ) {
        window.dispatchEvent(
          new CustomEvent('shoppos:account_suspended', {
            detail: {
              code: errorData.code,
              message: errorData.error || 'Your account has been suspended. Please contact support.',
            },
          })
        );
      } else if (res.status === 403 && errorData.code === 'SUBSCRIPTION_EXPIRED') {
        window.dispatchEvent(
          new CustomEvent('shoppos:subscription_expired', {
            detail: errorData,
          })
        );
      }

      const err = new Error(errorData.error || `HTTP error ${res.status}`);
      (err as any).code = errorData.code;
      (err as any).status = res.status;
      (err as any).isNetworkError =
        res.status === 502 ||
        res.status === 503 ||
        res.status === 504 ||
        (res.status >= 520 && res.status <= 529);
      (err as any).resource = errorData.resource;
      (err as any).limit = errorData.limit;
      (err as any).current = errorData.current;
      (err as any).upgradeRequired = errorData.upgradeRequired;
      (err as any).feature = errorData.feature;
      (err as any).planRequired = errorData.planRequired;
      if ((err as any).isNetworkError) {
        emitNetworkSignal(false, endpoint);
      }
      throw err;
    }

    let json: T;
    try {
      json = (await res.json()) as T;
    } catch {
      const parseErr = new Error('Server unreachable or returned an invalid response.');
      (parseErr as any).isNetworkError = true;
      emitNetworkSignal(false, endpoint);
      throw parseErr;
    }

    if (!behavior.skipNetworkSignal) {
      emitNetworkSignal(true, endpoint);
    }
    if (method === 'GET' && ttlMs > 0) {
      clientCache.set(endpoint, {
        data: json,
        expiresAt: Date.now() + ttlMs,
      });
    }
    return json;
  })();

  if (method === 'GET' && ttlMs > 0) {
    inFlightRequests.set(endpoint, fetchPromise);
    fetchPromise.finally(() => inFlightRequests.delete(endpoint));
  }

  return fetchPromise;
}

export interface ApiUser {
  _id: string;
  storeId: string;
  name: string;
  email: string;
  role: 'SuperAdmin' | 'Admin' | 'Manager' | 'Cashier';
  permissions: string[];
  pin?: string;
  phone?: string;
  altPhone?: string;
  nid?: string;
  address?: string;
  extraInfo?: string;
  status: 'active' | 'suspended';
  createdAt: string;
  lastLogin?: string;
}

export interface DbStatusResponse {
  mode: 'remote-mongodb' | 'embedded-mongodb';
  connected: boolean;
  database: string;
  storeId?: string;
  collections: {
    stores?: number | string;
    users: number | string;
    products: number | string;
    sales: number | string;
    categories?: number | string;
  };
}

export const api = {
  async login(
    credentials: { number?: string; phone?: string; identifier?: string; email?: string; password?: string; pin?: string },
    options?: { timeoutMs?: number }
  ): Promise<{
    token: string;
    user: ApiUser;
  }> {
    const data = await request<{ token: string; user: ApiUser }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify(credentials),
      },
      0,
      { skipNetworkSignal: true, timeoutMs: options?.timeoutMs }
    );
    setStoredToken(data.token);
    invalidateClientCache();
    return data;
  },

  async getMe(): Promise<{
    user: ApiUser;
    impersonation?: {
      active: boolean;
      storeId: string;
      storeName: string;
      storeStatus?: string;
    } | null;
  }> {
    return request<{
      user: ApiUser;
      impersonation?: {
        active: boolean;
        storeId: string;
        storeName: string;
        storeStatus?: string;
      } | null;
    }>('/api/auth/me', {}, 15000);
  },

  async updateProfile(payload: {
    name?: string;
    email?: string;
    altPhone?: string;
    nid?: string;
    address?: string;
    extraInfo?: string;
    currentPassword?: string;
    password?: string;
  }): Promise<{ success?: boolean; user: ApiUser }> {
    return request<{ success?: boolean; user: ApiUser }>('/api/auth/me', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async getUsers(): Promise<{ users: ApiUser[] }> {
    return request<{ users: ApiUser[] }>('/api/auth/users', {}, 30000);
  },

  async createUser(payload: {
    name: string;
    email?: string;
    password?: string;
    pin?: string;
    role: string;
    permissions?: string[];
    phone?: string;
    number?: string;
  }): Promise<{ user: ApiUser }> {
    return request<{ user: ApiUser }>('/api/auth/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async updateUser(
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
  ): Promise<{ user: ApiUser }> {
    return request<{ user: ApiUser }>(`/api/auth/users/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
  },

  async deleteUser(id: string): Promise<{ success: boolean }> {
    return request<{ success: boolean }>(`/api/auth/users/${id}`, {
      method: 'DELETE',
    });
  },

  async getCategories(): Promise<{ categories: string[] }> {
    return request<{ categories: string[] }>('/api/categories', {}, 60000);
  },

  async createCategory(name: string): Promise<{ category: string }> {
    return request<{ category: string }>('/api/categories', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  },

  async deleteCategory(name: string): Promise<{ success: boolean }> {
    return request<{ success: boolean }>(`/api/categories/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    });
  },

  async getProducts(): Promise<{ products: Product[] }> {
    const data = await request<{ products: any[] }>('/api/products', {}, 30000);
    const normalized: Product[] = data.products.map((p) => ({
      id: p._id || p.id,
      name: p.name,
      sku: p.sku,
      barcode: p.barcode,
      category: p.category,
      storeType: p.storeType || 'grocery',
      costPrice: p.costPrice,
      price: p.price,
      stock: p.stock,
      lowStockThreshold: p.lowStockThreshold || 5,
      unit: p.unit || 'Pcs',
      iconType: p.iconType || 'rice',
      color: p.color || '#3B82F6',
    }));
    return { products: normalized };
  },

  async createProduct(product: Omit<Product, 'id'>): Promise<{ product: Product }> {
    const data = await request<{ product: any }>('/api/products', {
      method: 'POST',
      body: JSON.stringify(product),
    });
    return {
      product: {
        ...data.product,
        id: data.product._id || data.product.id,
      },
    };
  },

  async updateProduct(id: string, updates: Partial<Product>): Promise<{ product: Product }> {
    const data = await request<{ product: any }>(`/api/products/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
    return {
      product: {
        ...data.product,
        id: data.product._id || data.product.id,
      },
    };
  },

  async adjustStock(id: string, stock: number): Promise<{ product: Product }> {
    const data = await request<{ product: any }>(`/api/products/${id}/stock`, {
      method: 'PATCH',
      body: JSON.stringify({ stock }),
    });
    return {
      product: {
        ...data.product,
        id: data.product._id || data.product.id,
      },
    };
  },

  async deleteProduct(id: string): Promise<{ success: boolean }> {
    return request<{ success: boolean }>(`/api/products/${id}`, {
      method: 'DELETE',
    });
  },

  async getSales(): Promise<{ sales: Sale[] }> {
    const data = await request<{ sales: any[] }>('/api/sales', {}, 20000);
    const normalized: Sale[] = data.sales.map((s) => ({
      id: s._id || s.id,
      storeId: s.storeId,
      invoiceNo: s.invoiceNo,
      createdAt: s.createdAt,
      items: s.items,
      subtotal: s.subtotal,
      discountType: s.discountType,
      discountValue: s.discountValue,
      discountAmount: s.discountAmount,
      taxAmount: s.taxAmount,
      total: s.total,
      paymentMethod: s.paymentMethod,
      amountReceived: s.amountReceived,
      changeGiven: s.changeGiven,
      cashierId: s.cashierId,
      cashierName: s.cashierName,
      customerName: s.customerName,
      customerPhone: s.customerPhone,
      status: s.status,
      refundedTotal: s.refundedTotal,
      refundRecords: s.refundRecords,
      exchangeFromInvoiceNo: s.exchangeFromInvoiceNo,
      exchangeCreditAmount: s.exchangeCreditAmount,
    }));
    return { sales: normalized };
  },

  async createSale(sale: Omit<Sale, 'id'>): Promise<{ sale: Sale }> {
    const data = await request<{ sale: any }>('/api/sales', {
      method: 'POST',
      body: JSON.stringify(sale),
    });
    return {
      sale: {
        ...data.sale,
        id: data.sale._id || data.sale.id,
      },
    };
  },

  async syncOfflineSales(sales: any[]): Promise<{
    success: boolean;
    syncedIds: string[];
    count: number;
    blocked?: Array<{ offlineId?: string; invoiceNo?: string; error: string; code?: string }>;
  }> {
    return request('/api/sales/sync-offline', {
      method: 'POST',
      body: JSON.stringify({ sales }),
    });
  },

  async syncOfflineOperations(operations: any[]): Promise<{
    success: boolean;
    syncedIds: string[];
    count: number;
    idMappings?: Record<string, string>;
    blocked?: Array<{ opId?: string; type?: string; error: string; code?: string }>;
  }> {
    return request('/api/offline/sync-operations', {
      method: 'POST',
      body: JSON.stringify({ operations }),
    });
  },

  async refundSale(id: string, note?: string): Promise<{ sale: Sale }> {
    const data = await request<{ sale: any }>(`/api/sales/${id}/refund`, {
      method: 'POST',
      body: JSON.stringify(note ? { note } : {}),
    });
    return {
      sale: {
        ...data.sale,
        id: data.sale._id || data.sale.id,
      },
    };
  },

  async partialRefundSale(
    id: string,
    payload: {
      returnedItems: Array<{ productId: string; quantity: number }>;
      note?: string;
    }
  ): Promise<{ sale: Sale; record: any }> {
    const data = await request<{ sale: any; record: any }>(`/api/sales/${id}/partial-refund`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return {
      sale: {
        ...data.sale,
        id: data.sale._id || data.sale.id,
      },
      record: data.record,
    };
  },

  async exchangeSale(
    id: string,
    payload: {
      returnedItems: Array<{ productId: string; quantity: number }>;
      exchangeItems: Array<{ productId: string; quantity: number }>;
      settlementMethod?: PaymentMethod;
      note?: string;
    }
  ): Promise<{ originalSale: Sale; exchangeSale: Sale; record: any }> {
    const data = await request<{ originalSale: any; exchangeSale: any; record: any }>(`/api/sales/${id}/exchange`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return {
      originalSale: {
        ...data.originalSale,
        id: data.originalSale._id || data.originalSale.id,
      },
      exchangeSale: {
        ...data.exchangeSale,
        id: data.exchangeSale._id || data.exchangeSale.id,
      },
      record: data.record,
    };
  },

  async cancelSale(id: string): Promise<{ sale: Sale }> {
    const data = await request<{ sale: any }>(`/api/sales/${id}/cancel`, {
      method: 'POST',
    });
    return {
      sale: {
        ...data.sale,
        id: data.sale._id || data.sale.id,
      },
    };
  },

  async getCustomers(): Promise<{ customers: Customer[] }> {
    const data = await request<{ customers: any[] }>('/api/customers', {}, 20000);
    return {
      customers: (data.customers || []).map((c) => ({
        ...c,
        id: c._id || c.id,
        totalDue: Number(c.totalDue) || 0,
        totalPaid: Number(c.totalPaid) || 0,
        transactions: (c.transactions || []).map((t: any) => ({
          ...t,
          id: t._id || t.id,
        })),
      })),
    };
  },

  async getCustomer(id: string): Promise<{ customer: Customer }> {
    const data = await request<{ customer: any }>(`/api/customers/${id}`);
    return {
      customer: {
        ...data.customer,
        id: data.customer._id || data.customer.id,
        totalDue: Number(data.customer.totalDue) || 0,
        totalPaid: Number(data.customer.totalPaid) || 0,
        transactions: (data.customer.transactions || []).map((t: any) => ({
          ...t,
          id: t._id || t.id,
        })),
      },
    };
  },

  async createCustomer(payload: {
    name: string;
    phone: string;
    address?: string;
    initialDue?: number;
  }): Promise<{ customer: Customer }> {
    const data = await request<{ customer: any }>('/api/customers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return {
      customer: {
        ...data.customer,
        id: data.customer._id || data.customer.id,
        totalDue: Number(data.customer.totalDue) || 0,
        totalPaid: Number(data.customer.totalPaid) || 0,
        transactions: (data.customer.transactions || []).map((t: any) => ({
          ...t,
          id: t._id || t.id,
        })),
      },
    };
  },

  async collectCustomerPayment(
    customerId: string,
    payload: { amount: number; paymentMethod?: string; note?: string }
  ): Promise<{ success: boolean; customer: Customer; transaction: CustomerTransaction }> {
    const data = await request<{ success: boolean; customer: any; transaction: any }>(
      `/api/customers/${customerId}/payment`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return {
      success: true,
      customer: {
        ...data.customer,
        id: data.customer._id || data.customer.id,
        totalDue: Number(data.customer.totalDue) || 0,
        totalPaid: Number(data.customer.totalPaid) || 0,
        transactions: (data.customer.transactions || []).map((t: any) => ({
          ...t,
          id: t._id || t.id,
        })),
      },
      transaction: {
        ...data.transaction,
        id: data.transaction._id || data.transaction.id,
      },
    };
  },

  async addCustomerDue(
    customerId: string,
    payload: { amount: number; note?: string }
  ): Promise<{ success: boolean; customer: Customer }> {
    const data = await request<{ success: boolean; customer: any }>(
      `/api/customers/${customerId}/due`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return {
      success: true,
      customer: {
        ...data.customer,
        id: data.customer._id || data.customer.id,
        totalDue: Number(data.customer.totalDue) || 0,
        totalPaid: Number(data.customer.totalPaid) || 0,
        transactions: (data.customer.transactions || []).map((t: any) => ({
          ...t,
          id: t._id || t.id,
        })),
      },
    };
  },

  async deleteCustomer(id: string): Promise<{ success: boolean }> {
    return request<{ success: boolean }>(`/api/customers/${id}`, {
      method: 'DELETE',
    });
  },

  async getStore(): Promise<{ store: StoreInfo }> {
    const data = await request<{ store: any }>('/api/store', {}, 45000);
    if (!data || !data.store) {
      return { store: null as any };
    }
    return {
      store: {
        id: data.store._id || data.store.id,
        ownerId: data.store.ownerId,
        name: data.store.name,
        branch: data.store.branch,
        tagline: data.store.tagline,
        phone: data.store.phone,
        address: data.store.address,
        currency: data.store.currency,
        taxRate: data.store.taxRate,
        receiptFooter: data.store.receiptFooter,
        printerSize: data.store.printerSize,
        storeType: data.store.storeType,
        timezone: data.store.timezone || 'Asia/Dhaka',
        status: data.store.status,
        subscription: data.store.subscription,
        features: data.store.features,
      },
    };
  },

  async updateStore(updates: Partial<StoreInfo>): Promise<{ store: StoreInfo }> {
    const data = await request<{ store: any }>('/api/store', {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
    return { store: data.store };
  },

  async getStorePayments(): Promise<{ success: boolean; payments: any[] }> {
    return request<{ success: boolean; payments: any[] }>('/api/store/payments', {}, 15000);
  },

  async getStorePlans(): Promise<{ success: boolean; plans: any[] }> {
    return request<{ success: boolean; plans: any[] }>('/api/plans', {}, 15000);
  },

  async getSubscriptionPlans(): Promise<{
    success: boolean;
    plans: PricingPlan[];
    gateway: { sslcommerzEnabled: boolean; manualPendingEnabled: boolean; webhookConfigured: boolean };
  }> {
    return request('/api/subscription/plans', {}, 120000);
  },

  async getSubscription(): Promise<{
    success: boolean;
    subscription: SubscriptionSnapshot;
    gateway: { sslcommerzEnabled: boolean; manualPendingEnabled: boolean; webhookConfigured: boolean };
  }> {
    return request('/api/subscription', {}, 20000);
  },

  async checkSubscriptionFeature(featureKey: string): Promise<{
    success: boolean;
    allowed: boolean;
    planId: string;
    planName: string;
    message?: string;
  }> {
    return request(`/api/subscription/features/${encodeURIComponent(featureKey)}`);
  },

  async initiateUpgradePayment(payload: {
    method: string;
    transactionId?: string;
    senderPhone?: string;
    durationMonths?: number;
    notes?: string;
  }): Promise<{
    success: boolean;
    mode: 'gateway_redirect' | 'manual_pending';
    payment: any;
    gatewayUrl?: string;
    transactionReference: string;
    message: string;
  }> {
    return request('/api/subscription/payments/initiate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async verifySubscriptionPayment(paymentId: string): Promise<{
    success: boolean;
    status: string;
    activated: boolean;
    payment: any;
    message: string;
  }> {
    return request('/api/subscription/payments/verify', {
      method: 'POST',
      body: JSON.stringify({ paymentId }),
    });
  },

  async getAnalyticsSummary(): Promise<{ success: boolean } & DashboardAnalyticsSummary> {
    return request('/api/analytics/summary', {}, 20000);
  },

  async getProfitAnalytics(params?: {
    preset?: ProfitRangePreset;
    startDate?: string;
    endDate?: string;
  }): Promise<{ success: boolean } & ProfitAnalyticsReport> {
    const query = new URLSearchParams();
    if (params?.preset) query.set('preset', params.preset);
    if (params?.startDate) query.set('startDate', params.startDate);
    if (params?.endDate) query.set('endDate', params.endDate);
    const qs = query.toString();
    return request(`/api/analytics/profit${qs ? `?${qs}` : ''}`, {}, 20000);
  },

  async getRetentionLogs(): Promise<{ success: boolean; logs: any[] }> {
    return request('/api/subscription/retention-logs', {}, 15000);
  },

  async submitStorePayment(payload: {
    method: string;
    transactionId: string;
    amount: number;
    senderPhone?: string;
    durationMonths?: number;
    notes?: string;
    plan?: string;
  }): Promise<{ success: boolean; payment: any }> {
    return request<{ success: boolean; payment: any }>('/api/store/payments', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async getStoreSupportTickets(): Promise<{ success: boolean; tickets: any[] }> {
    return request<{ success: boolean; tickets: any[] }>('/api/support', {}, 10000);
  },

  async createStoreSupportTicket(payload: {
    subject: string;
    message: string;
    category?: string;
    priority?: string;
    phone?: string;
  }): Promise<{ success: boolean; ticket: any }> {
    return request<{ success: boolean; ticket: any }>('/api/support', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async sendStoreSupportReply(ticketId: string, text: string): Promise<{ success: boolean; ticket: any }> {
    return request<{ success: boolean; ticket: any }>(`/api/support/${ticketId}/reply`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  },

  async pingHealth(): Promise<{ status: string }> {
    return request<{ status: string }>('/api/health', {}, 0);
  },

  async getDbStatus(): Promise<DbStatusResponse> {
    return request<DbStatusResponse>('/api/system/status', {}, 10000);
  },

  async clearSystemCache(): Promise<{ success: boolean; message: string; cache: any }> {
    invalidateClientCache();
    return request<{ success: boolean; message: string; cache: any }>('/api/system/cache-clear', {
      method: 'POST',
    });
  },

  async getAuditLogs(): Promise<{ logs: any[] }> {
    return request<{ logs: any[] }>('/api/audit-logs', {}, 15000);
  },

  // Admin APIs
  async getAdminMetrics() {
    return request<any>('/api/admin/metrics', {}, 15000);
  },

  async getAdminAnalytics(params?: { months?: 6 | 12; salesRange?: '30d' | 'month' | 'all'; inactiveDays?: number }) {
    const query = new URLSearchParams();
    if (params?.months) query.set('months', String(params.months));
    if (params?.salesRange) query.set('salesRange', params.salesRange);
    if (params?.inactiveDays) query.set('inactiveDays', String(params.inactiveDays));
    const qs = query.toString();
    return request<any>(`/api/admin/analytics${qs ? `?${qs}` : ''}`, {}, 25000);
  },

  async getAdminStores(params?: { status?: string; type?: string; plan?: string; health?: string; search?: string }) {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.type) query.set('type', params.type);
    if (params?.plan) query.set('plan', params.plan);
    if (params?.health) query.set('health', params.health);
    if (params?.search) query.set('search', params.search);
    const qs = query.toString();
    return request<any>(`/api/admin/stores${qs ? `?${qs}` : ''}`, {}, 20000);
  },

  async adminClearCache(): Promise<{ success: boolean; message: string; cache: any }> {
    invalidateClientCache();
    return request<{ success: boolean; message: string; cache: any }>('/api/admin/system/cache-clear', {
      method: 'POST',
    });
  },

  async adminGetCacheStatus() {
    return request<any>('/api/admin/system/cache-status');
  },

  async getAdminStoreDetails(storeId: string) {
    return request<any>(`/api/admin/stores/${storeId}`);
  },

  async createAdminStore(payload: any) {
    return request<any>('/api/admin/stores', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async adminImpersonateStore(storeId: string) {
    return request<{
      success: boolean;
      token: string;
      user: any;
      store: any;
      impersonation?: {
        active: boolean;
        storeId: string;
        storeName: string;
        storeStatus?: string;
      } | null;
    }>(`/api/admin/stores/${storeId}/impersonate`, { method: 'POST' });
  },

  async adminExitImpersonation() {
    return request<{
      success: boolean;
      token: string;
      user: any;
      impersonation?: null;
    }>('/api/admin/impersonation/exit', { method: 'POST' });
  },

  async adminSuspendStore(storeId: string, reason?: string) {
    return request<{ success: boolean; message: string; store: any }>(
      `/api/admin/stores/${storeId}/suspend`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    );
  },

  async adminActivateStore(storeId: string) {
    return request<{ success: boolean; message: string; store: any }>(
      `/api/admin/stores/${storeId}/activate`,
      {
        method: 'POST',
      }
    );
  },

  async changeStorePlan(
    storeId: string,
    plan: string,
    options?: { planId?: string; durationDays?: number; billingCycle?: 'monthly' | 'yearly' }
  ) {
    return request<any>(`/api/admin/stores/${storeId}/plan`, {
      method: 'POST',
      body: JSON.stringify({ plan, ...options }),
    });
  },

  async adminUpdateSubscriptionControl(
    storeId: string,
    payload: {
      plan?: string;
      subscriptionStatus?: 'active' | 'pending' | 'expired' | 'cancelled';
      billingCycle?: 'monthly' | 'yearly';
      expiryDate?: string;
      amount?: number;
      productLimit?: number;
      customerLimit?: number;
      monthlySalesLimit?: number;
      staffLimit?: number;
      retentionDays?: number;
      resetLimitsToPlan?: boolean;
    }
  ) {
    return request<{ success: boolean; message: string; subscription: any; store: any }>(
      `/api/admin/stores/${storeId}/subscription`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
  },

  async adminExtendSubscription(storeId: string, days = 30) {
    return request<{ success: boolean; message: string; store: any }>(
      `/api/admin/stores/${storeId}/extend-subscription`,
      {
        method: 'POST',
        body: JSON.stringify({ days }),
      }
    );
  },

  async updateAdminStore(
    storeId: string,
    payload: { name?: string; branch?: string; phone?: string; address?: string; storeType?: string }
  ) {
    return request<{ success: boolean; message: string; store: any }>(
      `/api/admin/stores/${storeId}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
  },

  async adminAddStaff(
    storeId: string,
    payload: { name: string; email: string; role: string; password?: string; pin?: string; phone?: string }
  ) {
    return request<{ success: boolean; message: string; user: any }>(
      `/api/admin/stores/${storeId}/staff`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  async deleteAdminStore(storeId: string, adminPassword?: string) {
    return request<{ success: boolean; message: string }>(
      `/api/admin/stores/${storeId}`,
      {
        method: 'DELETE',
        body: adminPassword ? JSON.stringify({ adminPassword }) : undefined,
      }
    );
  },

  async deleteAdminPlan(planId: string) {
    return request<{ success: boolean; message: string }>(
      `/api/admin/plans/${planId}`,
      {
        method: 'DELETE',
      }
    );
  },

  async getAdminPlans() {
    return request<any>('/api/admin/plans');
  },

  async createAdminPlan(payload: any) {
    return request<any>('/api/admin/plans', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async updateAdminPlan(planId: string, payload: any) {
    return request<any>(`/api/admin/plans/${planId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async getAdminPayments(params?: { status?: string; method?: string; search?: string }) {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.method) query.set('method', params.method);
    if (params?.search) query.set('search', params.search);
    const qs = query.toString();
    return request<any>(`/api/admin/payments${qs ? `?${qs}` : ''}`);
  },

  async createAdminPayment(payload: {
    storeId: string;
    amount: number;
    method: string;
    transactionId: string;
    planName?: string;
    status?: 'approved' | 'pending';
    senderPhone?: string;
    notes?: string;
  }) {
    return request<any>('/api/admin/payments', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async approveAdminPayment(paymentId: string) {
    return request<any>(`/api/admin/payments/${paymentId}/approve`, {
      method: 'POST',
    });
  },

  async rejectAdminPayment(paymentId: string, reason?: string) {
    return request<any>(`/api/admin/payments/${paymentId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  async getAdminSupport(params?: { status?: string; priority?: string; search?: string }) {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.priority) query.set('priority', params.priority);
    if (params?.search) query.set('search', params.search);
    const qs = query.toString();
    return request<any>(`/api/admin/support${qs ? `?${qs}` : ''}`);
  },

  async getAdminSupportDetails(ticketId: string) {
    return request<any>(`/api/admin/support/${ticketId}`);
  },

  async sendAdminSupportReply(ticketId: string, text: string) {
    return request<any>(`/api/admin/support/${ticketId}/reply`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  },

  async updateAdminSupportStatus(ticketId: string, status: string) {
    return request<any>(`/api/admin/support/${ticketId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  },

  async createAdminSupportTicket(payload: any) {
    return request<any>('/api/admin/support', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async getAdminSettings() {
    return request<any>('/api/admin/settings');
  },

  async updateAdminProfile(payload: { name?: string; email?: string; password?: string }) {
    return request<any>('/api/admin/settings/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async updateAdminPlatformSettings(payload: any) {
    return request<any>('/api/admin/settings/platform', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async getAdminAuditLogs() {
    return request<any>('/api/admin/audit-logs');
  },

  async adminApprovePayment(storeId: string, paymentId?: string, months?: number) {
    return request<{ success: boolean; message: string; subscription: any; store: any }>(
      `/api/admin/stores/${storeId}/approve-payment`,
      {
        method: 'POST',
        body: JSON.stringify({ paymentId, months }),
      }
    );
  },

  async adminExpireSubscription(storeId: string) {
    return request<{ success: boolean; message: string; subscription: any; store: any }>(
      `/api/admin/stores/${storeId}/expire-subscription`,
      {
        method: 'POST',
      }
    );
  },

  async adminUpdateSubscriptionStatus(storeId: string, status: string) {
    return request<{ success: boolean; message: string; store: any }>(
      `/api/admin/stores/${storeId}/subscription-status`,
      {
        method: 'POST',
        body: JSON.stringify({ status }),
      }
    );
  },

  async adminUpdateStaffStatus(storeId: string, userId: string, status: string) {
    return request<{ success: boolean; message: string; user: any }>(
      `/api/admin/stores/${storeId}/staff/${userId}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    );
  },

  async adminUpdateStaffRoleAndPermissions(storeId: string, userId: string, role: string, permissions: string[]) {
    return request<{ success: boolean; message: string; user: any }>(
      `/api/admin/stores/${storeId}/staff/${userId}`,
      {
        method: 'PUT',
        body: JSON.stringify({ role, permissions }),
      }
    );
  },

  async getAdminFeatures(): Promise<{
    success: boolean;
    definitions: any[];
    globalFeatures: Record<string, boolean>;
    stores: any[];
  }> {
    return request<any>('/api/admin/features', {}, 15000);
  },

  async updateStoreFeatures(storeId: string, features: Record<string, boolean>): Promise<{
    success: boolean;
    message: string;
    features: Record<string, boolean>;
    store: any;
  }> {
    return request<any>(`/api/admin/stores/${storeId}/features`, {
      method: 'PUT',
      body: JSON.stringify({ features }),
    });
  },

  async updateGlobalFeatures(features: Record<string, boolean>, applyToAllStores = false): Promise<{
    success: boolean;
    message: string;
    defaultFeatures: Record<string, boolean>;
  }> {
    return request<any>('/api/admin/features/global', {
      method: 'PUT',
      body: JSON.stringify({ features, applyToAllStores }),
    });
  },

  async getAdminNotices(storeId?: string): Promise<{ success: boolean; notices: any[] }> {
    const qs = storeId ? `?storeId=${encodeURIComponent(storeId)}` : '';
    return request<any>(`/api/admin/notices${qs}`);
  },

  async sendAdminNotice(payload: {
    targetStoreId: string;
    title: string;
    message: string;
    priority?: 'info' | 'warning' | 'urgent';
  }): Promise<{ success: boolean; message: string; notice: any }> {
    return request<any>('/api/admin/notices', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async adminResetCredentials(
    storeId: string,
    payload: { userId?: string; newPassword?: string; newPin?: string }
  ): Promise<{
    success: boolean;
    message: string;
    user: any;
    whatsappShareUrl?: string;
    resetSummary?: {
      userName: string;
      userRole: string;
      loginIdentifier: string;
      newPassword?: string;
      newPin?: string;
    };
  }> {
    return request<any>(`/api/admin/stores/${storeId}/reset-credentials`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async getStoreNotices(): Promise<{ success: boolean; notices: any[] }> {
    return request<any>('/api/notices');
  },

  async markStoreNoticeRead(noticeId: string): Promise<{ success: boolean; notice: any }> {
    return request<any>(`/api/notices/${encodeURIComponent(noticeId)}/read`, {
      method: 'POST',
    });
  },

  async markAllStoreNoticesRead(): Promise<{ success: boolean; updatedCount: number }> {
    return request<any>('/api/notices/read-all', {
      method: 'POST',
    });
  },

  // Public Landing Page APIs
  async getPublicLandingConfig(): Promise<{
    success: boolean;
    supportPhone: string;
    supportEmail: string;
    plans: PricingPlan[];
  }> {
    return request<any>('/api/public/landing-config', {}, 60000);
  },

  async submitPublicDemoRequest(payload: {
    shopName: string;
    ownerName?: string;
    ownerPhone: string;
    storeType: string;
    preferredPlan: 'free' | 'standard';
    note?: string;
    visitorSessionId?: string;
    utmSource?: string;
    utmCampaign?: string;
    referrerHost?: string;
  }): Promise<{
    success: boolean;
    referenceId: string;
    whatsappUrl: string;
    message: string;
  }> {
    return request<any>('/api/public/demo-request', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  trackPublicVisitor(
    payload: {
      visitorId: string;
      sessionId: string;
      landingPath?: string;
      referrer?: string;
      utmSource?: string;
      utmMedium?: string;
      utmCampaign?: string;
      utmContent?: string;
      screenResolution?: string;
      language?: string;
      timezone?: string;
      scrollPercent?: number;
      durationSeconds?: number;
      selectedPlanInterest?: 'free' | 'standard';
      actionType?: string;
      actionLabel?: string;
    },
    useBeacon = false
  ): void {
    try {
      const url = resolveApiUrl('/api/public/visitor-track');
      const bodyStr = JSON.stringify(payload);
      if (useBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        const blob = new Blob([bodyStr], { type: 'application/json' });
        const sent = navigator.sendBeacon(url, blob);
        if (sent) return;
      }
      if (typeof fetch === 'function') {
        fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: bodyStr,
          keepalive: true,
        }).catch(() => {});
      }
    } catch {
      // Never block landing page interactions
    }
  },

  // Admin Landing Visitors Analytics & Logs APIs
  async getAdminVisitors(filters?: {
    range?: 'today' | '7d' | '30d' | 'all';
    device?: 'all' | 'mobile' | 'tablet' | 'desktop';
    conversion?: 'all' | 'converted' | 'whatsapp' | 'engaged' | 'bounced';
    search?: string;
    limit?: number;
  }): Promise<{
    success: boolean;
    summary: {
      totalAllTime: number;
      totalSessions: number;
      uniqueVisitors: number;
      todaySessions: number;
      convertedCount: number;
      whatsappClicksCount: number;
      conversionRate: number;
      mobileSharePercent: number;
      avgDurationSeconds: number;
      avgScrollPercent: number;
      topSources: Array<{ source: string; count: number }>;
      planInterest: { free: number; standard: number };
    };
    visitors: any[];
  }> {
    const params = new URLSearchParams();
    if (filters?.range) params.append('range', filters.range);
    if (filters?.device && filters.device !== 'all') params.append('device', filters.device);
    if (filters?.conversion && filters.conversion !== 'all') params.append('conversion', filters.conversion);
    if (filters?.search) params.append('search', filters.search);
    if (filters?.limit) params.append('limit', String(filters.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<any>(`/api/admin/visitors${qs}`);
  },

  async deleteAdminVisitor(visitorId: string): Promise<{ success: boolean; message: string }> {
    return request<any>(`/api/admin/visitors/${encodeURIComponent(visitorId)}`, {
      method: 'DELETE',
    });
  },

  async purgeAdminVisitors(olderThanDays?: number): Promise<{ success: boolean; deletedCount: number; message: string }> {
    const qs = olderThanDays ? `?olderThanDays=${encodeURIComponent(String(olderThanDays))}` : '';
    return request<any>(`/api/admin/visitors${qs}`, {
      method: 'DELETE',
    });
  },

  // Admin Account Requests Management APIs
  async getAdminAccountRequests(filters?: {
    status?: string;
    plan?: string;
    search?: string;
  }): Promise<{
    success: boolean;
    counts: { total: number; pending: number; contacted: number; approved: number; rejected: number };
    requests: any[];
  }> {
    const params = new URLSearchParams();
    if (filters?.status && filters.status !== 'all') params.append('status', filters.status);
    if (filters?.plan && filters.plan !== 'all') params.append('plan', filters.plan);
    if (filters?.search) params.append('search', filters.search);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<any>(`/api/admin/account-requests${qs}`);
  },

  async updateAdminAccountRequest(
    requestId: string,
    payload: { status?: 'pending' | 'contacted' | 'rejected'; adminNote?: string }
  ): Promise<{ success: boolean; request: any }> {
    return request<any>(`/api/admin/account-requests/${encodeURIComponent(requestId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async approveAdminAccountRequest(
    requestId: string,
    payload: {
      shopName?: string;
      branch?: string;
      ownerName?: string;
      ownerPhone?: string;
      ownerEmail?: string;
      ownerPassword?: string;
      pin?: string;
      storeType?: string;
      plan?: 'Free' | 'Standard';
      seedProducts?: boolean;
      adminNote?: string;
    }
  ): Promise<{
    success: boolean;
    message: string;
    request: any;
    store: any;
    owner: any;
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
  }> {
    return request<any>(`/api/admin/account-requests/${encodeURIComponent(requestId)}/approve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async deleteAdminAccountRequest(requestId: string): Promise<{ success: boolean; message: string }> {
    return request<any>(`/api/admin/account-requests/${encodeURIComponent(requestId)}`, {
      method: 'DELETE',
    });
  },

  // Mobile Companion Scanner Pairing & Fallback APIs
  async getScannerPairing(): Promise<{
    success: boolean;
    pairing: {
      pairId: string;
      pairCode: string;
      storeId: string;
      storeName: string;
      deviceLabel: string;
      status: 'waiting' | 'paired' | 'closed';
      createdAt: string;
      expiresAt: string;
      lastScanAt?: string;
      scanCount: number;
    } | null;
  }> {
    return request<any>('/api/scanner/pairing');
  },

  async createScannerPairing(rotate = false): Promise<{
    success: boolean;
    pairing: {
      pairId: string;
      pairCode: string;
      storeId: string;
      storeName: string;
      deviceLabel: string;
      status: 'waiting' | 'paired' | 'closed';
      createdAt: string;
      expiresAt: string;
      lastScanAt?: string;
      scanCount: number;
    };
  }> {
    return request<any>('/api/scanner/pairing', {
      method: 'POST',
      body: JSON.stringify({ rotate }),
    });
  },

  async disconnectScannerPairing(pairId: string): Promise<{ success: boolean }> {
    return request<any>(`/api/scanner/pairing/${encodeURIComponent(pairId)}`, {
      method: 'DELETE',
    });
  },

  async joinCompanionScanner(
    code: string,
    deviceLabel?: string
  ): Promise<{
    success: boolean;
    scannerToken: string;
    pairId: string;
    pairCode: string;
    storeId: string;
    storeName: string;
    deviceLabel: string;
    expiresAt: string;
  }> {
    return request<any>('/api/public/scanner/join', {
      method: 'POST',
      body: JSON.stringify({ code, deviceLabel }),
    });
  },

  async sendCompanionScan(
    scannerToken: string,
    barcode: string
  ): Promise<{
    success: boolean;
    barcode: string;
    matchedProduct: {
      id: string;
      name: string;
      sku: string;
      barcode: string;
      price: number;
      stock: number;
      unit: string;
    } | null;
    timestamp: string;
  }> {
    const res = await fetch(resolveApiUrl('/api/public/scanner/scan'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${scannerToken}`,
      },
      body: JSON.stringify({ barcode }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Failed to send scanned barcode.');
    }
    return data;
  },

  async disconnectCompanionScanner(scannerToken: string): Promise<void> {
    await fetch(resolveApiUrl('/api/public/scanner/disconnect'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${scannerToken}`,
      },
    }).catch(() => {});
  },

  // Owner Backup & Restore APIs
  async getBackups(limit = 30) {
    return request<{ success: boolean; autoBackupEnabled: boolean; backups: any[] }>(
      `/api/backups?limit=${encodeURIComponent(String(limit))}`,
      {},
      10000
    );
  },

  async createBackup() {
    invalidateClientCache('/api/backups');
    return request<{ success: boolean; backup: any; error?: string }>('/api/backups', {
      method: 'POST',
    });
  },

  async downloadBackupBlob(backupId: string, adminMode = false): Promise<{ blob: Blob; fileName: string }> {
    const token = getStoredToken();
    const path = adminMode
      ? `/api/admin/backups/${encodeURIComponent(backupId)}/download`
      : `/api/backups/${encodeURIComponent(backupId)}/download`;
    const res = await fetch(resolveApiUrl(path), {
      method: 'GET',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || 'Download failed.');
    }
    const cd = res.headers.get('Content-Disposition') || '';
    const match = cd.match(/filename="([^"]+)"/i);
    const fileName = match?.[1] || `shoppos-backup-${backupId}.json`;
    const blob = await res.blob();
    return { blob, fileName };
  },

  async restoreBackup(backupId: string) {
    invalidateClientCache();
    return request<{ ok: boolean; counts: any; safetyBackupId?: string }>(
      `/api/backups/${encodeURIComponent(backupId)}/restore`,
      { method: 'POST' }
    );
  },

  async restoreBackupFromFile(snapshot: any) {
    invalidateClientCache();
    return request<{ ok: boolean; counts: any; safetyBackupId?: string }>(
      '/api/backups/restore-file',
      {
        method: 'POST',
        body: JSON.stringify({ snapshot }),
      }
    );
  },

  async deleteBackup(backupId: string) {
    invalidateClientCache('/api/backups');
    return request<{ success: boolean }>(`/api/backups/${encodeURIComponent(backupId)}`, {
      method: 'DELETE',
    });
  },

  // Admin Backup Console APIs
  async getAdminBackups(params?: { storeId?: string; status?: 'all' | 'success' | 'failed'; trigger?: 'all' | 'manual' | 'auto'; limit?: number }) {
    const q = new URLSearchParams();
    if (params?.storeId && params.storeId !== 'all') q.set('storeId', params.storeId);
    if (params?.status && params.status !== 'all') q.set('status', params.status);
    if (params?.trigger && params.trigger !== 'all') q.set('trigger', params.trigger);
    if (params?.limit) q.set('limit', String(params.limit));
    const qs = q.toString();
    return request<any>(`/api/admin/backups${qs ? `?${qs}` : ''}`, {}, 10000);
  },

  async adminRunBackup(payload: { storeId?: string; all?: boolean }) {
    invalidateClientCache('/api/admin/backups');
    return request<any>('/api/admin/backups/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async adminUpdateBackupSettings(payload: {
    globalAutoBackupEnabled?: boolean;
    intervalHours?: number;
    retentionCountPerShop?: number;
    storeId?: string;
    storeAutoBackupEnabled?: boolean;
  }) {
    invalidateClientCache('/api/admin/backups');
    return request<any>('/api/admin/backups/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async adminRestoreBackup(backupId: string) {
    invalidateClientCache();
    return request<{ ok: boolean; counts: any; safetyBackupId?: string }>(
      `/api/admin/backups/${encodeURIComponent(backupId)}/restore`,
      { method: 'POST' }
    );
  },

  async adminDeleteBackup(backupId: string) {
    invalidateClientCache('/api/admin/backups');
    return request<{ success: boolean }>(`/api/admin/backups/${encodeURIComponent(backupId)}`, {
      method: 'DELETE',
    });
  },

  async adminDownloadBackupFolderBlob(dateKey: string): Promise<{ blob: Blob; fileName: string }> {
    const token = getStoredToken();
    const res = await fetch(resolveApiUrl(`/api/admin/backups/folders/${encodeURIComponent(dateKey)}/download`), {
      method: 'GET',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || 'Folder download failed.');
    }
    const cd = res.headers.get('Content-Disposition') || '';
    const match = cd.match(/filename="([^"]+)"/i);
    const fileName = match?.[1] || `shoppos-system-${dateKey}.json`;
    const blob = await res.blob();
    return { blob, fileName };
  },

  async adminRestoreFolderAll(dateKey: string) {
    invalidateClientCache();
    return request<{
      ok: boolean;
      dateKey: string;
      total: number;
      restored: number;
      failed: number;
      results: Array<{ storeId: string; storeName: string; ok: boolean; error?: string }>;
    }>(`/api/admin/backups/folders/${encodeURIComponent(dateKey)}/restore-all`, {
      method: 'POST',
    });
  },

  async adminRestoreFolderShop(dateKey: string, storeId: string) {
    invalidateClientCache();
    return request<{ ok: boolean; storeId: string; storeName: string; counts: any }>(
      `/api/admin/backups/folders/${encodeURIComponent(dateKey)}/shops/${encodeURIComponent(storeId)}/restore`,
      { method: 'POST' }
    );
  },

  async adminDeleteBackupFolder(dateKey: string) {
    invalidateClientCache('/api/admin/backups');
    return request<{ success: boolean; deletedRecords: number; deletedDisk: boolean }>(
      `/api/admin/backups/folders/${encodeURIComponent(dateKey)}`,
      { method: 'DELETE' }
    );
  },

  async adminRestoreUpload(payload: any, targetStoreId?: string) {
    invalidateClientCache();
    return request<{
      success: boolean;
      mode: 'single' | 'system';
      restored: number;
      failed: number;
      results: Array<{ storeId: string; storeName: string; ok: boolean; error?: string }>;
    }>('/api/admin/backups/restore-upload', {
      method: 'POST',
      body: JSON.stringify({ payload, targetStoreId }),
    });
  },
};


