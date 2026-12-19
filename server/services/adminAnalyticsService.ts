import {
  StoreRepo,
  UsersRepo,
  PaymentsRepo,
  SalesRepo,
  PlansRepo,
  type StoreDoc,
  type PaymentDoc,
  type SaleDoc,
} from '../db.ts';

export type AnalyticsSalesRange = '30d' | 'month' | 'all';

export interface AdminAnalyticsOptions {
  months?: number;
  salesRange?: AnalyticsSalesRange;
  inactiveDays?: number;
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function getDhakaMonthKey(dateInput?: string | Date | number): string | null {
  try {
    const dt = dateInput ? new Date(dateInput) : new Date();
    if (isNaN(dt.getTime())) return null;
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
    })
      .format(dt)
      .slice(0, 7);
  } catch {
    return null;
  }
}

function getRecentDhakaMonthKeys(count: number, nowMs: number): Array<{ key: string; label: string }> {
  const curKey = getDhakaMonthKey(nowMs) || '2026-01';
  const [yStr, mStr] = curKey.split('-');
  let y = Number(yStr) || new Date(nowMs).getFullYear();
  let m = Number(mStr) || 1; // 1..12

  const list: Array<{ key: string; label: string }> = [];
  for (let i = 0; i < count; i++) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    const shortYear = String(y).slice(-2);
    list.unshift({
      key,
      label: `${MONTH_LABELS[Math.max(0, Math.min(11, m - 1))]} '${shortYear}`,
    });
    m -= 1;
    if (m <= 0) {
      m = 12;
      y -= 1;
    }
  }
  return list;
}

function toWhatsappDigits(rawPhone?: string): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('880') && digits.length >= 13) return digits;
  if (digits.startsWith('01') && digits.length === 11) return `88${digits}`;
  if (digits.startsWith('1') && digits.length === 10) return `880${digits}`;
  return digits;
}

function buildInactiveWhatsappUrl(params: {
  phone?: string;
  ownerName?: string;
  shopName: string;
  daysInactive: number | null;
  neverLoggedIn: boolean;
}): string {
  const waDigits = toWhatsappDigits(params.phone);
  if (!waDigits) return '';
  const greeting = params.ownerName || params.shopName;
  const msg = params.neverLoggedIn
    ? `আসসালামু আলাইকুম ${greeting},\nআপনার "${params.shopName}" দোকানের ShopPOS অ্যাকাউন্টটি চালু আছে, কিন্তু এখনো লগইন করা হয়নি। সেটআপ বা ব্যবহারে কোনো সহায়তা লাগলে আমাদের জানান!`
    : `আসসালামু আলাইকুম ${greeting},\nআমরা লক্ষ্য করেছি গত ${params.daysInactive ?? 0} দিন ধরে "${params.shopName}" দোকানের ShopPOS অ্যাকাউন্টে লগইন করা হয়নি। কোনো সমস্যা বা সহায়তা প্রয়োজন হলে আমাদের রিপ্লাই দিন।`;
  return `https://wa.me/${waDigits}?text=${encodeURIComponent(msg)}`;
}

