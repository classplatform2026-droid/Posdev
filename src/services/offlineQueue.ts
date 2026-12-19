import {
  Sale,
  Product,
  Customer,
  StaffUser,
  SubscriptionSnapshot,
  DashboardAnalyticsSummary,
  ProfitAnalyticsReport,
} from '../types';

export interface OfflineSaleItem {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  costPrice?: number;
}

export interface QueuedOfflineSale {
  offlineId: string;
  storeId?: string;
  invoiceNo: string;
  createdAt: string;
  items: OfflineSaleItem[];
  subtotal: number;
  discountType: 'percentage' | 'flat';
  discountValue: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  paymentMethod: string;
  amountReceived?: number;
  changeGiven?: number;
  cashierId?: string;
  cashierName: string;
  customerName?: string;
  customerPhone?: string;
  status: 'completed';
}

export type OfflineOperationType =
  | 'product_create'
  | 'product_update'
  | 'product_delete'
  | 'category_create'
  | 'category_delete'
  | 'customer_create'
  | 'customer_payment'
  | 'customer_due'
  | 'customer_delete'
  | 'stock_adjust'
  | 'store_update'
  | 'profile_update';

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

export function toAsciiDigitsClient(raw?: string | null): string {
  if (!raw) return '';
  return String(raw).replace(/[০-৯]/g, (ch) => BANGLA_DIGIT_MAP[ch] ?? ch);
}

export function normalizeBdPhoneClient(raw?: string | null): string {
  if (!raw) return '';
  const cleaned = toAsciiDigitsClient(raw).trim().replace(/[\s\-()]/g, '');
  if (!cleaned) return '';
  const digits = cleaned.replace(/\D/g, '');
  if (digits.startsWith('8801') && digits.length === 13) return '0' + digits.slice(3);
  if (digits.startsWith('01') && digits.length === 11) return digits;
  if (digits.startsWith('1') && digits.length === 10) return '0' + digits;
  return digits || cleaned.toLowerCase();
}

export interface QueuedOfflineOperation {
  opId: string;
  storeId?: string;
  type: OfflineOperationType;
  createdAt: string;
  payload: Record<string, any>;
}

interface OfflineAuthProfile {
  user: StaffUser;
  token?: string | null;
  salt: string;
  verifier: string;
  savedAt: string;
  storeSuspended?: boolean;
  suspendReason?: string;
}

const ACTIVE_SCOPE_KEY = 'shoppos_active_offline_scope';
const OFFLINE_AUTH_PROFILE_KEY = 'shoppos_offline_auth_profile';
const OFFLINE_AUTH_PROFILES_KEY = 'shoppos_offline_auth_profiles';
const MAX_OFFLINE_AUTH_PROFILES = 20;

function getStoredUserScope(): string {
  try {
    const scope = localStorage.getItem(ACTIVE_SCOPE_KEY);
    if (scope) return scope;
    const rawUser = localStorage.getItem('shoppos_current_user');
    if (rawUser) {
      const parsed = JSON.parse(rawUser);
      const derived = parsed?.storeId || parsed?.id;
      if (derived) return String(derived);
    }
  } catch {}
  return 'default';
}

const EVICTABLE_CACHE_PREFIXES = [
  'shoppos_cached_profit_',
  'shoppos_cached_analytics_summary_',
  'shoppos_cached_admin_notices_',
  'shoppos_cached_support_tickets_',
  'shoppos_cached_store_payments_',
];

function evictNonCriticalCaches(): number {
  let removed = 0;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && EVICTABLE_CACHE_PREFIXES.some((prefix) => k.startsWith(prefix))) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
      removed++;
    }
  } catch {}
  return removed;
}

