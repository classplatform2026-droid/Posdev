import { Sale, Product, Customer } from '../types';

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

const OFFLINE_QUEUE_KEY = 'shoppos_offline_sales_queue';
const CACHED_PRODUCTS_KEY = 'shoppos_cached_products';

export function getOfflineSalesQueue(): QueuedOfflineSale[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as QueuedOfflineSale[];
  } catch {
    return [];
  }
}

export function saveOfflineSalesQueue(queue: QueuedOfflineSale[]) {
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
    window.dispatchEvent(new CustomEvent('shoppos:offline_queue_changed', { detail: { count: queue.length } }));
  } catch (e) {
    console.warn('[OfflineQueue] Failed to save queue to localStorage:', e);
  }
}

export function generateOfflineInvoiceNo(): string {
  const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  return `OFF-${dateStr}-${randomSuffix}`;
}

/**
 * Queue a sale while offline.
 * Automatically generates an offline invoice, decrements local cached product stock,
 * and returns a standard Sale object for instant invoice printing.
 */
export function queueOfflineSale(payload: {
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
  const offlineId = `off_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const invoiceNo = generateOfflineInvoiceNo();
  const createdAt = new Date().toISOString();

  const queuedSale: QueuedOfflineSale = {
    offlineId,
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

  // 1. Add to offline sales queue
  const queue = getOfflineSalesQueue();
  queue.push(queuedSale);
  saveOfflineSalesQueue(queue);

  // 2. Decrement local product stock so inventory is visually updated right away
  try {
    const rawProducts = localStorage.getItem(CACHED_PRODUCTS_KEY);
    if (rawProducts) {
      const cachedProducts: Product[] = JSON.parse(rawProducts);
      const updatedProducts = cachedProducts.map((p) => {
        const itemSold = payload.items.find((i) => i.productId === p.id);
        if (itemSold) {
          return { ...p, stock: Math.max(0, p.stock - itemSold.quantity) };
        }
        return p;
      });
      localStorage.setItem(CACHED_PRODUCTS_KEY, JSON.stringify(updatedProducts));
      window.dispatchEvent(new CustomEvent('shoppos:cached_products_updated', { detail: updatedProducts }));
    }
  } catch {}

  // 3. Return a full Sale object so receipt modal displays properly
  return {
    id: offlineId,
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

export function removeSyncedOfflineSales(syncedOfflineIds: string[]) {
  if (!syncedOfflineIds || syncedOfflineIds.length === 0) return;
  const current = getOfflineSalesQueue();
  const idSet = new Set(syncedOfflineIds);
  const remaining = current.filter((s) => !idSet.has(s.offlineId));
  saveOfflineSalesQueue(remaining);
}

export function getOfflineQueueCount(): number {
  return getOfflineSalesQueue().length;
}

export function cacheProductsLocally(products: Product[]) {
  try {
    localStorage.setItem(CACHED_PRODUCTS_KEY, JSON.stringify(products));
  } catch {}
}

export function getLocallyCachedProducts(): Product[] | null {
  try {
    const raw = localStorage.getItem(CACHED_PRODUCTS_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function cacheCategoriesLocally(categories: string[]) {
  try {
    localStorage.setItem('shoppos_cached_categories', JSON.stringify(categories));
  } catch {}
}

export function getLocallyCachedCategories(): string[] | null {
  try {
    const raw = localStorage.getItem('shoppos_cached_categories');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function cacheStoreInfoLocally(store: any) {
  try {
    localStorage.setItem('shoppos_cached_store_info', JSON.stringify(store));
  } catch {}
}

export function getLocallyCachedStoreInfo(): any | null {
  try {
    const raw = localStorage.getItem('shoppos_cached_store_info');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function cacheSalesLocally(sales: Sale[]) {
  try {
    const sliced = sales.slice(0, 200);
    localStorage.setItem('shoppos_cached_sales', JSON.stringify(sliced));
  } catch {}
}

export function getLocallyCachedSales(): Sale[] | null {
  try {
    const raw = localStorage.getItem('shoppos_cached_sales');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function cacheCustomersLocally(customers: Customer[]) {
  try {
    localStorage.setItem('shoppos_cached_customers', JSON.stringify(customers));
  } catch {}
}

export function getLocallyCachedCustomers(): Customer[] | null {
  try {
    const raw = localStorage.getItem('shoppos_cached_customers');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