function buildChurnWhatsappUrl(params: {
  phone?: string;
  ownerName?: string;
  shopName: string;
  reason: 'expired' | 'downgraded' | 'suspended' | 'expiring_soon';
  daysRemaining?: number | null;
}): string {
  const waDigits = toWhatsappDigits(params.phone);
  if (!waDigits) return '';
  const greeting = params.ownerName || params.shopName;
  let msg = `আসসালামু আলাইকুম ${greeting},\nআপনার "${params.shopName}" দোকানের ShopPOS অ্যাকাউন্ট সম্পর্কে যোগাযোগ করছি। কোনো সহায়তা লাগলে জানান।`;
  if (params.reason === 'expired') {
    msg = `আসসালামু আলাইকুম ${greeting},\nআপনার "${params.shopName}" দোকানের ShopPOS সাবস্ক্রিপশনের মেয়াদ শেষ হয়ে গেছে। নিরবচ্ছিন্ন POS ও লাভ-ক্ষতির হিসাব চালু রাখতে রিনিউ করতে পারেন।`;
  } else if (params.reason === 'expiring_soon') {
    msg = `আসসালামু আলাইকুম ${greeting},\nআপনার "${params.shopName}" দোকানের ShopPOS সাবস্ক্রিপশনের মেয়াদ আর ${Math.max(1, params.daysRemaining ?? 1)} দিন বাকি আছে। সময়মতো রিনিউ করতে চাইলে রিপ্লাই দিন।`;
  } else if (params.reason === 'downgraded') {
    msg = `আসসালামু আলাইকুম ${greeting},\nআপনার "${params.shopName}" দোকানটি বর্তমানে Free প্ল্যানে আছে। আনলিমিটেড বিক্রি ও লাভ-ক্ষতি বিশ্লেষণ আবার চালু করতে Standard প্ল্যানে ফিরে আসতে পারেন।`;
  }
  return `https://wa.me/${waDigits}?text=${encodeURIComponent(msg)}`;
}

function classifyStoreSubscription(
  store: StoreDoc,
  nowMs: number
): {
  health: 'healthy' | 'expiring_soon' | 'expired' | 'free';
  isPaid: boolean;
  daysRemaining: number | null;
} {
  const sub = store?.subscription || ({} as StoreDoc['subscription']);
  const planLower = String(sub.plan || 'Free').toLowerCase();
  const isPaidPlan = planLower !== 'free';
  const subStatus = String(sub.subscriptionStatus || sub.status || 'active').toLowerCase();
  const expiryMs = sub.expiryDate ? new Date(sub.expiryDate).getTime() : 0;
  const hasValidExpiry = !isNaN(expiryMs) && expiryMs > 0;

  if (subStatus === 'expired' || subStatus === 'cancelled' || (hasValidExpiry && expiryMs <= nowMs)) {
    const days = hasValidExpiry ? Math.ceil((expiryMs - nowMs) / 86400000) : 0;
    return {
      health: 'expired',
      isPaid: isPaidPlan,
      daysRemaining: days <= 0 ? days : 0,
    };
  }

  if (isPaidPlan) {
    if (hasValidExpiry) {
      const days = Math.ceil((expiryMs - nowMs) / 86400000);
      return {
        health: days <= 7 ? 'expiring_soon' : 'healthy',
        isPaid: true,
        daysRemaining: days,
      };
    }
    return {
      health: 'healthy',
      isPaid: true,
      daysRemaining: null,
    };
  }

  return {
    health: 'free',
    isPaid: false,
    daysRemaining: null,
  };
}

function getNormalizedMonthlyAmount(store: StoreDoc, planPriceMap: Map<string, number>): number {
  const sub = store?.subscription;
  if (!sub) return 0;
  const planLower = String(sub.plan || 'Free').toLowerCase();
  if (planLower === 'free') return 0;

  const rawAmount = Number(sub.amount) || 0;
  const cycle = String(sub.billingCycle || 'monthly').toLowerCase();
  if (rawAmount > 0) {
    return cycle === 'yearly' ? rawAmount / 12 : rawAmount;
  }
  return planPriceMap.get(planLower) || 0;
}

function computeNetSaleTotal(sale: SaleDoc): number {
  if (sale.status === 'cancelled' || sale.status === 'refunded') return 0;
  const gross = Number(sale.total) || 0;
  if (sale.status === 'partially_refunded') {
    const refunded = Number(sale.refundedTotal) || 0;
    return Math.max(0, gross - refunded);
  }
  return Math.max(0, gross);
}

