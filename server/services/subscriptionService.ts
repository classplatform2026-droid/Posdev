import {
  StoreRepo,
  ProductsRepo,
  CustomersRepo,
  SalesRepo,
  AuditRepo,
  NoticesRepo,
  type StoreDoc,
  type StoreSubscription,
} from '../db.ts';
import { cache } from '../cache.ts';
import { emitSubscriptionUpdated, emitSubscriptionExpired, emitAdminNotice } from '../socket.ts';

export type FeatureKey =
  | 'pos_register'
  | 'receipt_printing'
  | 'long_term_summary'
  | 'barcode_printing'
  | 'profit_analytics'
  | 'priority_support';

export interface PlanDefinition {
  planId: 'plan_free' | 'plan_standard';
  name: 'Free' | 'Standard';
  price: number;
  currency: string;
  billingPeriod: 'month';
  popular: boolean;
  limits: {
    products: number;
    customers: number;
    monthlySales: number; // -1 means unlimited
    retentionDays: number;
    staff: number;
  };
  features: Record<FeatureKey, boolean>;
  featureList: Array<{
    key: string;
    label: string;
    included: boolean;
  }>;
}

export const PLAN_CATALOG: Record<'plan_free' | 'plan_standard', PlanDefinition> = {
  plan_free: {
    planId: 'plan_free',
    name: 'Free',
    price: 0,
    currency: '৳',
    billingPeriod: 'month',
    popular: false,
    limits: {
      products: 120,
      customers: 30,
      monthlySales: 360,
      retentionDays: 60,
      staff: 10,
    },
    features: {
      pos_register: true,
      receipt_printing: true,
      long_term_summary: true,
      barcode_printing: false,
      profit_analytics: false,
      priority_support: false,
    },
    featureList: [
      { key: 'pos_register', label: 'Full POS Register', included: true },
      { key: 'products_limit', label: 'Maximum 120 Products & Inventory', included: true },
      { key: 'monthly_sales_limit', label: 'Maximum 360 Sales Transactions per month', included: true },
      { key: 'retention_days', label: '60 Days Detailed Sales History', included: true },
      { key: 'long_term_summary', label: 'Long-term Sales Summary', included: true },
      { key: 'customers_limit', label: 'Maximum 30 Customers (Due & Khata)', included: true },
      { key: 'receipt_printing', label: 'Receipt Printing', included: true },
      { key: 'barcode_printing', label: 'Barcode Printing', included: false },
      { key: 'profit_analytics', label: 'Profit Analytics', included: false },
      { key: 'priority_support', label: 'Priority Support', included: false },
    ],
  },
  plan_standard: {
    planId: 'plan_standard',
    name: 'Standard',
    price: 399,
    currency: '৳',
    billingPeriod: 'month',
    popular: true,
    limits: {
      products: 500,
      customers: 300,
      monthlySales: -1,
      retentionDays: 150,
      staff: 15,
    },
    features: {
      pos_register: true,
      receipt_printing: true,
      long_term_summary: true,
      barcode_printing: true,
      profit_analytics: true,
      priority_support: true,
    },
    featureList: [
      { key: 'pos_register', label: 'Full POS Register', included: true },
      { key: 'products_limit', label: 'Maximum 500 Products & Inventory', included: true },
      { key: 'monthly_sales_limit', label: 'Unlimited Sales Transactions', included: true },
      { key: 'retention_days', label: '150 Days Detailed Sales History', included: true },
      { key: 'long_term_summary', label: 'Long-term Sales Summary', included: true },
      { key: 'customers_limit', label: 'Maximum 300 Customers (Due & Khata)', included: true },
      { key: 'receipt_printing', label: 'Receipt Printing', included: true },
      { key: 'barcode_printing', label: 'Barcode Printing', included: true },
      { key: 'profit_analytics', label: 'Profit Analytics', included: true },
      { key: 'priority_support', label: 'Priority Support', included: true },
    ],
  },
};

export function validateTimezone(tz?: string): string {
  const candidate = (tz || '').trim() || 'Asia/Dhaka';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return candidate;
  } catch {
    return 'Asia/Dhaka';
  }
}