function safeSetQueueItem(key: string, serialized: string, kind: 'sales' | 'ops'): boolean {
  try {
    localStorage.setItem(key, serialized);
    return true;
  } catch (err) {
    // Retry once after freeing regenerable non-critical caches (never delete queued sales/ops)
    const evicted = evictNonCriticalCaches();
    if (evicted > 0) {
      try {
        localStorage.setItem(key, serialized);
        return true;
      } catch {}
    }
    console.error(`[OfflineQueue] Failed to persist ${kind} queue (storage full?):`, err);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('shoppos:offline_storage_full', {
          detail: {
            kind,
            message: 'ব্রাউজারের লোকাল স্টোরেজ পূর্ণ! দ্রুত অনলাইনে সিঙ্ক করুন অথবা অপ্রয়োজনীয় ক্যাশ পরিষ্কার করুন।',
          },
        })
      );
    }
    return false;
  }
}

function safeSetCacheItem(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    if (evictNonCriticalCaches() > 0) {
      try {
        localStorage.setItem(key, value);
      } catch {}
    }
  }
}

export function setActiveOfflineScope(storeId?: string | null) {
  try {
    const clean = (storeId || '').trim() || 'default';
    const prev = localStorage.getItem(ACTIVE_SCOPE_KEY);
    localStorage.setItem(ACTIVE_SCOPE_KEY, clean);
    if (prev && prev !== clean) {
      window.dispatchEvent(new CustomEvent('shoppos:offline_scope_changed', { detail: { scope: clean, prevScope: prev } }));
    }
    window.dispatchEvent(new CustomEvent('shoppos:offline_queue_changed', { detail: { scope: clean, count: getOfflineQueueCount(clean) } }));
  } catch {}
}

export function getActiveOfflineScope(): string {
  return getStoredUserScope();
}

function scopedKey(base: string, explicitScope?: string): string {
  const scope = (explicitScope || '').trim() || getStoredUserScope();
  return `${base}_${scope}`;
}

export function getOfflineSalesQueue(explicitScope?: string): QueuedOfflineSale[] {
  try {
    const raw = localStorage.getItem(scopedKey('shoppos_offline_sales_queue', explicitScope));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOfflineSalesQueue(queue: QueuedOfflineSale[], explicitScope?: string): boolean {
  const scope = (explicitScope || '').trim() || getStoredUserScope();
  const ok = safeSetQueueItem(
    scopedKey('shoppos_offline_sales_queue', scope),
    JSON.stringify(queue),
    'sales'
  );
  if (ok && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('shoppos:offline_queue_changed', {
        detail: { scope, count: getOfflineQueueCount(scope) },
      })
    );
  }
  return ok;
}

export function getOfflineOperationsQueue(explicitScope?: string): QueuedOfflineOperation[] {
  try {
    const raw = localStorage.getItem(scopedKey('shoppos_offline_ops_queue', explicitScope));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOfflineOperationsQueue(queue: QueuedOfflineOperation[], explicitScope?: string): boolean {
  const scope = (explicitScope || '').trim() || getStoredUserScope();
  const ok = safeSetQueueItem(
    scopedKey('shoppos_offline_ops_queue', scope),
    JSON.stringify(queue),
    'ops'
  );
  if (ok && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('shoppos:offline_queue_changed', {
        detail: { scope, count: getOfflineQueueCount(scope) },
      })
    );
  }
  return ok;
}

let offlineInvoiceSeq = 0;

export function generateOfflineInvoiceNo(): string {
  const now = new Date();
  const dateStr = now.toISOString().slice(2, 10).replace(/-/g, '');
  const timePart = now.getTime().toString(36).slice(-4).toUpperCase();
  offlineInvoiceSeq = (offlineInvoiceSeq + 1) % 1296;
  const seqPart = offlineInvoiceSeq.toString(36).toUpperCase().padStart(2, '0');
  let randNum = Math.floor(Math.random() * 1296);
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const buf = new Uint16Array(1);
      crypto.getRandomValues(buf);
      randNum = buf[0] % 1296;
    }
  } catch {}
  const randPart = randNum.toString(36).toUpperCase().padStart(2, '0');
  return `OFF-${dateStr}-${timePart}${seqPart}${randPart}`;
}