export async function getAdminAnalytics(options: AdminAnalyticsOptions = {}) {
  const months = options.months === 12 ? 12 : 6;
  const salesRange: AnalyticsSalesRange =
    options.salesRange === 'month' || options.salesRange === 'all' ? options.salesRange : '30d';
  const inactiveDaysThreshold = Math.min(365, Math.max(1, Math.round(Number(options.inactiveDays) || 7)));

  const nowMs = Date.now();
  const nowMonthKey = getDhakaMonthKey(nowMs) || '';
  const monthBuckets = getRecentDhakaMonthKeys(months, nowMs);
  const monthBucketMap = new Map(
    monthBuckets.map((b) => [
      b.key,
      {
        monthKey: b.key,
        label: b.label,
        collectedRevenue: 0,
        paymentsCount: 0,
        newShops: 0,
        churnedShops: 0,
      },
    ])
  );

  const [stores, approvedPayments, allPlans] = await Promise.all([
    StoreRepo.getAllStores(),
    PaymentsRepo.getAll({ status: 'approved' }),
    PlansRepo.getAll().catch(() => []),
  ]);

  const planPriceMap = new Map<string, number>();
  for (const plan of allPlans) {
    const key = String(plan.name || '').toLowerCase();
    if (key) {
      planPriceMap.set(key, Number(plan.price) || 0);
    }
  }
  if (!planPriceMap.has('standard')) {
    planPriceMap.set('standard', 399);
  }

  // Fetch users and sales for each store in parallel
  const storeUserLists = await Promise.all(
    stores.map((st) => UsersRepo.getAll(st._id).catch(() => []))
  );
  const storeSaleLists = await Promise.all(
    stores.map((st) => SalesRepo.getAll(st._id).catch(() => []))
  );

  // Payment analytics (monthly series + payment method breakdown + total revenue)
  let totalCollectedRevenue = 0;
  let thisMonthCollectedRevenue = 0;
  let prevMonthCollectedRevenue = 0;
  const prevMonthKey = monthBuckets.length >= 2 ? monthBuckets[monthBuckets.length - 2].key : '';
  const methodMap = new Map<string, { method: string; amount: number; count: number }>();

  const firstApprovedPaymentMonthByStore = new Map<string, string>();
  const sortedApprovedPayments: PaymentDoc[] = [...approvedPayments].sort((a, b) => {
    const aMs = new Date(a.approvedAt || a.submittedAt || 0).getTime() || 0;
    const bMs = new Date(b.approvedAt || b.submittedAt || 0).getTime() || 0;
    return aMs - bMs;
  });

  for (const payment of sortedApprovedPayments) {
    const amount = Number(payment.amount) || 0;
    totalCollectedRevenue += amount;

    const dt = payment.approvedAt || payment.submittedAt;
    const mKey = dt ? getDhakaMonthKey(dt) : null;
    if (mKey) {
      if (payment.storeId && !firstApprovedPaymentMonthByStore.has(payment.storeId)) {
        firstApprovedPaymentMonthByStore.set(payment.storeId, mKey);
      }
      if (mKey === nowMonthKey) {
        thisMonthCollectedRevenue += amount;
      } else if (mKey === prevMonthKey) {
        prevMonthCollectedRevenue += amount;
      }
      const bucket = monthBucketMap.get(mKey);
      if (bucket) {
        bucket.collectedRevenue += amount;
        bucket.paymentsCount += 1;
      }
    }

    const method = String(payment.method || 'Other').trim() || 'Other';
    const existingMethod = methodMap.get(method) || { method, amount: 0, count: 0 };
    existingMethod.amount += amount;
    existingMethod.count += 1;
    methodMap.set(method, existingMethod);
  }

  const revenueByMethod = Array.from(methodMap.values())
    .sort((a, b) => b.amount - a.amount)
    .map((m) => ({
      ...m,
      sharePercent:
        totalCollectedRevenue > 0 ? Math.round((m.amount / totalCollectedRevenue) * 100) : 0,
    }));

  const rangeCollectedRevenue = monthBuckets.reduce(
    (sum, b) => sum + (monthBucketMap.get(b.key)?.collectedRevenue || 0),
    0
  );

  // Per-store aggregation: MRR, Churn, Inactivity, Top Sales
  let currentMrr = 0;
  let paidActiveShops = 0;
  let freeShops = 0;
  let suspendedShops = 0;
  let expiredPaidShops = 0;
  let downgradedShops = 0;
  let expiringSoonShops = 0;
  let churnedPaidLast30d = 0;

  let inactive7dCount = 0;
  let inactive14dCount = 0;
  let inactive30dCount = 0;
  let neverLoggedInCount = 0;
  let active7dCount = 0;

  const thirtyDaysAgoMs = nowMs - 30 * 86400000;
  const salesCutoffMs = salesRange === '30d' ? thirtyDaysAgoMs : 0;

  const inactiveShopsAll: Array<{
    storeId: string;
    name: string;
    branch: string;
    storeType: string;
    ownerName: string;
    phone: string;
    plan: string;
    status: string;
    lastLoginAt: string | null;
    lastSaleAt: string | null;
    daysInactive: number | null;
    daysSinceCreated: number;
    neverLoggedIn: boolean;
    whatsappUrl: string;
    createdAt: string;
  }> = [];

  const atRiskShops: Array<{
    storeId: string;
    name: string;
    ownerName: string;
    phone: string;
    plan: string;
    status: string;
    reason: 'expired' | 'downgraded' | 'suspended' | 'expiring_soon';
    eventDate: string | null;
    daysRemaining: number | null;
    whatsappUrl: string;
  }> = [];

  const topSalesRaw: Array<{
    storeId: string;
    name: string;
    branch: string;
    storeType: string;
    ownerName: string;
    phone: string;
    plan: string;
    status: string;
    ordersCount: number;
    totalSales: number;
    avgOrderValue: number;
    activeDays: number;
    lastSaleAt: string | null;
  }> = [];

  const storeTypeMap = new Map<
    string,
    { storeType: string; shopsCount: number; totalSales: number; ordersCount: number }
  >();

  let platformTotalSales = 0;
  let platformTotalOrders = 0;

  stores.forEach((store, idx) => {
    const users = storeUserLists[idx] || [];
    const sales = storeSaleLists[idx] || [];

    const owner =
      users.find((u) => u._id === store.ownerId) ||
      users.find((u) => u.role === 'Owner') ||
      users[0] ||
      null;
    const ownerName = owner?.name || 'Store Owner';
    const contactPhone = owner?.phone || store.phone || '';
    const planName = String(store.subscription?.plan || 'Free');

    // Creation bucket
    const createdMonthKey = store.createdAt ? getDhakaMonthKey(store.createdAt) : null;
    if (createdMonthKey && monthBucketMap.has(createdMonthKey)) {
      monthBucketMap.get(createdMonthKey)!.newShops += 1;
    }

    // Subscription & Churn classification
    const subInfo = classifyStoreSubscription(store, nowMs);
    const isSuspended = store.status === 'suspended';
    const downgradedAt = store.subscription?.downgradedAt || null;
    const downgradedMs = downgradedAt ? new Date(downgradedAt).getTime() : 0;
    const suspendedMs = store.suspendedAt ? new Date(store.suspendedAt).getTime() : 0;
    const expiryMs = store.subscription?.expiryDate ? new Date(store.subscription.expiryDate).getTime() : 0;

    if (isSuspended) {
      suspendedShops += 1;
      const sMonth = suspendedMs > 0 ? getDhakaMonthKey(suspendedMs) : null;
      if (sMonth && monthBucketMap.has(sMonth)) {
        monthBucketMap.get(sMonth)!.churnedShops += 1;
      }
      atRiskShops.push({
        storeId: store._id,
        name: store.name,
        ownerName,
        phone: contactPhone,
        plan: planName,
        status: store.status,
        reason: 'suspended',
        eventDate: store.suspendedAt || null,
        daysRemaining: null,
        whatsappUrl: buildChurnWhatsappUrl({
          phone: contactPhone,
          ownerName,
          shopName: store.name,
          reason: 'suspended',
        }),
      });
    }

    if (downgradedAt || store.subscription?.downgradedFrom) {
      downgradedShops += 1;
      if (downgradedMs >= thirtyDaysAgoMs) {
        churnedPaidLast30d += 1;
      }
      const dMonth = downgradedMs > 0 ? getDhakaMonthKey(downgradedMs) : null;
      if (dMonth && monthBucketMap.has(dMonth)) {
        monthBucketMap.get(dMonth)!.churnedShops += 1;
      }
      if (!isSuspended && !subInfo.isPaid) {
        atRiskShops.push({
          storeId: store._id,
          name: store.name,
          ownerName,
          phone: contactPhone,
          plan: planName,
          status: store.status,
          reason: 'downgraded',
          eventDate: downgradedAt,
          daysRemaining: null,
          whatsappUrl: buildChurnWhatsappUrl({
            phone: contactPhone,
            ownerName,
            shopName: store.name,
            reason: 'downgraded',
          }),
        });
      }
    }

    if (subInfo.health === 'expired' && subInfo.isPaid) {
      expiredPaidShops += 1;
      if (expiryMs >= thirtyDaysAgoMs || !expiryMs) {
        churnedPaidLast30d += 1;
      }
      const eMonth = expiryMs > 0 ? getDhakaMonthKey(expiryMs) : null;
      if (eMonth && monthBucketMap.has(eMonth) && !isSuspended) {
        monthBucketMap.get(eMonth)!.churnedShops += 1;
      }
      if (!isSuspended) {
        atRiskShops.push({
          storeId: store._id,
          name: store.name,
          ownerName,
          phone: contactPhone,
          plan: planName,
          status: store.status,
          reason: 'expired',
          eventDate: store.subscription?.expiryDate || null,
          daysRemaining: subInfo.daysRemaining,
          whatsappUrl: buildChurnWhatsappUrl({
            phone: contactPhone,
            ownerName,
            shopName: store.name,
            reason: 'expired',
            daysRemaining: subInfo.daysRemaining,
          }),
        });
      }
    } else if (subInfo.isPaid && !isSuspended) {
      paidActiveShops += 1;
      currentMrr += getNormalizedMonthlyAmount(store, planPriceMap);
      if (subInfo.health === 'expiring_soon') {
        expiringSoonShops += 1;
        atRiskShops.push({
          storeId: store._id,
          name: store.name,
          ownerName,
          phone: contactPhone,
          plan: planName,
          status: store.status,
          reason: 'expiring_soon',
          eventDate: store.subscription?.expiryDate || null,
          daysRemaining: subInfo.daysRemaining,
          whatsappUrl: buildChurnWhatsappUrl({
            phone: contactPhone,
            ownerName,
            shopName: store.name,
            reason: 'expiring_soon',
            daysRemaining: subInfo.daysRemaining,
          }),
        });
      }
    } else if (!subInfo.isPaid) {
      freeShops += 1;
    }

    // Inactivity calculation (latest login across all users of this store)
    let latestLoginMs = 0;
    for (const u of users) {
      if (u.lastLogin) {
        const ms = new Date(u.lastLogin).getTime();
        if (!isNaN(ms) && ms > latestLoginMs) {
          latestLoginMs = ms;
        }
      }
    }
    const lastLoginAt = latestLoginMs > 0 ? new Date(latestLoginMs).toISOString() : null;

    // Sales aggregation
    let latestSaleAllMs = 0;
    let rangeSalesTotal = 0;
    let rangeOrdersCount = 0;
    const activeDaySet = new Set<string>();

    for (const sale of sales) {
      if (sale.status === 'cancelled') continue;
      const saleMs = sale.createdAt ? new Date(sale.createdAt).getTime() : 0;
      if (saleMs > latestSaleAllMs) {
        latestSaleAllMs = saleMs;
      }

      const inRange =
        salesRange === 'all'
          ? true
          : salesRange === 'month'
            ? getDhakaMonthKey(saleMs) === nowMonthKey
            : saleMs >= salesCutoffMs;

      if (!inRange) continue;
      const net = computeNetSaleTotal(sale);
      if (net > 0 || sale.status === 'completed' || sale.status === 'partially_refunded') {
        rangeSalesTotal += net;
        rangeOrdersCount += 1;
        if (saleMs > 0) {
          const dayKey = new Date(saleMs).toISOString().slice(0, 10);
          activeDaySet.add(dayKey);
        }
      }
    }

    const lastSaleAt = latestSaleAllMs > 0 ? new Date(latestSaleAllMs).toISOString() : null;
    const createdMs = store.createdAt ? new Date(store.createdAt).getTime() : nowMs;
    const daysSinceCreated = Math.max(0, Math.floor((nowMs - createdMs) / 86400000));

    const neverLoggedIn = !lastLoginAt;
    const daysInactive = lastLoginAt
      ? Math.max(0, Math.floor((nowMs - latestLoginMs) / 86400000))
      : null;

    if (neverLoggedIn) {
      neverLoggedInCount += 1;
      inactive7dCount += 1;
      inactive14dCount += 1;
      inactive30dCount += 1;
    } else if (daysInactive !== null) {
      if (daysInactive <= 7) active7dCount += 1;
      if (daysInactive >= 7) inactive7dCount += 1;
      if (daysInactive >= 14) inactive14dCount += 1;
      if (daysInactive >= 30) inactive30dCount += 1;
    }

    inactiveShopsAll.push({
      storeId: store._id,
      name: store.name,
      branch: store.branch || 'Main Branch',
      storeType: store.storeType || 'grocery',
      ownerName,
      phone: contactPhone,
      plan: planName,
      status: store.status,
      lastLoginAt,
      lastSaleAt,
      daysInactive,
      daysSinceCreated,
      neverLoggedIn,
      whatsappUrl: buildInactiveWhatsappUrl({
        phone: contactPhone,
        ownerName,
        shopName: store.name,
        daysInactive,
        neverLoggedIn,
      }),
      createdAt: store.createdAt || '',
    });

    platformTotalSales += rangeSalesTotal;
    platformTotalOrders += rangeOrdersCount;

    topSalesRaw.push({
      storeId: store._id,
      name: store.name,
      branch: store.branch || 'Main Branch',
      storeType: store.storeType || 'grocery',
      ownerName,
      phone: contactPhone,
      plan: planName,
      status: store.status,
      ordersCount: rangeOrdersCount,
      totalSales: Math.round(rangeSalesTotal),
      avgOrderValue: rangeOrdersCount > 0 ? Math.round(rangeSalesTotal / rangeOrdersCount) : 0,
      activeDays: activeDaySet.size,
      lastSaleAt,
    });

    const typeKey = String(store.storeType || 'grocery').toLowerCase();
    const existingType = storeTypeMap.get(typeKey) || {
      storeType: typeKey,
      shopsCount: 0,
      totalSales: 0,
      ordersCount: 0,
    };
    existingType.shopsCount += 1;
    existingType.totalSales += Math.round(rangeSalesTotal);
    existingType.ordersCount += rangeOrdersCount;
    storeTypeMap.set(typeKey, existingType);
  });

  // Sort inactive shops: never logged in (oldest created first), then highest daysInactive first
  const inactiveShops = inactiveShopsAll
    .filter((s) => (s.neverLoggedIn ? true : (s.daysInactive ?? 0) >= inactiveDaysThreshold))
    .sort((a, b) => {
      if (a.neverLoggedIn !== b.neverLoggedIn) return a.neverLoggedIn ? -1 : 1;
      if (a.neverLoggedIn && b.neverLoggedIn) return b.daysSinceCreated - a.daysSinceCreated;
      return (b.daysInactive ?? 0) - (a.daysInactive ?? 0);
    });

  // Sort at-risk shops: expired -> suspended -> expiring_soon -> downgraded
  const riskPriority: Record<string, number> = {
    expired: 0,
    expiring_soon: 1,
    suspended: 2,
    downgraded: 3,
  };
  atRiskShops.sort((a, b) => {
    const pa = riskPriority[a.reason] ?? 9;
    const pb = riskPriority[b.reason] ?? 9;
    if (pa !== pb) return pa - pb;
    return (a.daysRemaining ?? 999) - (b.daysRemaining ?? 999);
  });

  // Top selling shops ranked
  const topSellingShops = topSalesRaw
    .sort((a, b) => b.totalSales - a.totalSales || b.ordersCount - a.ordersCount)
    .map((s, idx) => ({
      rank: idx + 1,
      ...s,
      sharePercent:
        platformTotalSales > 0 ? Number(((s.totalSales / platformTotalSales) * 100).toFixed(1)) : 0,
    }));

  const storeTypeBreakdown = Array.from(storeTypeMap.values())
    .sort((a, b) => b.totalSales - a.totalSales || b.shopsCount - a.shopsCount)
    .map((t) => ({
      ...t,
      sharePercent:
        platformTotalSales > 0 ? Math.round((t.totalSales / platformTotalSales) * 100) : 0,
    }));

  // Compute Churn Rates cleanly
  const roundedMrr = Math.round(currentMrr);
  const arr = roundedMrr * 12;
  const arpu = paidActiveShops > 0 ? Math.round(roundedMrr / paidActiveShops) : 0;

  const totalPaidChurned = expiredPaidShops + downgradedShops;
  const churnBase = paidActiveShops + churnedPaidLast30d;
  const paidChurnRate =
    churnBase > 0 ? Number(((churnedPaidLast30d / churnBase) * 100).toFixed(1)) : 0;
  const retentionRate = Number(Math.max(0, 100 - paidChurnRate).toFixed(1));

  const overallActiveCount = stores.filter((s) => s.status === 'active').length;
  const overallChurnBase = stores.length;
  const overallShopChurnRate =
    overallChurnBase > 0
      ? Number((((suspendedShops + expiredPaidShops) / overallChurnBase) * 100).toFixed(1))
      : 0;

  const momGrowthPercent =
    prevMonthCollectedRevenue > 0
      ? Number((((thisMonthCollectedRevenue - prevMonthCollectedRevenue) / prevMonthCollectedRevenue) * 100).toFixed(1))
      : thisMonthCollectedRevenue > 0
        ? 100
        : 0;

  return {
    success: true,
    generatedAt: new Date(nowMs).toISOString(),
    filters: {
      months,
      salesRange,
      inactiveDays: inactiveDaysThreshold,
    },
    revenue: {
      mrr: roundedMrr,
      arr,
      arpu,
      thisMonthCollected: Math.round(thisMonthCollectedRevenue),
      prevMonthCollected: Math.round(prevMonthCollectedRevenue),
      rangeCollected: Math.round(rangeCollectedRevenue),
      totalCollected: Math.round(totalCollectedRevenue),
      momGrowthPercent,
      monthlySeries: monthBuckets.map((b) => monthBucketMap.get(b.key)!),
      byMethod: revenueByMethod,
    },
    churn: {
      paidActiveShops,
      freeShops,
      totalShops: stores.length,
      overallActiveCount,
      suspendedShops,
      expiredPaidShops,
      downgradedShops,
      expiringSoonShops,
      churnedPaidLast30d,
      totalPaidChurned,
      paidChurnRate,
      retentionRate,
      overallShopChurnRate,
      atRiskShops: atRiskShops.slice(0, 25),
    },
    activity: {
      thresholdDays: inactiveDaysThreshold,
      active7dCount,
      inactive7dCount,
      inactive14dCount,
      inactive30dCount,
      neverLoggedInCount,
      inactiveShops,
    },
    sales: {
      range: salesRange,
      platformTotalSales: Math.round(platformTotalSales),
      platformTotalOrders,
      avgOrderValue:
        platformTotalOrders > 0 ? Math.round(platformTotalSales / platformTotalOrders) : 0,
      sellingShopsCount: topSellingShops.filter((s) => s.ordersCount > 0).length,
      topShops: topSellingShops.slice(0, 25),
      byStoreType: storeTypeBreakdown,
    },
  };
}