export function getDatePartsInTimezone(input?: Date | string | null, timeZone?: string) {
  const tz = validateTimezone(timeZone);
  const date = !input ? new Date() : typeof input === 'string' ? new Date(input) : input;
  const validDate = !(date instanceof Date) || isNaN(date.getTime()) ? new Date() : date;

  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(validDate);
  const year = Number(parts.find((p) => p.type === 'year')?.value || validDate.getUTCFullYear());
  const monthNum = Number(parts.find((p) => p.type === 'month')?.value || validDate.getUTCMonth() + 1);
  const dayNum = Number(parts.find((p) => p.type === 'day')?.value || validDate.getUTCDate());

  const month = String(monthNum).padStart(2, '0');
  const day = String(dayNum).padStart(2, '0');

  return {
    timezone: tz,
    year,
    month: monthNum,
    day: dayNum,
    dailyKey: `${year}-${month}-${day}`,
    monthlyKey: `${year}-${month}`,
    yearlyKey: `${year}`,
  };
}

export function getMonthRangeInTimezone(timeZone?: string, refDate?: Date | string) {
  const parts = getDatePartsInTimezone(refDate || new Date(), timeZone);
  return {
    timezone: parts.timezone,
    monthlyKey: parts.monthlyKey,
    year: parts.year,
    month: parts.month,
  };
}

export function getPlanDefinition(planOrId?: string): PlanDefinition {
  const val = (planOrId || '').toLowerCase();
  if (val === 'plan_standard' || val === 'standard') {
    return PLAN_CATALOG.plan_standard;
  }
  return PLAN_CATALOG.plan_free;
}

export interface UsageMetric {
  used: number;
  limit: number;
  remaining: number;
  percentage: number;
  atLimit: boolean;
  unlimited: boolean;
  rule: string;
}

export interface SubscriptionSnapshot {
  shopId: string;
  storeId: string;
  planId: 'plan_free' | 'plan_standard';
  planName: 'Free' | 'Standard';
  price: number;
  currency: string;
  subscriptionStatus: 'active' | 'expired' | 'suspended' | 'pending' | 'cancelled';
  status: 'active' | 'expired' | 'suspended' | 'pending' | 'cancelled';
  startDate: string;
  expiryDate: string | null;
  daysRemaining: number | null;
  isExpiringSoon: boolean;
  paymentStatus: 'free' | 'pending' | 'approved' | 'rejected';
  transactionReference: string | null;
  createdAt: string;
  updatedAt: string;
  timezone: string;
  currentMonthKey: string;
  retentionDays: number;
  downgradedAt?: string;
  downgradedFrom?: string;
  features: Record<FeatureKey, boolean>;
  usage: {
    products: UsageMetric;
    customers: UsageMetric;
    monthlySales: UsageMetric;
  };
  plans: PlanDefinition[];
}

