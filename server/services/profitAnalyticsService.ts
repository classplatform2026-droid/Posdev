import {
  StoreRepo,
  SalesRepo,
  ProductsRepo,
  CategoriesRepo,
  type SaleDoc,
} from '../db.ts';
import {
  getDatePartsInTimezone,
  validateTimezone,
  getPlanDefinition,
} from './subscriptionService.ts';
import {
  backfillStoreSummaries,
  getStoreSummaries,
  computeSaleMetrics,
  roundMoney,
} from './salesSummaryService.ts';

export type ProfitRangePreset = 'today' | '7d' | '30d' | 'month' | 'year' | 'all' | 'custom';

export interface ProfitAnalyticsOptions {
  preset?: ProfitRangePreset;
  startDate?: string;
  endDate?: string;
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

export async function getProfitAnalytics(storeId: string, options: ProfitAnalyticsOptions = {}) {
  const store = await StoreRepo.getStore(storeId);
  if (!store) throw new Error('Store not found.');

  const tz = validateTimezone(store.timezone);
  const planDef = getPlanDefinition(
    store.subscription?.subscriptionStatus === 'expired' ||
      store.subscription?.subscriptionStatus === 'cancelled' ||
      store.subscription?.status === 'expired' ||
      store.subscription?.status === 'cancelled'
      ? 'plan_free'
      : store.subscription?.planId || store.subscription?.plan
  );

  // Sync any recent detailed sales into permanent summaries before reading
  await backfillStoreSummaries(storeId);

  const [allSummaries, detailedSales, products, categories] = await Promise.all([
    getStoreSummaries(storeId),
    SalesRepo.getAll(storeId),
    ProductsRepo.getAll(storeId),
    CategoriesRepo.getAll(storeId),
  ]);

  const now = new Date();
  const todayParts = getDatePartsInTimezone(now, tz);
  const todayKey = todayParts.dailyKey;
  const retentionDays =
    store.subscription?.customLimits && typeof store.subscription?.retentionDays === 'number'
      ? Math.max(1, store.subscription.retentionDays)
      : planDef.limits.retentionDays;
  const cutoffDateKey = shiftDateKey(todayKey, -retentionDays);

  const dailySummaries = allSummaries
    .filter((s) => s.periodType === 'daily')
    .sort((a, b) => a.periodKey.localeCompare(b.periodKey));
  const monthlySummaries = allSummaries
    .filter((s) => s.periodType === 'monthly')
    .sort((a, b) => a.periodKey.localeCompare(b.periodKey));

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
    const earliestSummaryKey = dailySummaries[0]?.periodKey;
    const earliestSaleKey =
      detailedSales.length > 0
        ? detailedSales.reduce(
            (min, s) => {
              const k = getDatePartsInTimezone(s.createdAt, tz).dailyKey;
              return k < min ? k : min;
            },
            todayKey
          )
        : todayKey;
    startKey = earliestSummaryKey && earliestSummaryKey < earliestSaleKey ? earliestSummaryKey : earliestSaleKey;
    endKey = todayKey;
    prevStartKey = null;
    prevEndKey = null;
  } else if (preset === 'custom') {
    const rawStart = isValidDateKey(options.startDate) ? options.startDate!.trim() : shiftDateKey(todayKey, -29);
    const rawEnd = isValidDateKey(options.endDate) ? options.endDate!.trim() : todayKey;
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

  // Aggregate permanent daily summaries inside selected range
  const rangeDailySummaries = dailySummaries.filter(
    (d) => d.periodKey >= startKey && d.periodKey <= endKey
  );
  const prevDailySummaries =
    prevStartKey && prevEndKey
      ? dailySummaries.filter((d) => d.periodKey >= prevStartKey! && d.periodKey <= prevEndKey!)
      : [];

  const sumBuckets = (list: typeof dailySummaries) => {
    let revenue = 0;
    let cost = 0;
    let profit = 0;
    let tax = 0;
    let discount = 0;
    let transactions = 0;
    let itemsSold = 0;
    for (const d of list) {
      revenue += Number(d.totalRevenue) || 0;
      cost += Number(d.totalCost) || 0;
      profit += Number(d.totalProfit) || 0;
      tax += Number(d.totalTax) || 0;
      discount += Number(d.totalDiscount) || 0;
      transactions += Number(d.totalTransactions) || 0;
      itemsSold += Number(d.totalItemsSold) || 0;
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

  const currentAgg = sumBuckets(rangeDailySummaries);
  const prevAgg = prevStartKey ? sumBuckets(prevDailySummaries) : null;

  const pctDelta = (curr: number, prev: number | undefined): number | null => {
    if (!prevStartKey || prev === undefined) return null;
    if (prev === 0) return curr > 0 ? 100 : curr < 0 ? -100 : 0;
    return Math.round(((curr - prev) / Math.abs(prev)) * 100);
  };

  // Build daily & monthly trend series from permanent summaries
  const detailedDateSet = new Set(
    detailedSales
      .filter((s) => s.status !== 'cancelled')
      .map((s) => getDatePartsInTimezone(s.createdAt, tz).dailyKey)
  );

  // Fill continuous days for short ranges (today, 7d, 30d, month, custom <= 45d) so chart axes are smooth
  const spanDays = diffDaysInclusive(startKey, endKey);
  const dailySummaryMap = new Map(rangeDailySummaries.map((d) => [d.periodKey, d]));
  const dailySeries: Array<{
    periodKey: string;
    label: string;
    revenue: number;
    cost: number;
    profit: number;
    discount: number;
    tax: number;
    marginPct: number;
    transactions: number;
    itemsSold: number;
    source: 'detailed_and_summary' | 'archived_summary';
  }> = [];

  if (spanDays <= 45) {
    for (let i = 0; i < spanDays; i++) {
      const key = shiftDateKey(startKey, i);
      const doc = dailySummaryMap.get(key);
      const revenue = roundMoney(doc?.totalRevenue || 0);
      const cost = roundMoney(doc?.totalCost || 0);
      const profit = roundMoney(doc?.totalProfit || 0);
      const tax = roundMoney(doc?.totalTax || 0);
      const discount = roundMoney(doc?.totalDiscount || 0);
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
        transactions: Math.max(0, Number(doc?.totalTransactions) || 0),
        itemsSold: Math.max(0, Number(doc?.totalItemsSold) || 0),
        source: key < cutoffDateKey || !detailedDateSet.has(key) ? 'archived_summary' : 'detailed_and_summary',
      });
    }
  } else {
    for (const doc of rangeDailySummaries) {
      const revenue = roundMoney(doc.totalRevenue || 0);
      const cost = roundMoney(doc.totalCost || 0);
      const profit = roundMoney(doc.totalProfit || 0);
      const tax = roundMoney(doc.totalTax || 0);
      const discount = roundMoney(doc.totalDiscount || 0);
      const netRev = Math.max(0, revenue - tax);
      dailySeries.push({
        periodKey: doc.periodKey,
        label: formatShortDayLabel(doc.periodKey),
        revenue,
        cost,
        profit,
        discount,
        tax,
        marginPct: netRev > 0 ? roundMoney((profit / netRev) * 100) : 0,
        transactions: Math.max(0, Number(doc.totalTransactions) || 0),
        itemsSold: Math.max(0, Number(doc.totalItemsSold) || 0),
        source: doc.periodKey < cutoffDateKey || !detailedDateSet.has(doc.periodKey) ? 'archived_summary' : 'detailed_and_summary',
      });
    }
  }

  const startMonthKey = startKey.slice(0, 7);
  const endMonthKey = endKey.slice(0, 7);
  const monthlySeries = monthlySummaries
    .filter((m) => m.periodKey >= startMonthKey && m.periodKey <= endMonthKey)
    .map((m) => {
      const revenue = roundMoney(m.totalRevenue || 0);
      const cost = roundMoney(m.totalCost || 0);
      const profit = roundMoney(m.totalProfit || 0);
      const tax = roundMoney(m.totalTax || 0);
      const discount = roundMoney(m.totalDiscount || 0);
      const netRev = Math.max(0, revenue - tax);
      return {
        periodKey: m.periodKey,
        label: formatMonthLabel(m.periodKey),
        revenue,
        cost,
        profit,
        discount,
        tax,
        marginPct: netRev > 0 ? roundMoney((profit / netRev) * 100) : 0,
        transactions: Math.max(0, Number(m.totalTransactions) || 0),
        itemsSold: Math.max(0, Number(m.totalItemsSold) || 0),
        hasArchivedPeriods: m.periodKey < cutoffDateKey.slice(0, 7),
      };
    });

  const productMap = new Map(products.map((p) => [p._id, p]));
  const productCostMap = new Map(products.map((p) => [p._id, Number(p.costPrice) || 0]));

  const salesInRange: Array<{ sale: SaleDoc; dayKey: string }> = [];
  for (const sale of detailedSales) {
    const dayKey = getDatePartsInTimezone(sale.createdAt, tz).dailyKey;
    if (dayKey >= startKey && dayKey <= endKey) {
      salesInRange.push({ sale, dayKey });
    }
  }

  const completedSalesInRange = salesInRange.filter(
    (x) => x.sale.status === 'completed' || x.sale.status === 'partially_refunded'
  );
  const refundedSalesInRange = salesInRange.filter((x) => x.sale.status === 'refunded');
  const partiallyRefundedSalesInRange = salesInRange.filter((x) => x.sale.status === 'partially_refunded');
  const cancelledSalesInRange = salesInRange.filter((x) => x.sale.status === 'cancelled');

  let detailedGrossProfitBeforeDiscount = 0;
  let detailedDiscount = 0;
  let discountedOrdersCount = 0;
  let refundedRevenue = 0;
  let refundedCost = 0;
  let refundedProfitReversed = 0;
  let refundedDiscountReversed = 0;

  let costDeltaTotal = 0;
  const costDeltaByDay = new Map<string, number>();
  const costDeltaByMonth = new Map<string, number>();

  interface ProdAcc {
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

  interface CatAcc {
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

  interface OrderAcc {
    id: string;
    invoiceNo: string;
    createdAt: string;
    customerName: string;
    paymentMethod: string;
    status: 'completed' | 'partially_refunded' | 'refunded';
    itemsCount: number;
    revenue: number;
    cost: number;
    discount: number;
    netProfit: number;
    marginPct: number;
  }

  const prodAccMap = new Map<string, ProdAcc>();
  const catAccMap = new Map<string, CatAcc>();
  const orderBreakdownAll: OrderAcc[] = [];

  for (const { sale, dayKey } of completedSalesInRange) {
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
      const lineTotal = (Number(item.unitPrice) || 0) * activeQty;
      return sum + lineTotal;
    }, 0);
    const remainingSaleTotal = Math.max(0, (Number(sale.total) || 0) - (Number(sale.refundedTotal) || 0));
    const denominator = itemGrossTotal > 0 ? itemGrossTotal : remainingSaleTotal;

    let orderCost = 0;
    let orderGrossProfit = 0;
    let orderItemsCount = 0;
    let orderCostDelta = 0;

    for (const item of sale.items || []) {
      const qty = Math.max(0, (Number(item.quantity) || 0) - (Number(item.returnedQuantity) || 0));
      if (qty <= 0) continue;

      const prodMeta = productMap.get(item.productId);
      const liveProductCost = prodMeta ? Number(prodMeta.costPrice) || 0 : 0;
      const unitPrice = Number(item.unitPrice) || 0;
      const lineGrossRevenue = unitPrice * qty;
      const recordedUnitCost =
        typeof item.costPrice === 'number' && item.costPrice >= 0 ? Number(item.costPrice) : 0;
      const hasExplicitCost = typeof item.costPrice === 'number' && item.costPrice >= 0;
      const unitCost = hasExplicitCost ? Number(item.costPrice) : liveProductCost;
      const lineCost = unitCost * qty;
      const lineCostDelta = (unitCost - recordedUnitCost) * qty;
      const lineGrossProfit = lineGrossRevenue - lineCost;
      const allocatedDiscount = denominator > 0 ? saleDiscount * (lineGrossRevenue / denominator) : 0;
      const lineNetRevenue = lineGrossRevenue - allocatedDiscount;
      const lineNetProfit = lineGrossProfit - allocatedDiscount;

      detailedGrossProfitBeforeDiscount += lineGrossProfit;
      orderCost += lineCost;
      orderGrossProfit += lineGrossProfit;
      orderItemsCount += qty;
      orderCostDelta += lineCostDelta;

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

    if (orderCostDelta !== 0) {
      costDeltaTotal += orderCostDelta;
      costDeltaByDay.set(dayKey, (costDeltaByDay.get(dayKey) || 0) + orderCostDelta);
      const monthKey = dayKey.slice(0, 7);
      costDeltaByMonth.set(monthKey, (costDeltaByMonth.get(monthKey) || 0) + orderCostDelta);
    }

    const orderRevenue = roundMoney(remainingSaleTotal);
    const orderTax = roundMoney(Math.max(0, (sale.taxAmount || 0) - prevTaxReversed));
    const orderNetRev = Math.max(0, orderRevenue - orderTax);
    const orderNetProfit = roundMoney(orderGrossProfit - saleDiscount);
    orderBreakdownAll.push({
      id: sale._id,
      invoiceNo: sale.invoiceNo,
      createdAt: sale.createdAt,
      customerName: sale.customerName || 'Walk-in',
      paymentMethod: sale.paymentMethod || 'Cash',
      status: (sale.status === 'partially_refunded' ? 'partially_refunded' : 'completed') as 'completed' | 'partially_refunded' | 'refunded',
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
    const metrics = computeSaleMetrics(sale, productCostMap);
    refundedRevenue += metrics.revenue;
    refundedCost += metrics.cost;
    refundedProfitReversed += metrics.profit;
    refundedDiscountReversed += metrics.discount;

    const orderNetRev = Math.max(0, metrics.revenue - metrics.tax);
    orderBreakdownAll.push({
      id: sale._id,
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

  if (costDeltaTotal !== 0) {
    currentAgg.cost = roundMoney(currentAgg.cost + costDeltaTotal);
    currentAgg.profit = roundMoney(currentAgg.profit - costDeltaTotal);
    currentAgg.marginPct =
      currentAgg.netRevenue > 0 ? roundMoney((currentAgg.profit / currentAgg.netRevenue) * 100) : 0;

    for (const pt of dailySeries) {
      const delta = costDeltaByDay.get(pt.periodKey) || 0;
      if (delta !== 0) {
        pt.cost = roundMoney(pt.cost + delta);
        pt.profit = roundMoney(pt.profit - delta);
        const netRev = Math.max(0, pt.revenue - pt.tax);
        pt.marginPct = netRev > 0 ? roundMoney((pt.profit / netRev) * 100) : 0;
      }
    }

    for (const pt of monthlySeries) {
      const delta = costDeltaByMonth.get(pt.periodKey) || 0;
      if (delta !== 0) {
        pt.cost = roundMoney(pt.cost + delta);
        pt.profit = roundMoney(pt.profit - delta);
        const netRev = Math.max(0, pt.revenue - pt.tax);
        pt.marginPct = netRev > 0 ? roundMoney((pt.profit / netRev) * 100) : 0;
      }
    }
  }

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

  // Use permanent summary totals when they exceed/include archived detailed sales
  const usesArchivedSummaries =
    startKey < cutoffDateKey && currentAgg.transactions > completedSalesInRange.length;

  const grossProfitBeforeDiscount = usesArchivedSummaries
    ? roundMoney(currentAgg.profit + currentAgg.discount)
    : roundMoney(detailedGrossProfitBeforeDiscount);

  const discountTotal = currentAgg.discount > 0 ? currentAgg.discount : roundMoney(detailedDiscount);
  const discountErosionPct =
    grossProfitBeforeDiscount > 0
      ? roundMoney((discountTotal / grossProfitBeforeDiscount) * 100)
      : 0;

  const missingCostProductsCount = products.filter(
    (p) => !p.isArchived && (typeof p.costPrice !== 'number' || p.costPrice <= 0)
  ).length;

  return {
    locked: false,
    storeId,
    storeName: store.name,
    currency: store.currency || '৳',
    timezone: tz,
    planId: planDef.planId,
    planName: planDef.name,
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
      includesArchivedSummaries: usesArchivedSummaries,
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
    categories: Array.from(
      new Set([...categories, ...categoryBreakdown.map((c) => c.category)])
    ).sort(),
    categoryBreakdown,
    productBreakdown,
    orderBreakdown,
    missingCostProductsCount,
  };
}