/**
 * Queue a sale while offline.
 * Preserves caller invoiceNo when provided, decrements local cached product stock,
 * and returns a standard Sale object for instant invoice printing.
 */
export function queueOfflineSale(payload: {
  storeId?: string;
  invoiceNo?: string;
  createdAt?: string;
  items: OfflineSaleItem[];
  subtotal: number;
  discountType?: 'percentage' | 'flat';
  discountValue?: number;
  discountAmount?: number;
  taxAmount?: number;
  total: number;
  paymentMethod?: string;
  amountReceived?: number;
  changeGiven?: number;
  cashierId?: string;
  cashierName?: string;
  customerName?: string;
  customerPhone?: string;
}): Sale {
  const scope = payload.storeId || getActiveOfflineScope();
  const offlineId = `off_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const invoiceNo =
    payload.invoiceNo && payload.invoiceNo.startsWith('OFF-')
      ? payload.invoiceNo
      : generateOfflineInvoiceNo();
  const createdAt = payload.createdAt || new Date().toISOString();

  const queuedSale: QueuedOfflineSale = {
    offlineId,
    storeId: scope !== 'default' ? scope : undefined,
    invoiceNo,
    createdAt,
    items: payload.items,
    subtotal: payload.subtotal,
    discountType: payload.discountType || 'flat',
    discountValue: payload.discountValue || 0,
    discountAmount: payload.discountAmount || 0,
    taxAmount: payload.taxAmount || 0,
    total: payload.total,
    paymentMethod: payload.paymentMethod || 'Cash',
    amountReceived: payload.amountReceived,
    changeGiven: payload.changeGiven,
    cashierId: payload.cashierId,
    cashierName: payload.cashierName || 'Cashier (Offline)',
    customerName: payload.customerName,
    customerPhone: payload.customerPhone,
    status: 'completed',
  };

  // 1. Add to store-scoped offline sales queue (throw if storage is critically full so sale isn't silently lost)
  const queue = getOfflineSalesQueue(scope);
  queue.push(queuedSale);
  const persisted = saveOfflineSalesQueue(queue, scope);
  if (!persisted) {
    throw new Error('ব্রাউজারের লোকাল স্টোরেজ পূর্ণ থাকায় অফলাইন বিক্রয়টি সংরক্ষণ করা যায়নি। অনুগ্রহ করে অনলাইনে এসে সিঙ্ক করুন বা অপ্রয়োজনীয় ক্যাশ মুছুন।');
  }

  // 2. Decrement local cached product stock (sum duplicate product line items!)
  try {
    const cachedProducts = getLocallyCachedProducts(scope);
    if (cachedProducts) {
      const qtyByProductId = new Map<string, number>();
      for (const item of payload.items) {
        if (!item.productId) continue;
        qtyByProductId.set(
          item.productId,
          (qtyByProductId.get(item.productId) || 0) + (Number(item.quantity) || 0)
        );
      }
      const updatedProducts = cachedProducts.map((p) => {
        const soldQty = qtyByProductId.get(p.id);
        if (soldQty && soldQty > 0) {
          return { ...p, stock: Math.max(0, p.stock - soldQty) };
        }
        return p;
      });
      cacheProductsLocally(updatedProducts, scope);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('shoppos:cached_products_updated', { detail: updatedProducts }));
      }
    }
  } catch {}

  // 3. Return a full Sale object so receipt modal & sales list display identically
  return {
    id: offlineId,
    storeId: queuedSale.storeId,
    invoiceNo,
    createdAt,
    items: payload.items.map((it) => ({
      productId: it.productId,
      productName: it.productName,
      quantity: it.quantity,
      unitPrice: it.unitPrice,
      totalPrice: it.totalPrice,
      costPrice: it.costPrice,
    })),
    subtotal: payload.subtotal,
    discountType: payload.discountType || 'flat',
    discountValue: payload.discountValue || 0,
    discountAmount: payload.discountAmount || 0,
    taxAmount: payload.taxAmount || 0,
    total: payload.total,
    paymentMethod: (payload.paymentMethod as any) || 'Cash',
    amountReceived: payload.amountReceived,
    changeGiven: payload.changeGiven,
    cashierId: payload.cashierId,
    cashierName: payload.cashierName || 'Cashier (Offline)',
    customerName: payload.customerName,
    customerPhone: payload.customerPhone,
    status: 'completed',
    isOfflineQueued: true,
  } as Sale & { isOfflineQueued?: boolean };
}

export function queueOfflineOperation(
  type: OfflineOperationType,
  payload: Record<string, any>,
  explicitScope?: string
): QueuedOfflineOperation {
  const scope = (explicitScope || '').trim() || getActiveOfflineScope();
  const op: QueuedOfflineOperation = {
    opId: `op_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    storeId: scope !== 'default' ? scope : undefined,
    type,
    createdAt: new Date().toISOString(),
    payload,
  };
  const current = getOfflineOperationsQueue(scope);
  current.push(op);
  const persisted = saveOfflineOperationsQueue(current, scope);
  if (!persisted) {
    throw new Error('ব্রাউজারের লোকাল স্টোরেজ পূর্ণ থাকায় অফলাইন পরিবর্তনটি সংরক্ষণ করা যায়নি। অনুগ্রহ করে অনলাইনে এসে সিঙ্ক করুন।');
  }
  return op;
}