export async function resolveAndSyncStoreSubscription(
  store: StoreDoc,
  options: { persistDowngrade?: boolean } = {}
): Promise<{ store: StoreDoc; planDef: PlanDefinition; downgradedNow: boolean }> {
  const sub = store.subscription;
  const now = new Date();
  const nowIso = now.toISOString();

  if (store.status === 'suspended') {
    const planDef = getPlanDefinition(sub?.planId || sub?.plan);
    return { store, planDef, downgradedNow: false };
  }

  const rawPlan = (sub?.plan || '').toLowerCase();
  const rawPlanId = (sub?.planId || '').toLowerCase();
  const isClaimedStandard = rawPlan === 'standard' || rawPlanId === 'plan_standard';
  const expiryMs = sub?.expiryDate ? new Date(sub.expiryDate).getTime() : 0;
  const isExpiredStatus = sub?.status === 'expired' || sub?.status === 'cancelled';
  const isExpiredTime = Boolean(isClaimedStandard && expiryMs > 0 && expiryMs <= now.getTime());

  // Standard expired -> automatically downgrade cleanly to Free without deleting data
  if (isClaimedStandard && (isExpiredStatus || isExpiredTime)) {
    const downgradedSub: StoreSubscription = {
      ...(sub || ({} as StoreSubscription)),
      plan: 'Free',
      planId: 'plan_free',
      status: 'active',
      subscriptionStatus: 'expired',
      billingCycle: 'monthly',
      amount: 0,
      customLimits: false,
      staffLimit: PLAN_CATALOG.plan_free.limits.staff,
      productLimit: PLAN_CATALOG.plan_free.limits.products,
      customerLimit: PLAN_CATALOG.plan_free.limits.customers,
      monthlySalesLimit: PLAN_CATALOG.plan_free.limits.monthlySales,
      retentionDays: PLAN_CATALOG.plan_free.limits.retentionDays,
      paymentStatus: 'free',
      downgradedAt: nowIso,
      downgradedFrom: 'Standard',
      updatedAt: nowIso,
      createdAt: sub?.createdAt || store.createdAt || nowIso,
    };

    if (options.persistDowngrade !== false) {
      const updated = await StoreRepo.updateStore(store._id, { subscription: downgradedSub });
      await AuditRepo.log({
        storeId: store._id,
        userId: 'system_subscription_cron',
        userName: 'Subscription Engine',
        action: 'SUBSCRIPTION_AUTO_DOWNGRADED',
        targetStoreId: store._id,
        previousValue: { plan: 'Standard', expiryDate: sub?.expiryDate },
        newValue: { plan: 'Free', retentionDays: 60, productLimit: 120, customerLimit: 30, monthlySalesLimit: 360 },
        details: `Standard subscription expired for "${store.name}". Automatically downgraded to Free plan while preserving all existing shop data.`,
      });

      try {
        const notice = await NoticesRepo.create({
          targetStoreId: store._id,
          targetStoreName: store.name,
          title: 'Standard Plan Expired — Switched to Free Plan',
          message:
            'Your Standard subscription has expired and your shop has been switched to the Free Plan (120 products, 30 customers, 360 sales/month, 60 days history). All existing data is preserved. Upgrade anytime to unlock Standard features.',
          priority: 'warning',
          senderId: 'system_subscription_cron',
          senderName: 'ShopPOS Billing',
        });
        emitAdminNotice(store._id, notice);
        emitSubscriptionExpired(store._id);
      } catch {
        // Non-blocking notification
      }

      return {
        store: updated || { ...store, subscription: downgradedSub },
        planDef: PLAN_CATALOG.plan_free,
        downgradedNow: true,
      };
    }

    return {
      store: { ...store, subscription: downgradedSub },
      planDef: PLAN_CATALOG.plan_free,
      downgradedNow: true,
    };
  }

  // Active Standard
  if (isClaimedStandard && !isExpiredStatus) {
    // Check pre-expiry warning (within 7 days)
    if (expiryMs > now.getTime()) {
      const daysLeft = Math.ceil((expiryMs - now.getTime()) / 86400000);
      if (daysLeft <= 7 && sub?.expiryWarningSentFor !== sub?.expiryDate && options.persistDowngrade !== false) {
        try {
          await StoreRepo.updateStore(store._id, {
            subscription: { ...sub!, expiryWarningSentFor: sub!.expiryDate, updatedAt: nowIso },
          });
          const notice = await NoticesRepo.create({
            targetStoreId: store._id,
            targetStoreName: store.name,
            title: `Standard Plan Expiring in ${daysLeft} Day(s)`,
            message: `Your Standard subscription expires on ${new Date(sub!.expiryDate).toLocaleDateString('en-US', {
              month: 'short',
              day: '2-digit',
              year: 'numeric',
            })}. Renew for ৳399/month to keep unlimited sales, Barcode Printing, Profit Analytics, and 150-day history.`,
            priority: 'warning',
            senderId: 'system_subscription_cron',
            senderName: 'ShopPOS Billing',
          });
          emitAdminNotice(store._id, notice);
        } catch {
          // Non-blocking
        }
      }
    }
    return { store, planDef: PLAN_CATALOG.plan_standard, downgradedNow: false };
  }

  // Legacy/Trial/Starter/Free -> normalized Free
  const needsNormalization =
    !sub?.customLimits &&
    (rawPlan !== 'free' ||
      rawPlanId !== 'plan_free' ||
      sub?.productLimit !== PLAN_CATALOG.plan_free.limits.products ||
      sub?.customerLimit !== PLAN_CATALOG.plan_free.limits.customers ||
      sub?.monthlySalesLimit !== PLAN_CATALOG.plan_free.limits.monthlySales ||
      sub?.retentionDays !== PLAN_CATALOG.plan_free.limits.retentionDays);

  if (needsNormalization && options.persistDowngrade !== false) {
    const normalizedFreeSub: StoreSubscription = {
      ...(sub || ({} as StoreSubscription)),
      plan: 'Free',
      planId: 'plan_free',
      status: 'active',
      subscriptionStatus: sub?.subscriptionStatus || (sub?.status === 'expired' ? 'expired' : 'active'),
      startDate: sub?.startDate || store.createdAt || nowIso,
      expiryDate: sub?.expiryDate || new Date(Date.now() + 3650 * 86400000).toISOString(),
      billingCycle: 'monthly',
      amount: 0,
      staffLimit: PLAN_CATALOG.plan_free.limits.staff,
      productLimit: PLAN_CATALOG.plan_free.limits.products,
      customerLimit: PLAN_CATALOG.plan_free.limits.customers,
      monthlySalesLimit: PLAN_CATALOG.plan_free.limits.monthlySales,
      retentionDays: PLAN_CATALOG.plan_free.limits.retentionDays,
      paymentStatus: sub?.paymentStatus === 'pending' ? 'pending' : 'free',
      createdAt: sub?.createdAt || store.createdAt || nowIso,
      updatedAt: nowIso,
    };
    const updated = await StoreRepo.updateStore(store._id, { subscription: normalizedFreeSub });
    return {
      store: updated || { ...store, subscription: normalizedFreeSub },
      planDef: PLAN_CATALOG.plan_free,
      downgradedNow: false,
    };
  }

  return { store, planDef: PLAN_CATALOG.plan_free, downgradedNow: false };
}

