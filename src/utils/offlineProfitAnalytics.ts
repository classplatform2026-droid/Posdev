import {
  Product,
  ProfitAnalyticsReport,
  ProfitRangePreset,
  ProfitTrendPoint,
  Sale,
  StoreInfo,
} from '../types';

export interface BuildOfflineProfitAnalyticsOptions {
  sales: Sale[];
  products: Product[];
  storeInfo: StoreInfo;
  preset?: ProfitRangePreset;
  startDate?: string;
  endDate?: string;
  planId?: 'plan_free' | 'plan_standard';
  planName?: 'Free' | 'Standard';
  retentionDays?: number;
}

function roundMoney(val: number): number {
  return Math.round((Number(val) || 0) * 100) / 100;
}

function validateClientTimezone(tz?: string): string {
  const candidate = (tz || '').trim() || 'Asia/Dhaka';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return candidate;
  } catch {
    return 'Asia/Dhaka';
  }
}

function getDatePartsInTimezone(dateInput: Date | string, timeZone: string) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const safeDate = isNaN(d.getTime()) ? new Date() : d;
  const tz = validateClientTimezone(timeZone);

  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(safeDate);

    const map: Record<string, string> = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    const year = Number(map.year) || safeDate.getUTCFullYear();
    const month = Number(map.month) || safeDate.getUTCMonth() + 1;
    const day = Number(map.day) || safeDate.getUTCDate();
    const mm = String(month).padStart(2, '0');
    const dd = String(day).padStart(2, '0');

    return {
      year,
      month,
      day,
      dailyKey: `${year}-${mm}-${dd}`,
      monthlyKey: `${year}-${mm}`,
      yearlyKey: String(year),
    };
  } catch {
    const year = safeDate.getUTCFullYear();
    const month = safeDate.getUTCMonth() + 1;
    const day = safeDate.getUTCDate();
    const mm = String(month).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    return {
      year,
      month,
      day,
      dailyKey: `${year}-${mm}-${dd}`,
      monthlyKey: `${year}-${mm}`,
      yearlyKey: String(year),
    };
  }
}

function shiftDateKey(dailyKey: string, deltaDays: number): string {
  const [y, m, d] = dailyKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function diffDaysInclusive(startKey: string, endKey: string): number {
  const [sy, sm, sd] = startKey.split('-').map(Number);
  const [ey, em, ed] = endKey.split('-').map(Number);
  const startMs = Date.UTC(sy, sm - 1, sd);
  const endMs = Date.UTC(ey, em - 1, ed);
  return Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);
}

function isValidDateKey(val?: string): val is string {
  return Boolean(val && /^\d{4}-\d{2}-\d{2}$/.test(val.trim()));
}

function formatShortDayLabel(dailyKey: string): string {
  const [y, m, d] = dailyKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });
}

function formatMonthLabel(monthlyKey: string): string {
  const [y, m] = monthlyKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, 1));
  return dt.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
}

function computeRefundedSaleMetrics(sale: Sale, productCostMap: Map<string, number>) {
  let cost = 0;
  let itemsSold = 0;
  let grossItemProfit = 0;

  for (const item of sale.items || []) {
    const qty = Number(item.quantity) || 0;
    const unitPrice = Number(item.unitPrice) || 0;
    const fallbackCost = productCostMap.get(item.productId) ?? 0;
    const itemCost = typeof item.costPrice === 'number' && item.costPrice >= 0 ? item.costPrice : fallbackCost;
    cost += itemCost * qty;
    grossItemProfit += (unitPrice - itemCost) * qty;
    itemsSold += qty;
  }

  const discount = Number(sale.discountAmount) || 0;
  const tax = Number(sale.taxAmount) || 0;
  const revenue = Number(sale.total) || 0;
  const profit = grossItemProfit - discount;

  return {
    revenue: roundMoney(revenue),
    cost: roundMoney(cost),
    profit: roundMoney(profit),
    tax: roundMoney(tax),
    discount: roundMoney(discount),
    itemsSold,
  };
}

interface DayBucket {
  revenue: number;
  cost: number;
  profit: number;
  tax: number;
  discount: number;
  transactions: number;
  itemsSold: number;
}