export function removeSyncedOfflineSales(syncedOfflineIds: string[], explicitScope?: string) {
  if (!syncedOfflineIds || syncedOfflineIds.length === 0) return;
  const scope = (explicitScope || '').trim() || getActiveOfflineScope();
  const current = getOfflineSalesQueue(scope);
  const idSet = new Set(syncedOfflineIds);
  const remaining = current.filter((s) => !idSet.has(s.offlineId));
  saveOfflineSalesQueue(remaining, scope);
}

export function removeSyncedOfflineOperations(syncedOpIds: string[], explicitScope?: string) {
  if (!syncedOpIds || syncedOpIds.length === 0) return;
  const scope = (explicitScope || '').trim() || getActiveOfflineScope();
  const current = getOfflineOperationsQueue(scope);
  const idSet = new Set(syncedOpIds);
  const remaining = current.filter((o) => !idSet.has(o.opId));
  saveOfflineOperationsQueue(remaining, scope);
}

export function removeOfflineSaleById(offlineId: string, explicitScope?: string) {
  if (!offlineId) return;
  removeSyncedOfflineSales([offlineId], explicitScope);
}

export function removeOfflineOperationById(opId: string, explicitScope?: string) {
  if (!opId) return;
  removeSyncedOfflineOperations([opId], explicitScope);
}