function buildUsageMetric(used: number, limit: number, rule: string): UsageMetric {
  if (limit === -1) {
    return {
      used,
      limit: -1,
      remaining: -1,
      percentage: 0,
      atLimit: false,
      unlimited: true,
      rule,
    };
  }
  const remaining = Math.max(0, limit - used);
  const percentage = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100;
  return {
    used,
    limit,
    remaining,
    percentage,
    atLimit: used >= limit,
    unlimited: false,
    rule,
  };
}

export async function getMonthlyCompletedSalesCount(
  storeId: string,
  timeZone?: string,
  refDate?: Date | string
): Promise<{ count: number; monthKey: string; timezone: string }> {
  const { monthlyKey, timezone, year, month } = getMonthRangeInTimezone(timeZone, refDate);
  const count = await cache.getOrSet(
    `sales:month_count:${storeId}:${monthlyKey}`,
    async () => {
      // Pad UTC boundaries by +-24h so any IANA timezone offset falls cleanly inside the projected scan
      const windowStartIso = new Date(Date.UTC(year, month - 1, 1) - 86400000).toISOString();
      const windowEndIso = new Date(Date.UTC(year, month, 1) + 86400000).toISOString();
      const salesInWindow = await SalesRepo.getCompletedSalesInWindow(storeId, windowStartIso, windowEndIso);
      return salesInWindow.filter((sale) => getDatePartsInTimezone(sale.createdAt, timezone).monthlyKey === monthlyKey).length;
    },
    60000
  );
  return { count, monthKey: monthlyKey, timezone };
}