export function buildOfflineProfitAnalyticsReport(
  options: BuildOfflineProfitAnalyticsOptions
): ProfitAnalyticsReport {
  const { sales, products, storeInfo } = options;
  const tz = validateClientTimezone(storeInfo.timezone);
  const planId =
    options.planId ||
    (storeInfo.subscription?.planId === 'plan_standard' ||
    String(storeInfo.subscription?.plan || '').toLowerCase() === 'standard'
      ? 'plan_standard'
      : 'plan_free');
  const planName = options.planName || (planId === 'plan_standard' ? 'Standard' : 'Free');
  const retentionDays = options.retentionDays || storeInfo.subscription?.retentionDays || (planId === 'plan_standard' ? 150 : 60);

  const now = new Date();
  const todayParts = getDatePartsInTimezone(now, tz);
  const todayKey = todayParts.dailyKey;
  const cutoffDateKey = shiftDateKey(todayKey, -retentionDays);

  const productMap = new Map(products.map((p) => [p.id, p]));
  const productCostMap = new Map(products.map((p) => [p.id, Number(p.costPrice) || 0]));

  const salesWithDay = sales.map((sale) => ({
    sale,
    dayKey: getDatePartsInTimezone(sale.createdAt, tz).dailyKey,
  }));

  const preset: ProfitRangePreset = options.preset || '30d';
  let startKey = shiftDateKey(todayKey, -29);
  let endKey = todayKey;
  let prevStartKey: string | null = null;
  let prevEndKey: string | null = null;

  if (preset === 'today') {
    startKey = todayKey;
    endKey = todayKey;
    prevStartKey = shiftDateKey(todayKey, -1);
    prevEndKey = prevStartKey;
  } else if (preset === '7d') {
    startKey = shiftDateKey(todayKey, -6);
    endKey = todayKey;
    prevStartKey = shiftDateKey(todayKey, -13);
    prevEndKey = shiftDateKey(todayKey, -7);
  } else if (preset === '30d') {
    startKey = shiftDateKey(todayKey, -29);
    endKey = todayKey;
    prevStartKey = shiftDateKey(todayKey, -59);
    prevEndKey = shiftDateKey(todayKey, -30);
  } else if (preset === 'month') {
    startKey = `${todayParts.monthlyKey}-01`;
    endKey = todayKey;
    const prevMonthNum = todayParts.month === 1 ? 12 : todayParts.month - 1;
    const prevMonthYear = todayParts.month === 1 ? todayParts.year - 1 : todayParts.year;
    const prevMonthStr = String(prevMonthNum).padStart(2, '0');
    const prevLastDay = new Date(Date.UTC(prevMonthYear, prevMonthNum, 0)).getUTCDate();
    prevStartKey = `${prevMonthYear}-${prevMonthStr}-01`;
    prevEndKey = `${prevMonthYear}-${prevMonthStr}-${String(prevLastDay).padStart(2, '0')}`;
  } else if (preset === 'year') {
    startKey = `${todayParts.yearlyKey}-01-01`;
    endKey = todayKey;
    prevStartKey = `${todayParts.year - 1}-01-01`;
    prevEndKey = `${todayParts.year - 1}-12-31`;
  } else if (preset === 'all') {
    startKey =
      salesWithDay.length > 0
        ? salesWithDay.reduce((min, s) => (s.dayKey < min ? s.dayKey : min), todayKey)
        : todayKey;
    endKey = todayKey;
    prevStartKey = null;
    prevEndKey = null;
  } else if (preset === 'custom') {
    const rawStart = isValidDateKey(options.startDate)
      ? options.startDate.trim()
      : shiftDateKey(todayKey, -29);
    const rawEnd = isValidDateKey(options.endDate) ? options.endDate.trim() : todayKey;
    if (rawStart <= rawEnd) {
      startKey = rawStart;
      endKey = rawEnd;
    } else {
      startKey = rawEnd;
      endKey = rawStart;
    }
    const spanDays = diffDaysInclusive(startKey, endKey);
    prevEndKey = shiftDateKey(startKey, -1);
    prevStartKey = shiftDateKey(prevEndKey, -(spanDays - 1));
  }

  const dailyBuckets = new Map<string, DayBucket>();
  const monthlyBuckets = new Map<string, DayBucket>();

  const ensureBucket = (map: Map<string, DayBucket>, key: string): DayBucket => {
    let b = map.get(key);
    if (!b) {
      b = { revenue: 0, cost: 0, profit: 0, tax: 0, discount: 0, transactions: 0, itemsSold: 0 };
      map.set(key, b);
    }
    return b;
  };

  const sumRange = (rStart: string, rEnd: string) => {
    let revenue = 0;
    let cost = 0;
    let profit = 0;
    let tax = 0;
    let discount = 0;
    let transactions = 0;
    let itemsSold = 0;

    for (const [k, b] of dailyBuckets.entries()) {
      if (k >= rStart && k <= rEnd) {
        revenue += b.revenue;
        cost += b.cost;
        profit += b.profit;
        tax += b.tax;
        discount += b.discount;
        transactions += b.transactions;
        itemsSold += b.itemsSold;
      }
    }

    const netRevenue = Math.max(0, revenue - tax);
    return {
      revenue: roundMoney(revenue),
      netRevenue: roundMoney(netRevenue),
      cost: roundMoney(cost),
      profit: roundMoney(profit),
      tax: roundMoney(tax),
      discount: roundMoney(discount),
      transactions: Math.max(0, transactions),
      itemsSold: Math.max(0, itemsSold),
      marginPct: netRevenue > 0 ? roundMoney((profit / netRevenue) * 100) : 0,
    };
  };

  // Populate daily & monthly buckets across all active sales (so previous period comparison works too)
  for (const { sale, dayKey } of salesWithDay) {
    if (sale.status !== 'completed' && sale.status !== 'partially_refunded') continue;

    const isPartial = sale.status === 'partially_refunded';
    const prevDiscountReversed = isPartial
      ? (sale.refundRecords || []).reduce((acc, r) => acc + (Number(r.discountReversed) || 0), 0)
      : 0;
    const prevTaxReversed = isPartial
      ? (sale.refundRecords || []).reduce((acc, r) => acc + (Number(r.taxReversed) || 0), 0)
      : 0;
    const saleDiscount = Math.max(0, (Number(sale.discountAmount) || 0) - prevDiscountReversed);
    const saleTax = Math.max(0, (Number(sale.taxAmount) || 0) - prevTaxReversed);
    const remainingSaleTotal = Math.max(0, (Number(sale.total) || 0) - (Number(sale.refundedTotal) || 0));

    let saleCost = 0;
    let saleGrossProfit = 0;
    let saleItemsCount = 0;

    for (const item of sale.items || []) {
      const qty = Math.max(0, (Number(item.quantity) || 0) - (Number(item.returnedQuantity) || 0));
      if (qty <= 0) continue;
      const prodMeta = productMap.get(item.productId);
      const liveProductCost = prodMeta ? Number(prodMeta.costPrice) || 0 : 0;
      const unitCost =
        typeof item.costPrice === 'number' && item.costPrice >= 0
          ? Number(item.costPrice)
          : liveProductCost;
      const unitPrice = Number(item.unitPrice) || 0;
      saleCost += unitCost * qty;
      saleGrossProfit += (unitPrice - unitCost) * qty;
      saleItemsCount += qty;
    }

    const saleNetProfit = saleGrossProfit - saleDiscount;
    const dayBucket = ensureBucket(dailyBuckets, dayKey);
    dayBucket.revenue += remainingSaleTotal;
    dayBucket.cost += saleCost;
    dayBucket.profit += saleNetProfit;
    dayBucket.tax += saleTax;
    dayBucket.discount += saleDiscount;
    dayBucket.transactions += 1;
    dayBucket.itemsSold += saleItemsCount;

    const monthKey = dayKey.slice(0, 7);
    const monthBucket = ensureBucket(monthlyBuckets, monthKey);
    monthBucket.revenue += remainingSaleTotal;
    monthBucket.cost += saleCost;
    monthBucket.profit += saleNetProfit;
    monthBucket.tax += saleTax;
    monthBucket.discount += saleDiscount;
    monthBucket.transactions += 1;
    monthBucket.itemsSold += saleItemsCount;
  }

  const currentAgg = sumRange(startKey, endKey);
  const prevAgg = prevStartKey && prevEndKey ? sumRange(prevStartKey, prevEndKey) : null;

  const pctDelta = (curr: number, prev: number | undefined): number | null => {
    if (!prevStartKey || prev === undefined) return null;
    if (prev === 0) return curr > 0 ? 100 : curr < 0 ? -100 : 0;
    return Math.round(((curr - prev) / Math.abs(prev)) * 100);
  };

  const spanDays = diffDaysInclusive(startKey, endKey);
  const dailySeries: ProfitTrendPoint[] = [];

  if (spanDays <= 45) {
    for (let i = 0; i < spanDays; i++) {
      const key = shiftDateKey(startKey, i);
      const doc = dailyBuckets.get(key);
      const revenue = roundMoney(doc?.revenue || 0);
      const cost = roundMoney(doc?.cost || 0);
      const profit = roundMoney(doc?.profit || 0);
      const tax = roundMoney(doc?.tax || 0);
      const discount = roundMoney(doc?.discount || 0);
      const netRev = Math.max(0, revenue - tax);
      dailySeries.push({
        periodKey: key,
        label: formatShortDayLabel(key),
        revenue,
        cost,
        profit,
        discount,
        tax,
        marginPct: netRev > 0 ? roundMoney((profit / netRev) * 100) : 0,
        transactions: doc?.transactions || 0,
        itemsSold: doc?.itemsSold || 0,
        source: 'detailed_and_summary',
      });
    }
  } else {
    const keys = Array.from(dailyBuckets.keys())
      .filter((k) => k >= startKey && k <= endKey)
      .sort();
    for (const key of keys) {
      const doc = dailyBuckets.get(key)!;
      const revenue = roundMoney(doc.revenue);
      const cost = roundMoney(doc.cost);
      const profit = roundMoney(doc.profit);
      const tax = roundMoney(doc.tax);
      const discount = roundMoney(doc.discount);
      const netRev = Math.max(0, revenue - tax);
      dailySeries.push({
        periodKey: key,
        label: formatShortDayLabel(key),
        revenue,
        cost,
        profit,
        discount,
        tax,
        marginPct: netRev > 0 ? roundMoney((profit / netRev) * 100) : 0,
        transactions: doc.transactions,
        itemsSold: doc.itemsSold,
        source: 'detailed_and_summary',
      });
    }
  }

  const startMonthKey = startKey.slice(0, 7);
  const endMonthKey = endKey.slice(0, 7);
  const monthlySeries: ProfitTrendPoint[] = Array.from(monthlyBuckets.keys())
    .filter((k) => k >= startMonthKey && k <= endMonthKey)
    .sort()
    .map((key) => {
      const m = monthlyBuckets.get(key)!;
      const revenue = roundMoney(m.revenue);
      const cost = roundMoney(m.cost);
      const profit = roundMoney(m.profit);
      const tax = roundMoney(m.tax);
      const discount = roundMoney(m.discount);
      const netRev = Math.max(0, revenue - tax);
      return {
        periodKey: key,
        label: formatMonthLabel(key),
        revenue,
        cost,
        profit,
        discount,
        tax,
        marginPct: netRev > 0 ? roundMoney((profit / netRev) * 100) : 0,
        transactions: m.transactions,
        itemsSold: m.itemsSold,
        hasArchivedPeriods: false,
      };
    });

  const salesInRange = salesWithDay.filter((x) => x.dayKey >= startKey && x.dayKey <= endKey);
  const completedSalesInRange = salesInRange.filter(
    (x) => x.sale.status === 'completed' || x.sale.status === 'partially_refunded'
  );
  const refundedSalesInRange = salesInRange.filter((x) => x.sale.status === 'refunded');
  const partiallyRefundedSalesInRange = salesInRange.filter(
    (x) => x.sale.status === 'partially_refunded'
  );
  const cancelledSalesInRange = salesInRange.filter((x) => x.sale.status === 'cancelled');

  let detailedGrossProfitBeforeDiscount = 0;
  let detailedDiscount = 0;
  let discountedOrdersCount = 0;
  let refundedRevenue = 0;
  let refundedCost = 0;
  let refundedProfitReversed = 0;
  let refundedDiscountReversed = 0;

  const prodAccMap = new Map<
    string,
    {
      productId: string;
      name: string;
      sku: string;
      category: string;
      currentCostPrice: number;
      unitsSold: number;
      grossRevenue: number;
      discountAllocated: number;
      netRevenue: number;
      cost: number;
      grossProfit: number;
      netProfit: number;
      hasMissingCost: boolean;
    }
  >();

  const catAccMap = new Map<
    string,
    {
      category: string;
      productIds: Set<string>;
      unitsSold: number;
      grossRevenue: number;
      discountAllocated: number;
      netRevenue: number;
      cost: number;
      grossProfit: number;
      netProfit: number;
    }
  >();

  const orderBreakdownAll: NonNullable<ProfitAnalyticsReport['orderBreakdown']> = [];

  for (const { sale } of completedSalesInRange) {
    const isPartial = sale.status === 'partially_refunded';
    const prevDiscountReversed = isPartial
      ? (sale.refundRecords || []).reduce((acc, r) => acc + (Number(r.discountReversed) || 0), 0)
      : 0;
    const prevTaxReversed = isPartial
      ? (sale.refundRecords || []).reduce((acc, r) => acc + (Number(r.taxReversed) || 0), 0)
      : 0;
    const saleDiscount = Math.max(0, (Number(sale.discountAmount) || 0) - prevDiscountReversed);
    if (saleDiscount > 0) discountedOrdersCount++;
    detailedDiscount += saleDiscount;

    const itemGrossTotal = (sale.items || []).reduce((sum, item) => {
      const activeQty = Math.max(0, (Number(item.quantity) || 0) - (Number(item.returnedQuantity) || 0));
      return sum + (Number(item.unitPrice) || 0) * activeQty;
    }, 0);
    const remainingSaleTotal = Math.max(0, (Number(sale.total) || 0) - (Number(sale.refundedTotal) || 0));
    const denominator = itemGrossTotal > 0 ? itemGrossTotal : remainingSaleTotal;

    let orderCost = 0;
    let orderGrossProfit = 0;
    let orderItemsCount = 0;

    for (const item of sale.items || []) {
      const qty = Math.max(0, (Number(item.quantity) || 0) - (Number(item.returnedQuantity) || 0));
      if (qty <= 0) continue;

      const prodMeta = productMap.get(item.productId);
      const liveProductCost = prodMeta ? Number(prodMeta.costPrice) || 0 : 0;
      const unitPrice = Number(item.unitPrice) || 0;
      const lineGrossRevenue = unitPrice * qty;
      const hasExplicitCost = typeof item.costPrice === 'number' && item.costPrice >= 0;
      const unitCost = hasExplicitCost ? Number(item.costPrice) : liveProductCost;
      const lineCost = unitCost * qty;
      const lineGrossProfit = lineGrossRevenue - lineCost;
      const allocatedDiscount = denominator > 0 ? saleDiscount * (lineGrossRevenue / denominator) : 0;
      const lineNetRevenue = lineGrossRevenue - allocatedDiscount;
      const lineNetProfit = lineGrossProfit - allocatedDiscount;

      detailedGrossProfitBeforeDiscount += lineGrossProfit;
      orderCost += lineCost;
      orderGrossProfit += lineGrossProfit;
      orderItemsCount += qty;

      const prodId = item.productId || item.productName;
      const categoryName = prodMeta?.category || 'General';
      const sku = prodMeta?.sku || '—';
      const missingCost = unitCost <= 0;

      const existingProd = prodAccMap.get(prodId) || {
        productId: prodId,
        name: item.productName || prodMeta?.name || 'Unknown Product',
        sku,
        category: categoryName,
        currentCostPrice: liveProductCost > 0 ? liveProductCost : unitCost,
        unitsSold: 0,
        grossRevenue: 0,
        discountAllocated: 0,
        netRevenue: 0,
        cost: 0,
        grossProfit: 0,
        netProfit: 0,
        hasMissingCost: false,
      };
      existingProd.unitsSold += qty;
      existingProd.grossRevenue += lineGrossRevenue;
      existingProd.discountAllocated += allocatedDiscount;
      existingProd.netRevenue += lineNetRevenue;
      existingProd.cost += lineCost;
      existingProd.grossProfit += lineGrossProfit;
      existingProd.netProfit += lineNetProfit;
      if (missingCost) existingProd.hasMissingCost = true;
      prodAccMap.set(prodId, existingProd);

      const existingCat = catAccMap.get(categoryName) || {
        category: categoryName,
        productIds: new Set<string>(),
        unitsSold: 0,
        grossRevenue: 0,
        discountAllocated: 0,
        netRevenue: 0,
        cost: 0,
        grossProfit: 0,
        netProfit: 0,
      };
      existingCat.productIds.add(prodId);
      existingCat.unitsSold += qty;
      existingCat.grossRevenue += lineGrossRevenue;
      existingCat.discountAllocated += allocatedDiscount;
      existingCat.netRevenue += lineNetRevenue;
      existingCat.cost += lineCost;
      existingCat.grossProfit += lineGrossProfit;
      existingCat.netProfit += lineNetProfit;
      catAccMap.set(categoryName, existingCat);
    }

    const orderRevenue = roundMoney(remainingSaleTotal);
    const orderTax = roundMoney(Math.max(0, (sale.taxAmount || 0) - prevTaxReversed));
    const orderNetRev = Math.max(0, orderRevenue - orderTax);
    const orderNetProfit = roundMoney(orderGrossProfit - saleDiscount);
    orderBreakdownAll.push({
      id: sale.id,
      invoiceNo: sale.invoiceNo,
      createdAt: sale.createdAt,
      customerName: sale.customerName || 'Walk-in',
      paymentMethod: sale.paymentMethod || 'Cash',
      status: sale.status === 'partially_refunded' ? 'partially_refunded' : 'completed',
      itemsCount: orderItemsCount,
      revenue: orderRevenue,
      cost: roundMoney(orderCost),
      discount: roundMoney(saleDiscount),
      netProfit: orderNetProfit,
      marginPct: orderNetRev > 0 ? roundMoney((orderNetProfit / orderNetRev) * 100) : 0,
    });
  }

  for (const { sale } of partiallyRefundedSalesInRange) {
    for (const r of sale.refundRecords || []) {
      refundedRevenue += Number(r.returnAmount) || 0;
      refundedCost += Number(r.costRecovered) || 0;
      refundedProfitReversed += Number(r.profitReversed) || 0;
      refundedDiscountReversed += Number(r.discountReversed) || 0;
    }
  }

  for (const { sale } of refundedSalesInRange) {
    const metrics = computeRefundedSaleMetrics(sale, productCostMap);
    refundedRevenue += metrics.revenue;
    refundedCost += metrics.cost;
    refundedProfitReversed += metrics.profit;
    refundedDiscountReversed += metrics.discount;

    const orderNetRev = Math.max(0, metrics.revenue - metrics.tax);
    orderBreakdownAll.push({
      id: sale.id,
      invoiceNo: sale.invoiceNo,
      createdAt: sale.createdAt,
      customerName: sale.customerName || 'Walk-in',
      paymentMethod: sale.paymentMethod || 'Cash',
      status: 'refunded',
      itemsCount: metrics.itemsSold,
      revenue: metrics.revenue,
      cost: metrics.cost,
      discount: metrics.discount,
      netProfit: roundMoney(-metrics.profit),
      marginPct: orderNetRev > 0 ? roundMoney((-metrics.profit / orderNetRev) * 100) : 0,
    });
  }

  orderBreakdownAll.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const orderBreakdown = orderBreakdownAll.slice(0, 250);

  const productBreakdown = Array.from(prodAccMap.values())
    .map((p) => {
      const netRev = roundMoney(p.netRevenue);
      const netProf = roundMoney(p.netProfit);
      return {
        productId: p.productId,
        name: p.name,
        sku: p.sku,
        category: p.category,
        currentCostPrice: roundMoney(p.currentCostPrice),
        unitsSold: p.unitsSold,
        grossRevenue: roundMoney(p.grossRevenue),
        discountAllocated: roundMoney(p.discountAllocated),
        netRevenue: netRev,
        cost: roundMoney(p.cost),
        grossProfit: roundMoney(p.grossProfit),
        netProfit: netProf,
        marginPct: netRev > 0 ? roundMoney((netProf / netRev) * 100) : 0,
        hasMissingCost: p.hasMissingCost,
      };
    })
    .sort((a, b) => b.netProfit - a.netProfit);

  const totalCategoryProfit = Array.from(catAccMap.values()).reduce((sum, c) => sum + c.netProfit, 0);
  const categoryBreakdown = Array.from(catAccMap.values())
    .map((c) => {
      const netRev = roundMoney(c.netRevenue);
      const netProf = roundMoney(c.netProfit);
      return {
        category: c.category,
        productCount: c.productIds.size,
        unitsSold: c.unitsSold,
        grossRevenue: roundMoney(c.grossRevenue),
        discountAllocated: roundMoney(c.discountAllocated),
        netRevenue: netRev,
        cost: roundMoney(c.cost),
        grossProfit: roundMoney(c.grossProfit),
        netProfit: netProf,
        marginPct: netRev > 0 ? roundMoney((netProf / netRev) * 100) : 0,
        shareOfProfitPct:
          totalCategoryProfit > 0 ? roundMoney((c.netProfit / totalCategoryProfit) * 100) : 0,
      };
    })
    .sort((a, b) => b.netProfit - a.netProfit);

  const grossProfitBeforeDiscount = roundMoney(detailedGrossProfitBeforeDiscount);
  const discountTotal = roundMoney(detailedDiscount);
  const discountErosionPct =
    grossProfitBeforeDiscount > 0
      ? roundMoney((discountTotal / grossProfitBeforeDiscount) * 100)
      : 0;

  const missingCostProductsCount = products.filter(
    (p) => typeof p.costPrice !== 'number' || p.costPrice <= 0
  ).length;

  const categoriesSet = new Set<string>();
  for (const p of products) {
    if (p.category) categoriesSet.add(p.category);
  }
  for (const c of categoryBreakdown) {
    if (c.category) categoriesSet.add(c.category);
  }

  return {
    locked: false,
    storeId: storeInfo.id || 'default',
    storeName: storeInfo.name || 'Store',
    currency: storeInfo.currency || '৳',
    timezone: tz,
    planId,
    planName,
    range: {
      preset,
      startDate: startKey,
      endDate: endKey,
      prevStartDate: prevStartKey,
      prevEndDate: prevEndKey,
      daysCount: spanDays,
    },
    retentionMeta: {
      retentionDays,
      cutoffDateKey,
      includesArchivedSummaries: false,
      summaryTransactionsCount: currentAgg.transactions,
      detailedCompletedCount: completedSalesInRange.length,
    },
    kpis: {
      grossRevenue: currentAgg.revenue,
      netRevenue: currentAgg.netRevenue,
      totalCost: currentAgg.cost,
      grossProfitBeforeDiscount,
      totalDiscount: discountTotal,
      totalTax: currentAgg.tax,
      netProfit: currentAgg.profit,
      profitMarginPct: currentAgg.marginPct,
      completedOrders: currentAgg.transactions,
      itemsSold: currentAgg.itemsSold,
      averageProfitPerOrder:
        currentAgg.transactions > 0 ? roundMoney(currentAgg.profit / currentAgg.transactions) : 0,
      deltas: {
        revenuePct: pctDelta(currentAgg.revenue, prevAgg?.revenue),
        costPct: pctDelta(currentAgg.cost, prevAgg?.cost),
        profitPct: pctDelta(currentAgg.profit, prevAgg?.profit),
        marginPts: prevAgg ? roundMoney(currentAgg.marginPct - prevAgg.marginPct) : null,
      },
    },
    trendSeries: {
      daily: dailySeries,
      monthly: monthlySeries,
    },
    discountAndRefundImpact: {
      grossProfitBeforeDiscount,
      totalDiscountGiven: discountTotal,
      discountedOrdersCount,
      discountErosionPct,
      refundedOrdersCount: refundedSalesInRange.length,
      cancelledOrdersCount: cancelledSalesInRange.length,
      refundedRevenue: roundMoney(refundedRevenue),
      refundedCostRecovered: roundMoney(refundedCost),
      refundedProfitReversed: roundMoney(refundedProfitReversed),
      refundedDiscountReversed: roundMoney(refundedDiscountReversed),
      netRealizedProfit: currentAgg.profit,
    },
    categories: Array.from(categoriesSet).sort(),
    categoryBreakdown,
    productBreakdown,
    orderBreakdown,
    missingCostProductsCount,
  };
}