export function rewriteOfflineQueuesIdMapping(idMappings: Record<string, string>, explicitScope?: string) {
  if (!idMappings || Object.keys(idMappings).length === 0) return;
  const scope = (explicitScope || '').trim() || getActiveOfflineScope();

  // Rewrite queued offline sales items
  const sales = getOfflineSalesQueue(scope);
  let salesChanged = false;
  const updatedSales = sales.map((s) => {
    let itemsChanged = false;
    const nextItems = (s.items || []).map((it) => {
      if (it.productId && idMappings[it.productId]) {
        itemsChanged = true;
        return { ...it, productId: idMappings[it.productId] };
      }
      return it;
    });
    if (itemsChanged) {
      salesChanged = true;
      return { ...s, items: nextItems };
    }
    return s;
  });
  if (salesChanged) {
    saveOfflineSalesQueue(updatedSales, scope);
  }

  // Rewrite queued offline operations referencing temp IDs
  const ops = getOfflineOperationsQueue(scope);
  let opsChanged = false;
  const updatedOps = ops.map((op) => {
    const p = { ...(op.payload || {}) };
    let changed = false;
    if (p.productId && idMappings[p.productId]) {
      p.productId = idMappings[p.productId];
      changed = true;
    }
    if (p.customerId && idMappings[p.customerId]) {
      p.customerId = idMappings[p.customerId];
      changed = true;
    }
    if (p.tempProductId && idMappings[p.tempProductId]) {
      p.tempProductId = idMappings[p.tempProductId];
      changed = true;
    }
    if (p.tempCustomerId && idMappings[p.tempCustomerId]) {
      p.tempCustomerId = idMappings[p.tempCustomerId];
      changed = true;
    }
    if (changed) {
      opsChanged = true;
      return { ...op, payload: p };
    }
    return op;
  });
  if (opsChanged) {
    saveOfflineOperationsQueue(updatedOps, scope);
  }

  // Also rewrite cached products/customers/sales so stale temp IDs don't linger offline
  try {
    const cachedProducts = getLocallyCachedProducts(scope);
    if (cachedProducts && cachedProducts.some((prod) => Boolean(idMappings[prod.id]))) {
      const seen = new Set<string>();
      const remapped: Product[] = [];
      for (const prod of cachedProducts) {
        const nextId = idMappings[prod.id] || prod.id;
        if (!seen.has(nextId)) {
          seen.add(nextId);
          remapped.push(nextId === prod.id ? prod : { ...prod, id: nextId });
        }
      }
      cacheProductsLocally(remapped, scope);
    }

    const cachedCustomers = getLocallyCachedCustomers(scope);
    if (cachedCustomers && cachedCustomers.some((cust) => Boolean(idMappings[cust.id]))) {
      const seen = new Set<string>();
      const remapped: Customer[] = [];
      for (const cust of cachedCustomers) {
        const nextId = idMappings[cust.id] || cust.id;
        if (!seen.has(nextId)) {
          seen.add(nextId);
          remapped.push(nextId === cust.id ? cust : { ...cust, id: nextId });
        }
      }
      cacheCustomersLocally(remapped, scope);
    }
  } catch {}
}

export function getOfflineSalesQueueCount(explicitScope?: string): number {
  return getOfflineSalesQueue(explicitScope).length;
}

export function getOfflineOperationsQueueCount(explicitScope?: string): number {
  return getOfflineOperationsQueue(explicitScope).length;
}

export function getOfflineQueueCount(explicitScope?: string): number {
  return getOfflineSalesQueue(explicitScope).length + getOfflineOperationsQueue(explicitScope).length;
}

export function cacheProductsLocally(products: Product[], explicitScope?: string) {
  safeSetCacheItem(scopedKey('shoppos_cached_products', explicitScope), JSON.stringify(products));
}