export async function getSubscriptionSnapshot(storeId: string): Promise<SubscriptionSnapshot> {
  return cache.getOrSet(`subscription:${storeId}`, async () => {
    const rawStore = await StoreRepo.getStore(storeId);
    if (!rawStore) {
      throw new Error('Store not found.');
    }

    const { store, planDef } = await resolveAndSyncStoreSubscription(rawStore, { persistDowngrade: true });
    const sub = store.subscription;
    const tz = validateTimezone(store.timezone);

    const [products, customers, monthlySalesResult] = await Promise.all([
      ProductsRepo.getAll(storeId),
      CustomersRepo.getAll(storeId),
      getMonthlyCompletedSalesCount(storeId, tz),
    ]);

    // Consistent rules:
    // 1. Products limit counts active (non-archived) products in catalog.
    // 2. Customer limit counts active (non-archived) customers in Due & Khata book.
    // 3. Monthly sales counts completed (non-cancelled, non-refunded) transactions in the store's configured calendar month & timezone.
    const activeProductsCount = products.filter((p) => !p.isArchived).length;
    const activeCustomersCount = customers.filter((c) => !c.isArchived).length;
    const monthlySalesCount = monthlySalesResult.count;

    const isStandard = planDef.planId === 'plan_standard';
    const expiryIso = isStandard && sub?.expiryDate ? sub.expiryDate : null;
    const daysRemaining =
      expiryIso && new Date(expiryIso).getTime() > Date.now()
        ? Math.max(0, Math.ceil((new Date(expiryIso).getTime() - Date.now()) / 86400000))
        : expiryIso
        ? 0
        : null;

    const effectiveStatus: SubscriptionSnapshot['subscriptionStatus'] =
      store.status === 'suspended'
        ? 'suspended'
        : isStandard
        ? 'active'
        : sub?.subscriptionStatus === 'expired'
        ? 'expired'
        : 'active';

    return {
      shopId: store._id,
      storeId: store._id,
      planId: planDef.planId,
      planName: planDef.name,
      price: planDef.price,
      currency: planDef.currency,
      subscriptionStatus: effectiveStatus,
      status: effectiveStatus,
      startDate: sub?.startDate || store.createdAt || new Date().toISOString(),
      expiryDate: expiryIso,
      daysRemaining,
      isExpiringSoon: Boolean(isStandard && daysRemaining !== null && daysRemaining <= 7 && daysRemaining > 0),
      paymentStatus: (sub?.paymentStatus as any) || (isStandard ? 'approved' : 'free'),
      transactionReference: sub?.transactionReference || sub?.lastPaymentId || null,
      createdAt: sub?.createdAt || store.createdAt || new Date().toISOString(),
      updatedAt: sub?.updatedAt || store.updatedAt || new Date().toISOString(),
      timezone: tz,
      currentMonthKey: monthlySalesResult.monthKey,
      retentionDays:
        sub?.customLimits && sub?.retentionDays !== undefined
          ? sub.retentionDays
          : planDef.limits.retentionDays,
      downgradedAt: sub?.downgradedAt,
      downgradedFrom: sub?.downgradedFrom,
      features: { ...planDef.features },
      usage: {
        products: buildUsageMetric(
          activeProductsCount,
          sub?.customLimits && sub?.productLimit !== undefined ? sub.productLimit : planDef.limits.products,
          'active_non_archived'
        ),
        customers: buildUsageMetric(
          activeCustomersCount,
          sub?.customLimits && sub?.customerLimit !== undefined ? sub.customerLimit : planDef.limits.customers,
          'active_non_archived'
        ),
        monthlySales: buildUsageMetric(
          monthlySalesCount,
          sub?.customLimits && sub?.monthlySalesLimit !== undefined ? sub.monthlySalesLimit : planDef.limits.monthlySales,
          'completed_sales_in_store_month'
        ),
      },
      plans: [PLAN_CATALOG.plan_free, PLAN_CATALOG.plan_standard],
    };
  }, 30000);
}

export interface LimitCheckResult {
  allowed: boolean;
  code?: 'PLAN_LIMIT_REACHED';
  resource: 'products' | 'customers' | 'monthlySales';
  used: number;
  limit: number;
  remaining: number;
  planId: 'plan_free' | 'plan_standard';
  planName: 'Free' | 'Standard';
  message?: string;
}

export async function assertLimitAvailable(
  storeId: string,
  resource: 'products' | 'customers' | 'monthlySales',
  refDate?: Date | string
): Promise<LimitCheckResult> {
  const snapshot = await getSubscriptionSnapshot(storeId);
  let metric = snapshot.usage[resource];

  // If checking monthly sales for a historical/offline date, count within that sale's calendar month
  if (resource === 'monthlySales' && refDate && !metric.unlimited) {
    const customMonth = await getMonthlyCompletedSalesCount(storeId, snapshot.timezone, refDate);
    metric = buildUsageMetric(customMonth.count, metric.limit, 'completed_sales_in_store_month');
  }

  if (metric.unlimited || metric.used < metric.limit) {
    return {
      allowed: true,
      resource,
      used: metric.used,
      limit: metric.limit,
      remaining: metric.remaining,
      planId: snapshot.planId,
      planName: snapshot.planName,
    };
  }

  const labelMap = {
    products: { noun: 'products', upgradeMax: '500 active products' },
    customers: { noun: 'customers', upgradeMax: '300 customers' },
    monthlySales: { noun: 'monthly sales transactions', upgradeMax: 'unlimited monthly sales' },
  };
  const meta = labelMap[resource];

  return {
    allowed: false,
    code: 'PLAN_LIMIT_REACHED',
    resource,
    used: metric.used,
    limit: metric.limit,
    remaining: 0,
    planId: snapshot.planId,
    planName: snapshot.planName,
    message:
      snapshot.planId === 'plan_free'
        ? `Free plan limit reached: ${metric.used}/${metric.limit} ${meta.noun} used. Upgrade to Standard (৳399/month) for ${meta.upgradeMax}.`
        : `Standard plan limit reached: ${metric.used}/${metric.limit} ${meta.noun} used.`,
  };
}

export async function checkFeatureAccess(
  storeId: string,
  featureKey: FeatureKey
): Promise<{
  allowed: boolean;
  planId: 'plan_free' | 'plan_standard';
  planName: 'Free' | 'Standard';
  requiredPlan: 'Standard';
  message?: string;
}> {
  const snapshot = await getSubscriptionSnapshot(storeId);
  const allowed = Boolean(snapshot.features[featureKey]);
  if (allowed) {
    return {
      allowed: true,
      planId: snapshot.planId,
      planName: snapshot.planName,
      requiredPlan: 'Standard',
    };
  }
  const readableMap: Record<FeatureKey, string> = {
    pos_register: 'Full POS Register',
    receipt_printing: 'Receipt Printing',
    long_term_summary: 'Long-term Sales Summary',
    barcode_printing: 'Barcode Printing',
    profit_analytics: 'Profit Analytics',
    priority_support: 'Priority Support',
  };
  return {
    allowed: false,
    planId: snapshot.planId,
    planName: snapshot.planName,
    requiredPlan: 'Standard',
    message: `${readableMap[featureKey]} is a Standard Plan feature (৳399/month). Upgrade your plan to unlock it.`,
  };
}

export async function activateStandardSubscription(
  storeId: string,
  opts: {
    months?: number;
    paymentId?: string;
    transactionReference?: string;
    actor?: { id: string; name: string };
  } = {}
): Promise<StoreDoc | null> {
  const store = await StoreRepo.getStore(storeId);
  if (!store) return null;

  const months = Math.max(1, Math.min(24, Number(opts.months) || 1));
  const updated = await StoreRepo.approvePayment(
    storeId,
    opts.paymentId || opts.transactionReference || `std_${Date.now()}`,
    months,
    opts.transactionReference
  );

  if (updated) {
    await AuditRepo.log({
      storeId,
      adminId: opts.actor?.id || 'subscription_service',
      userId: opts.actor?.id || 'subscription_service',
      userName: opts.actor?.name || 'Subscription Service',
      action: 'SUBSCRIPTION_UPGRADED_STANDARD',
      targetStoreId: storeId,
      previousValue: { plan: store.subscription?.plan || 'Free' },
      newValue: {
        plan: 'Standard',
        planId: 'plan_standard',
        months,
        expiryDate: updated.subscription?.expiryDate,
        transactionReference: opts.transactionReference || opts.paymentId,
      },
      details: `Upgraded "${store.name}" to Standard Plan for ${months} month(s). All existing products, customers, sales, and summaries preserved.`,
    });

    cache.invalidateStores(storeId);
    emitSubscriptionUpdated(storeId, updated.subscription);
  }
  return updated;
}

export async function processAllExpiredSubscriptions(): Promise<{ checked: number; downgraded: string[] }> {
  const stores = await StoreRepo.getAllStores();
  const downgraded: string[] = [];
  for (const store of stores) {
    const res = await resolveAndSyncStoreSubscription(store, { persistDowngrade: true });
    if (res.downgradedNow) {
      downgraded.push(store._id);
    }
  }
  return { checked: stores.length, downgraded };
}