export function getLocallyCachedProducts(explicitScope?: string): Product[] | null {
  try {
    const raw = localStorage.getItem(scopedKey('shoppos_cached_products', explicitScope));
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function cacheCategoriesLocally(categories: string[], explicitScope?: string) {
  safeSetCacheItem(scopedKey('shoppos_cached_categories', explicitScope), JSON.stringify(categories));
}

export function getLocallyCachedCategories(explicitScope?: string): string[] | null {
  try {
    const raw = localStorage.getItem(scopedKey('shoppos_cached_categories', explicitScope));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function cacheStoreInfoLocally(store: any, explicitScope?: string) {
  safeSetCacheItem(scopedKey('shoppos_cached_store_info', explicitScope), JSON.stringify(store));
}

export function getLocallyCachedStoreInfo(explicitScope?: string): any | null {
  try {
    const raw = localStorage.getItem(scopedKey('shoppos_cached_store_info', explicitScope));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function cacheSalesLocally(sales: Sale[], explicitScope?: string) {
  const sliced = sales.slice(0, 200);
  safeSetCacheItem(scopedKey('shoppos_cached_sales', explicitScope), JSON.stringify(sliced));
}

export function getLocallyCachedSales(explicitScope?: string): Sale[] | null {
  try {
    const raw = localStorage.getItem(scopedKey('shoppos_cached_sales', explicitScope));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function cacheCustomersLocally(customers: Customer[], explicitScope?: string) {
  safeSetCacheItem(scopedKey('shoppos_cached_customers', explicitScope), JSON.stringify(customers));
}

export function getLocallyCachedCustomers(explicitScope?: string): Customer[] | null {
  try {
    const raw = localStorage.getItem(scopedKey('shoppos_cached_customers', explicitScope));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function cacheSubscriptionLocally(sub: SubscriptionSnapshot, explicitScope?: string) {
  safeSetCacheItem(scopedKey('shoppos_cached_subscription', explicitScope), JSON.stringify(sub));
}

export function getLocallyCachedSubscription(explicitScope?: string): SubscriptionSnapshot | null {
  try {
    const raw = localStorage.getItem(scopedKey('shoppos_cached_subscription', explicitScope));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function cacheAnalyticsSummaryLocally(summary: DashboardAnalyticsSummary, explicitScope?: string) {
  safeSetCacheItem(scopedKey('shoppos_cached_analytics_summary', explicitScope), JSON.stringify(summary));
}

export function getLocallyCachedAnalyticsSummary(explicitScope?: string): DashboardAnalyticsSummary | null {
  try {
    const raw = localStorage.getItem(scopedKey('shoppos_cached_analytics_summary', explicitScope));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function cacheStaffUsersLocally(staff: StaffUser[], explicitScope?: string) {
  safeSetCacheItem(scopedKey('shoppos_cached_staff_users', explicitScope), JSON.stringify(staff));
}

export function getLocallyCachedStaffUsers(explicitScope?: string): StaffUser[] | null {
  try {
    const raw = localStorage.getItem(scopedKey('shoppos_cached_staff_users', explicitScope));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function cacheSupportTicketsLocally(tickets: any[], explicitScope?: string) {
  safeSetCacheItem(scopedKey('shoppos_cached_support_tickets', explicitScope), JSON.stringify(tickets));
}

export function getLocallyCachedSupportTickets(explicitScope?: string): any[] | null {
  try {
    const raw = localStorage.getItem(scopedKey('shoppos_cached_support_tickets', explicitScope));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function cacheAdminNoticesLocally(notices: any[], explicitScope?: string) {
  safeSetCacheItem(scopedKey('shoppos_cached_admin_notices', explicitScope), JSON.stringify(notices));
}

export function getLocallyCachedAdminNotices(explicitScope?: string): any[] | null {
  try {
    const raw = localStorage.getItem(scopedKey('shoppos_cached_admin_notices', explicitScope));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function cacheStorePaymentsLocally(payments: any[], explicitScope?: string) {
  safeSetCacheItem(scopedKey('shoppos_cached_store_payments', explicitScope), JSON.stringify(payments));
}

export function getLocallyCachedStorePayments(explicitScope?: string): any[] | null {
  try {
    const raw = localStorage.getItem(scopedKey('shoppos_cached_store_payments', explicitScope));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function cacheProfitAnalyticsLocally(
  cacheKey: string,
  report: ProfitAnalyticsReport,
  explicitScope?: string
) {
  safeSetCacheItem(scopedKey(`shoppos_cached_profit_${cacheKey}`, explicitScope), JSON.stringify(report));
}

export function getLocallyCachedProfitAnalytics(
  cacheKey: string,
  explicitScope?: string
): ProfitAnalyticsReport | null {
  try {
    const raw = localStorage.getItem(scopedKey(`shoppos_cached_profit_${cacheKey}`, explicitScope));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Secure Offline Credential Verifier (salted SHA-256, never stores plaintext)
// ---------------------------------------------------------------------------
async function hashSaltedSecret(salt: string, secret: string): Promise<string> {
  const input = `${salt}::${secret}`;
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {}
  // Fallback deterministic mixing if WebCrypto unavailable (e.g. non-secure HTTP LAN)
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16)}${(h1 >>> 0).toString(16)}`;
}

function readAllOfflineAuthProfiles(): OfflineAuthProfile[] {
  const profiles: OfflineAuthProfile[] = [];
  const seenIds = new Set<string>();

  try {
    const rawList = localStorage.getItem(OFFLINE_AUTH_PROFILES_KEY);
    if (rawList) {
      const parsed = JSON.parse(rawList);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item?.user?.id && item.salt && item.verifier && !seenIds.has(item.user.id)) {
            seenIds.add(item.user.id);
            profiles.push(item);
          }
        }
      }
    }
  } catch {}

  try {
    const rawLegacy = localStorage.getItem(OFFLINE_AUTH_PROFILE_KEY);
    if (rawLegacy) {
      const legacy = JSON.parse(rawLegacy) as OfflineAuthProfile;
      if (legacy?.user?.id && legacy.salt && legacy.verifier && !seenIds.has(legacy.user.id)) {
        seenIds.add(legacy.user.id);
        profiles.push(legacy);
      }
    }
  } catch {}

  return profiles;
}

function writeAllOfflineAuthProfiles(profiles: OfflineAuthProfile[]) {
  const capped = profiles.slice(0, MAX_OFFLINE_AUTH_PROFILES);
  try {
    localStorage.setItem(OFFLINE_AUTH_PROFILES_KEY, JSON.stringify(capped));
    if (capped.length > 0) {
      localStorage.setItem(OFFLINE_AUTH_PROFILE_KEY, JSON.stringify(capped[0]));
    }
  } catch {}
}

export function hasOfflineAuthProfiles(): boolean {
  return readAllOfflineAuthProfiles().length > 0;
}

export async function saveOfflineAuthProfile(params: {
  user: StaffUser;
  token?: string | null;
  password?: string;
}) {
  try {
    if (!params.password || !params.user?.id) return;
    const salt = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const verifier = await hashSaltedSecret(salt, params.password);
    const nextProfile: OfflineAuthProfile = {
      user: params.user,
      token: params.token || null,
      salt,
      verifier,
      savedAt: new Date().toISOString(),
      storeSuspended: false,
      suspendReason: undefined,
    };
    const existing = readAllOfflineAuthProfiles().filter(
      (p) => p.user.id !== params.user.id
    );
    writeAllOfflineAuthProfiles([nextProfile, ...existing]);
  } catch {}
}

export function markOfflineAuthSuspended(params: {
  userId?: string;
  storeId?: string;
  suspended: boolean;
  suspendReason?: string;
}) {
  try {
    const profiles = readAllOfflineAuthProfiles();
    if (profiles.length === 0) return;

    let changed = false;
    const nextProfiles = profiles.map((profile) => {
      const matchUser = Boolean(params.userId && profile.user?.id === params.userId);
      const matchStore = Boolean(params.storeId && profile.user?.storeId === params.storeId);
      if (!matchUser && !matchStore) return profile;

      changed = true;
      const isStoreScope = Boolean(params.storeId && matchStore && !params.userId);
      if (isStoreScope) {
        return {
          ...profile,
          storeSuspended: params.suspended,
          suspendReason: params.suspended ? params.suspendReason : undefined,
        };
      }
      return {
        ...profile,
        storeSuspended: params.storeId ? params.suspended : profile.storeSuspended,
        suspendReason: params.suspended ? params.suspendReason : undefined,
        user: {
          ...profile.user,
          status: (params.suspended ? 'suspended' : 'active') as StaffUser['status'],
        },
      };
    });

    if (changed) {
      writeAllOfflineAuthProfiles(nextProfiles);
    }
  } catch {}
}

export function updateOfflineAuthProfileUser(user: StaffUser) {
  try {
    if (!user?.id) return;
    const profiles = readAllOfflineAuthProfiles();
    if (profiles.length === 0) return;

    const normUserPhone = normalizeBdPhoneClient(user.phone);
    let updatedAny = false;
    const nextProfiles = profiles.map((profile) => {
      const matchesId = profile.user?.id === user.id;
      const matchesPhone =
        Boolean(normUserPhone) && normalizeBdPhoneClient(profile.user?.phone) === normUserPhone;
      if (matchesId || matchesPhone) {
        updatedAny = true;
        return {
          ...profile,
          user: { ...profile.user, ...user },
        };
      }
      return profile;
    });

    if (updatedAny) {
      writeAllOfflineAuthProfiles(nextProfiles);
    }
  } catch {}
}

export async function updateOfflineAuthProfileCredentials(params: {
  user: StaffUser;
  password: string;
  token?: string | null;
}) {
  try {
    if (!params.password || !params.user?.id) return;
    const profiles = readAllOfflineAuthProfiles();
    const existing = profiles.find((p) => p.user?.id === params.user.id);
    const salt = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const verifier = await hashSaltedSecret(salt, params.password);
    const updatedProfile: OfflineAuthProfile = {
      user: { ...(existing?.user || {}), ...params.user },
      token: params.token !== undefined ? params.token : existing?.token || null,
      salt,
      verifier,
      savedAt: new Date().toISOString(),
      storeSuspended: false,
      suspendReason: undefined,
    };
    const others = profiles.filter((p) => p.user?.id !== params.user.id);
    writeAllOfflineAuthProfiles([updatedProfile, ...others]);
  } catch {}
}

export async function verifyOfflineAuthCredentials(
  identifier: string,
  secret: string
): Promise<{ user: StaffUser; token?: string | null } | null> {
  try {
    const profiles = readAllOfflineAuthProfiles();
    if (profiles.length === 0) return null;

    const rawTrimmed = (identifier || '').trim();
    const cleanId = toAsciiDigitsClient(rawTrimmed).toLowerCase();
    const cleanPhoneId = normalizeBdPhoneClient(rawTrimmed);
    if (!cleanId && !cleanPhoneId) return null;

    const matchingProfiles = profiles.filter((profile) => {
      if (!profile?.user || !profile.salt || !profile.verifier) return false;
      const userPhone = toAsciiDigitsClient((profile.user.phone || '').trim()).toLowerCase();
      const normUserPhone = normalizeBdPhoneClient(profile.user.phone);
      const userEmail = (profile.user.email || '').trim().toLowerCase();

      return Boolean(
        (userPhone && userPhone === cleanId) ||
          (normUserPhone && cleanPhoneId && normUserPhone === cleanPhoneId) ||
          (userEmail && userEmail === cleanId)
      );
    });

    for (const profile of matchingProfiles) {
      const candidateHash = await hashSaltedSecret(profile.salt, secret || '');
      if (candidateHash === profile.verifier) {
        if (profile.storeSuspended) {
          const err = new Error(
            profile.suspendReason || 'আপনার দোকানের অ্যাকাউন্টটি স্থগিত রয়েছে। সাপোর্টে যোগাযোগ করুন।'
          );
          (err as any).code = 'ACCOUNT_SUSPENDED';
          throw err;
        }
        if (profile.user.status === 'suspended' || profile.user.status === 'inactive') {
          const err = new Error(
            profile.suspendReason || 'আপনার অ্যাকাউন্টটি স্থগিত রয়েছে। সাপোর্টে যোগাযোগ করুন।'
          );
          (err as any).code = 'USER_SUSPENDED';
          throw err;
        }
        return { user: profile.user, token: profile.token };
      }
    }

    return null;
  } catch (err: any) {
    if (err?.code === 'USER_SUSPENDED' || err?.code === 'ACCOUNT_SUSPENDED') {
      throw err;
    }
    return null;
  }
}
