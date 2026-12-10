import {
  getDbContext,
  normalizeDoc,
  buildStoreQuery,
  StoreRepo,
  SalesRepo,
  ProductsRepo,
  registerSaleLifecycleHooks,
  type PartialSaleRefundHookDelta,
  type SaleDoc,
  type SalesSummaryDoc,
  type SummaryAppliedEventDoc,
} from '../db.ts';
import { getDatePartsInTimezone, validateTimezone, getPlanDefinition } from './subscriptionService.ts';
import { cache } from '../cache.ts';

export interface SaleMetrics {
  revenue: number;
  cost: number;
  profit: number;
  tax: number;
  discount: number;
  itemsSold: number;
  paymentMethod: string;
}

export function roundMoney(val: number): number {
  return Math.round((Number(val) || 0) * 100) / 100;
}

export function computeSaleMetrics(sale: SaleDoc, productCostMap?: Map<string, number>): SaleMetrics {
  let cost = 0;
  let itemsSold = 0;
  let grossItemProfit = 0;

  for (const item of sale.items || []) {
    const qty = Number(item.quantity) || 0;
    const unitPrice = Number(item.unitPrice) || 0;
    const fallbackCost = productCostMap?.get(item.productId) ?? 0;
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
    paymentMethod: sale.paymentMethod || 'Cash',
  };
}

async function getAppliedEvent(eventId: string): Promise<SummaryAppliedEventDoc | null> {
  const { nativeDb, isUsingRemoteMongo, localDb } = getDbContext();
  if (isUsingRemoteMongo && nativeDb) {
    const doc = await nativeDb.collection<any>('summary_applied_events').findOne({ _id: eventId });
    return doc ? normalizeDoc<SummaryAppliedEventDoc>(doc) : null;
  }
  const found = (localDb.summary_applied_events || []).find((e) => e._id === eventId) || null;
  return found ? normalizeDoc<SummaryAppliedEventDoc>(found) : null;
}

async function saveAppliedEvent(event: SummaryAppliedEventDoc): Promise<boolean> {
  const { nativeDb, isUsingRemoteMongo, localDb, saveLocalDb } = getDbContext();
  if (isUsingRemoteMongo && nativeDb) {
    try {
      await nativeDb.collection<any>('summary_applied_events').insertOne(event);
      return true;
    } catch (err: any) {
      if (err?.code === 11000) return false;
      throw err;
    }
  }
  if (!localDb.summary_applied_events) localDb.summary_applied_events = [];
  if (localDb.summary_applied_events.some((e) => e._id === event._id)) return false;
  localDb.summary_applied_events.push(event);
  saveLocalDb();
  return true;
}

async function upsertSummaryDelta(
  storeId: string,
  periodType: 'daily' | 'monthly' | 'yearly',
  periodKey: string,
  delta: {
    revenue: number;
    profit: number;
    cost: number;
    tax: number;
    discount: number;
    transactions: number;
    itemsSold: number;
    paymentMethod: string;
    paymentDelta: number;
  }
): Promise<void> {
  const { nativeDb, isUsingRemoteMongo, localDb, saveLocalDb } = getDbContext();
  const nowIso = new Date().toISOString();
  const docId = `sum_${storeId}_${periodType}_${periodKey}`;
  const methodKey = delta.paymentMethod || 'Cash';

  if (isUsingRemoteMongo && nativeDb) {
    await nativeDb.collection<any>('sales_summaries').updateOne(
      { storeId, periodType, periodKey },
      {
        $setOnInsert: {
          _id: docId,
          storeId,
          periodType,
          periodKey,
          createdAt: nowIso,
        },
        $set: { updatedAt: nowIso },
        $inc: {
          totalRevenue: delta.revenue,
          totalProfit: delta.profit,
          totalCost: delta.cost,
          totalTax: delta.tax,
          totalDiscount: delta.discount,
          totalTransactions: delta.transactions,
          totalItemsSold: delta.itemsSold,
          [`paymentBreakdown.${methodKey}`]: delta.paymentDelta,
        },
      },
      { upsert: true }
    );
    cache.invalidatePattern(`summary:docs:${storeId}`);
    return;
  }

  if (!localDb.sales_summaries) localDb.sales_summaries = [];
  const idx = localDb.sales_summaries.findIndex(
    (s) => s.storeId === storeId && s.periodType === periodType && s.periodKey === periodKey
  );

  if (idx === -1) {
    localDb.sales_summaries.push({
      _id: docId,
      storeId,
      periodType,
      periodKey,
      totalRevenue: roundMoney(delta.revenue),
      totalProfit: roundMoney(delta.profit),
      totalCost: roundMoney(delta.cost),
      totalTax: roundMoney(delta.tax),
      totalDiscount: roundMoney(delta.discount),
      totalTransactions: delta.transactions,
      totalItemsSold: delta.itemsSold,
      paymentBreakdown: {
        Cash: 0,
        bKash: 0,
        Nagad: 0,
        Card: 0,
        Due: 0,
        [methodKey]: roundMoney(delta.paymentDelta),
      },
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  } else {
    const curr = localDb.sales_summaries[idx];
    const breakdown = { ...(curr.paymentBreakdown || {}) };
    breakdown[methodKey] = roundMoney((Number(breakdown[methodKey]) || 0) + delta.paymentDelta);
    localDb.sales_summaries[idx] = {
      ...curr,
      totalRevenue: roundMoney((Number(curr.totalRevenue) || 0) + delta.revenue),
      totalProfit: roundMoney((Number(curr.totalProfit) || 0) + delta.profit),
      totalCost: roundMoney((Number(curr.totalCost) || 0) + delta.cost),
      totalTax: roundMoney((Number(curr.totalTax) || 0) + delta.tax),
      totalDiscount: roundMoney((Number(curr.totalDiscount) || 0) + delta.discount),
      totalTransactions: (Number(curr.totalTransactions) || 0) + delta.transactions,
      totalItemsSold: (Number(curr.totalItemsSold) || 0) + delta.itemsSold,
      paymentBreakdown: breakdown,
      updatedAt: nowIso,
    };
  }
  saveLocalDb();
  cache.invalidatePattern(`summary:docs:${storeId}`);
}

export async function recordSaleCompleted(
  sale: SaleDoc,
  explicitTimezone?: string
): Promise<{ applied: boolean; reason?: string }> {
  if (!sale || !sale.storeId || !sale._id) {
    return { applied: false, reason: 'invalid_sale' };
  }
  if (sale.status !== 'completed') {
    return { applied: false, reason: 'not_completed' };
  }

  const eventId = `${sale.storeId}:${sale._id}:completed`;
  const existing = await getAppliedEvent(eventId);
  if (existing) {
    return { applied: false, reason: 'already_applied' };
  }

  const store = await StoreRepo.getStore(sale.storeId);
  const tz = validateTimezone(explicitTimezone || store?.timezone);
  const keys = getDatePartsInTimezone(sale.createdAt, tz);
  const metrics = computeSaleMetrics(sale);

  const eventDoc: SummaryAppliedEventDoc = {
    _id: eventId,
    storeId: sale.storeId,
    saleId: sale._id,
    eventType: 'completed',
    periodKeys: {
      daily: keys.dailyKey,
      monthly: keys.monthlyKey,
      yearly: keys.yearlyKey,
    },
    amount: metrics.revenue,
    profit: metrics.profit,
    cost: metrics.cost,
    tax: metrics.tax,
    discount: metrics.discount,
    itemsSold: metrics.itemsSold,
    transactionsDelta: 1,
    paymentMethod: metrics.paymentMethod,
    appliedAt: new Date().toISOString(),
  };

  const inserted = await saveAppliedEvent(eventDoc);
  if (!inserted) {
    return { applied: false, reason: 'already_applied' };
  }

  const delta = {
    revenue: metrics.revenue,
    profit: metrics.profit,
    cost: metrics.cost,
    tax: metrics.tax,
    discount: metrics.discount,
    transactions: 1,
    itemsSold: metrics.itemsSold,
    paymentMethod: metrics.paymentMethod,
    paymentDelta: metrics.revenue,
  };

  await Promise.all([
    upsertSummaryDelta(sale.storeId, 'daily', keys.dailyKey, delta),
    upsertSummaryDelta(sale.storeId, 'monthly', keys.monthlyKey, delta),
    upsertSummaryDelta(sale.storeId, 'yearly', keys.yearlyKey, delta),
  ]);

  cache.del(`analytics:summary:${sale.storeId}`);
  return { applied: true };
}

export async function recordSaleRefunded(
  sale: SaleDoc,
  explicitTimezone?: string
): Promise<{ applied: boolean; reason?: string }> {
  if (!sale || !sale.storeId || !sale._id) {
    return { applied: false, reason: 'invalid_sale' };
  }
  if (sale.status !== 'refunded' && sale.status !== 'cancelled') {
    return { applied: false, reason: 'not_refunded_or_cancelled' };
  }

  const completedEventId = `${sale.storeId}:${sale._id}:completed`;
  const completedEvent = await getAppliedEvent(completedEventId);
  if (!completedEvent) {
    // If the sale was created directly as cancelled or never applied to summary, do not subtract
    return { applied: false, reason: 'not_previously_applied' };
  }

  const refundEventId = `${sale.storeId}:${sale._id}:refunded`;
  const existingRefund = await getAppliedEvent(refundEventId);
  if (existingRefund) {
    return { applied: false, reason: 'already_reversed' };
  }

  const refundEventDoc: SummaryAppliedEventDoc = {
    _id: refundEventId,
    storeId: sale.storeId,
    saleId: sale._id,
    eventType: 'refunded',
    periodKeys: completedEvent.periodKeys,
    amount: -completedEvent.amount,
    profit: -completedEvent.profit,
    cost: -completedEvent.cost,
    tax: -completedEvent.tax,
    discount: -completedEvent.discount,
    itemsSold: -completedEvent.itemsSold,
    transactionsDelta: -1,
    paymentMethod: completedEvent.paymentMethod,
    appliedAt: new Date().toISOString(),
  };

  const inserted = await saveAppliedEvent(refundEventDoc);
  if (!inserted) {
    return { applied: false, reason: 'already_reversed' };
  }

  const delta = {
    revenue: -completedEvent.amount,
    profit: -completedEvent.profit,
    cost: -completedEvent.cost,
    tax: -completedEvent.tax,
    discount: -completedEvent.discount,
    transactions: -1,
    itemsSold: -completedEvent.itemsSold,
    paymentMethod: completedEvent.paymentMethod,
    paymentDelta: -completedEvent.amount,
  };

  const keys = completedEvent.periodKeys;
  await Promise.all([
    upsertSummaryDelta(sale.storeId, 'daily', keys.daily, delta),
    upsertSummaryDelta(sale.storeId, 'monthly', keys.monthly, delta),
    upsertSummaryDelta(sale.storeId, 'yearly', keys.yearly, delta),
  ]);

  cache.del(`analytics:summary:${sale.storeId}`);
  return { applied: true };
}

export async function recordPartialSaleRefunded(
  sale: SaleDoc,
  deltaInput: PartialSaleRefundHookDelta,
  explicitTimezone?: string
): Promise<{ applied: boolean; reason?: string }> {
  if (!sale || !sale.storeId || !sale._id || !deltaInput?.recordId) {
    return { applied: false, reason: 'invalid_sale_or_delta' };
  }

  const completedEventId = `${sale.storeId}:${sale._id}:completed`;
  let completedEvent = await getAppliedEvent(completedEventId);
  if (!completedEvent) {
    await recordSaleCompleted({ ...sale, status: 'completed' }, explicitTimezone);
    completedEvent = await getAppliedEvent(completedEventId);
    if (!completedEvent) {
      return { applied: false, reason: 'not_previously_applied' };
    }
  }

  // If legacy full refund event already applied, do not double-subtract
  const fullRefundEventId = `${sale.storeId}:${sale._id}:refunded`;
  if (await getAppliedEvent(fullRefundEventId)) {
    return { applied: false, reason: 'already_fully_reversed' };
  }

  const partialEventId = `${sale.storeId}:${sale._id}:partial:${deltaInput.recordId}`;
  if (await getAppliedEvent(partialEventId)) {
    return { applied: false, reason: 'already_applied' };
  }

  const partialEventDoc: SummaryAppliedEventDoc = {
    _id: partialEventId,
    storeId: sale.storeId,
    saleId: sale._id,
    eventType: 'refunded',
    periodKeys: completedEvent.periodKeys,
    amount: -roundMoney(deltaInput.revenueReversed),
    profit: -roundMoney(deltaInput.profitReversed),
    cost: -roundMoney(deltaInput.costRecovered),
    tax: -roundMoney(deltaInput.taxReversed),
    discount: -roundMoney(deltaInput.discountReversed),
    itemsSold: -Math.max(0, Math.floor(deltaInput.itemsReturned)),
    transactionsDelta: deltaInput.becameFullyRefunded ? -1 : 0,
    paymentMethod: completedEvent.paymentMethod,
    appliedAt: new Date().toISOString(),
  };

  const inserted = await saveAppliedEvent(partialEventDoc);
  if (!inserted) {
    return { applied: false, reason: 'already_applied' };
  }

  const delta = {
    revenue: -roundMoney(deltaInput.revenueReversed),
    profit: -roundMoney(deltaInput.profitReversed),
    cost: -roundMoney(deltaInput.costRecovered),
    tax: -roundMoney(deltaInput.taxReversed),
    discount: -roundMoney(deltaInput.discountReversed),
    transactions: deltaInput.becameFullyRefunded ? -1 : 0,
    itemsSold: -Math.max(0, Math.floor(deltaInput.itemsReturned)),
    paymentMethod: completedEvent.paymentMethod,
    paymentDelta: -roundMoney(deltaInput.revenueReversed),
  };

  const keys = completedEvent.periodKeys;
  await Promise.all([
    upsertSummaryDelta(sale.storeId, 'daily', keys.daily, delta),
    upsertSummaryDelta(sale.storeId, 'monthly', keys.monthly, delta),
    upsertSummaryDelta(sale.storeId, 'yearly', keys.yearly, delta),
  ]);

  cache.del(`analytics:summary:${sale.storeId}`);
  return { applied: true };
}

export async function getStoreSummaries(
  storeId: string,
  periodType?: 'daily' | 'monthly' | 'yearly'
): Promise<SalesSummaryDoc[]> {
  return cache.getOrSet(
    `summary:docs:${storeId}:${periodType || 'all'}`,
    async () => {
      const { nativeDb, isUsingRemoteMongo, localDb } = getDbContext();
      if (isUsingRemoteMongo && nativeDb) {
        const query: any = buildStoreQuery(storeId);
        if (periodType) query.periodType = periodType;
        const docs = await nativeDb.collection<any>('sales_summaries').find(query).sort({ periodKey: 1 }).toArray();
        return docs.map((d: any) => normalizeDoc<SalesSummaryDoc>(d));
      }
      return (localDb.sales_summaries || [])
        .filter((s) => s.storeId === storeId && (!periodType || s.periodType === periodType))
        .sort((a, b) => a.periodKey.localeCompare(b.periodKey))
        .map((s) => normalizeDoc<SalesSummaryDoc>(s));
    },
    60000
  );
}

export async function getAppliedEventsForStore(storeId: string): Promise<SummaryAppliedEventDoc[]> {
  const { nativeDb, isUsingRemoteMongo, localDb } = getDbContext();
  if (isUsingRemoteMongo && nativeDb) {
    const docs = await nativeDb.collection<any>('summary_applied_events').find(buildStoreQuery(storeId)).toArray();
    return docs.map((d: any) => normalizeDoc<SummaryAppliedEventDoc>(d));
  }
  return (localDb.summary_applied_events || [])
    .filter((e) => e.storeId === storeId)
    .map((e) => normalizeDoc<SummaryAppliedEventDoc>(e));
}

async function getAppliedEventIdSetForStore(storeId: string): Promise<Set<string>> {
  const { nativeDb, isUsingRemoteMongo, localDb } = getDbContext();
  if (isUsingRemoteMongo && nativeDb) {
    const docs = await nativeDb
      .collection<any>('summary_applied_events')
      .find(buildStoreQuery(storeId), { projection: { _id: 1 } })
      .toArray();
    return new Set(docs.map((d: any) => String(d._id)));
  }
  return new Set((localDb.summary_applied_events || []).filter((e) => e.storeId === storeId).map((e) => String(e._id)));
}

export async function backfillStoreSummaries(storeId: string): Promise<{ processed: number; newlyApplied: number }> {
  const cleanKey = `summary:backfill_clean:${storeId}`;
  if (cache.get<boolean>(cleanKey)) {
    return { processed: 0, newlyApplied: 0 };
  }

  const store = await StoreRepo.getStore(storeId);
  const tz = validateTimezone(store?.timezone);
  const [sales, products, appliedIds] = await Promise.all([
    SalesRepo.getAll(storeId),
    ProductsRepo.getAll(storeId),
    getAppliedEventIdSetForStore(storeId),
  ]);
  const productCostMap = new Map(products.map((p) => [p._id, Number(p.costPrice) || 0]));

  const enrichSale = (sale: SaleDoc): SaleDoc => ({
    ...sale,
    items: (sale.items || []).map((item) => ({
      ...item,
      costPrice:
        typeof item.costPrice === 'number' && item.costPrice >= 0
          ? item.costPrice
          : (productCostMap.get(item.productId) ?? 0),
    })),
  });

  let newlyApplied = 0;
  for (const sale of sales) {
    const completedId = `${storeId}:${sale._id}:completed`;
    const refundedId = `${storeId}:${sale._id}:refunded`;

    if (sale.status === 'completed') {
      if (appliedIds.has(completedId)) continue;
      const res = await recordSaleCompleted(enrichSale(sale), tz);
      if (res.applied) newlyApplied++;
      appliedIds.add(completedId);
    } else if (sale.status === 'partially_refunded') {
      const records = sale.refundRecords || [];
      const needsCompleted = !appliedIds.has(completedId);
      const missingRecords = records.filter((r) => !appliedIds.has(`${storeId}:${sale._id}:partial:${r.id}`));
      if (!needsCompleted && missingRecords.length === 0) continue;

      const enrichedSale = enrichSale(sale);
      if (needsCompleted) {
        const resComp = await recordSaleCompleted({ ...enrichedSale, status: 'completed' }, tz);
        if (resComp.applied) newlyApplied++;
        appliedIds.add(completedId);
      }
      for (const r of missingRecords) {
        const resPart = await recordPartialSaleRefunded(
          enrichedSale,
          {
            recordId: r.id,
            revenueReversed: Number(r.returnAmount) || 0,
            profitReversed: Number(r.profitReversed) || 0,
            costRecovered: Number(r.costRecovered) || 0,
            taxReversed: Number(r.taxReversed) || 0,
            discountReversed: Number(r.discountReversed) || 0,
            itemsReturned: (r.returnedItems || []).reduce((acc, it) => acc + (Number(it.quantity) || 0), 0),
            becameFullyRefunded: Boolean(r.becameFullyRefunded),
          },
          tz
        );
        if (resPart.applied) newlyApplied++;
        appliedIds.add(`${storeId}:${sale._id}:partial:${r.id}`);
      }
    } else if (sale.status === 'refunded' || sale.status === 'cancelled') {
      if (sale.refundRecords && sale.refundRecords.length > 0) {
        const records = sale.refundRecords;
        const needsCompleted = !appliedIds.has(completedId);
        const missingRecords = records.filter((r) => !appliedIds.has(`${storeId}:${sale._id}:partial:${r.id}`));
        const cancelEventId = `${storeId}:${sale._id}:partial:cancel_${sale._id}`;
        const needsCancel = sale.status === 'cancelled' && !appliedIds.has(cancelEventId);
        if (!needsCompleted && missingRecords.length === 0 && !needsCancel) continue;

        const enrichedSale = enrichSale(sale);
        if (needsCompleted) {
          const resComp = await recordSaleCompleted({ ...enrichedSale, status: 'completed' }, tz);
          if (resComp.applied) newlyApplied++;
          appliedIds.add(completedId);
        }
        for (const r of missingRecords) {
          const resPart = await recordPartialSaleRefunded(
            enrichedSale,
            {
              recordId: r.id,
              revenueReversed: Number(r.returnAmount) || 0,
              profitReversed: Number(r.profitReversed) || 0,
              costRecovered: Number(r.costRecovered) || 0,
              taxReversed: Number(r.taxReversed) || 0,
              discountReversed: Number(r.discountReversed) || 0,
              itemsReturned: (r.returnedItems || []).reduce((acc, it) => acc + (Number(it.quantity) || 0), 0),
              becameFullyRefunded: Boolean(r.becameFullyRefunded),
            },
            tz
          );
          if (resPart.applied) newlyApplied++;
          appliedIds.add(`${storeId}:${sale._id}:partial:${r.id}`);
        }
        if (needsCancel) {
          const alreadyRefunded = Number(enrichedSale.refundedTotal) || 0;
          const remainingRevenue = Math.max(0, roundMoney((enrichedSale.total || 0) - alreadyRefunded));
          const prevTaxRev = sale.refundRecords.reduce((acc, r) => acc + (Number(r.taxReversed) || 0), 0);
          const prevDiscRev = sale.refundRecords.reduce((acc, r) => acc + (Number(r.discountReversed) || 0), 0);
          const remTax = Math.max(0, roundMoney((enrichedSale.taxAmount || 0) - prevTaxRev));
          const remDiscount = Math.max(0, roundMoney((enrichedSale.discountAmount || 0) - prevDiscRev));
          let remCost = 0;
          let remItems = 0;
          for (const item of enrichedSale.items || []) {
            const prevRet = Math.max(0, Number(item.returnedQuantity) || 0);
            const q = Math.max(0, (Number(item.quantity) || 0) - prevRet);
            const unitCost = typeof item.costPrice === 'number' && item.costPrice >= 0 ? item.costPrice : 0;
            remCost += unitCost * q;
            remItems += q;
          }
          remCost = roundMoney(remCost);
          const remProfit = roundMoney(remainingRevenue - remTax - remCost);
          const resCancel = await recordPartialSaleRefunded(
            enrichedSale,
            {
              recordId: `cancel_${enrichedSale._id}`,
              revenueReversed: remainingRevenue,
              profitReversed: remProfit,
              costRecovered: remCost,
              taxReversed: remTax,
              discountReversed: remDiscount,
              itemsReturned: remItems,
              becameFullyRefunded: true,
            },
            tz
          );
          if (resCancel.applied) newlyApplied++;
          appliedIds.add(cancelEventId);
        }
      } else {
        if (!appliedIds.has(completedId) || appliedIds.has(refundedId)) continue;
        const res = await recordSaleRefunded(sale, tz);
        if (res.applied) newlyApplied++;
        appliedIds.add(refundedId);
      }
    }
  }

  cache.set(cleanKey, true, 120000);
  return { processed: sales.length, newlyApplied };
}

export async function getDashboardAnalytics(storeId: string) {
  return cache.getOrSet(`analytics:summary:${storeId}`, async () => {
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
    const includeProfit = Boolean(planDef.features.profit_analytics);
    const retentionDays =
      store.subscription?.customLimits && typeof store.subscription?.retentionDays === 'number'
        ? Math.max(1, store.subscription.retentionDays)
        : planDef.limits.retentionDays;

    // Ensure any detailed sales not yet aggregated are idempotently synced
    await backfillStoreSummaries(storeId);

    const [allSummaries, detailedSales] = await Promise.all([
      getStoreSummaries(storeId),
      SalesRepo.getAll(storeId),
    ]);

  const now = new Date();
  const todayParts = getDatePartsInTimezone(now, tz);
  const yesterdayDate = new Date(now.getTime() - 86400000);
  const yesterdayParts = getDatePartsInTimezone(yesterdayDate, tz);

  // Previous month key
  const prevMonthNum = todayParts.month === 1 ? 12 : todayParts.month - 1;
  const prevMonthYear = todayParts.month === 1 ? todayParts.year - 1 : todayParts.year;
  const lastMonthKey = `${prevMonthYear}-${String(prevMonthNum).padStart(2, '0')}`;

  const cutoffDate = new Date(now.getTime() - retentionDays * 86400000);
  const cutoffParts = getDatePartsInTimezone(cutoffDate, tz);

  const dailyList = allSummaries.filter((s) => s.periodType === 'daily');
  const monthlyList = allSummaries.filter((s) => s.periodType === 'monthly');
  const yearlyList = allSummaries.filter((s) => s.periodType === 'yearly');

  const emptyBucket = (periodKey: string) => ({
    periodKey,
    totalRevenue: 0,
    totalProfit: includeProfit ? 0 : null,
    totalCost: includeProfit ? 0 : null,
    totalTax: 0,
    totalDiscount: 0,
    totalTransactions: 0,
    totalItemsSold: 0,
    paymentBreakdown: { Cash: 0, bKash: 0, Nagad: 0, Card: 0, Due: 0 } as Record<string, number>,
  });

  const formatBucket = (doc: SalesSummaryDoc | undefined, fallbackKey: string) => {
    if (!doc) return emptyBucket(fallbackKey);
    return {
      periodKey: doc.periodKey,
      totalRevenue: roundMoney(doc.totalRevenue),
      totalProfit: includeProfit ? roundMoney(doc.totalProfit) : null,
      totalCost: includeProfit ? roundMoney(doc.totalCost) : null,
      totalTax: roundMoney(doc.totalTax),
      totalDiscount: roundMoney(doc.totalDiscount),
      totalTransactions: Math.max(0, Number(doc.totalTransactions) || 0),
      totalItemsSold: Math.max(0, Number(doc.totalItemsSold) || 0),
      paymentBreakdown: doc.paymentBreakdown || {},
    };
  };

  const todaySummary = formatBucket(
    dailyList.find((d) => d.periodKey === todayParts.dailyKey),
    todayParts.dailyKey
  );
  const yesterdaySummary = formatBucket(
    dailyList.find((d) => d.periodKey === yesterdayParts.dailyKey),
    yesterdayParts.dailyKey
  );
  const thisMonthSummary = formatBucket(
    monthlyList.find((m) => m.periodKey === todayParts.monthlyKey),
    todayParts.monthlyKey
  );
  const lastMonthSummary = formatBucket(
    monthlyList.find((m) => m.periodKey === lastMonthKey),
    lastMonthKey
  );
  const thisYearSummary = formatBucket(
    yearlyList.find((y) => y.periodKey === todayParts.yearlyKey),
    todayParts.yearlyKey
  );

  // Aggregate All-Time from permanent yearly summaries (never from deleted sales!)
  const allTimePaymentBreakdown: Record<string, number> = { Cash: 0, bKash: 0, Nagad: 0, Card: 0, Due: 0 };
  let allTimeRevenue = 0;
  let allTimeProfit = 0;
  let allTimeCost = 0;
  let allTimeTax = 0;
  let allTimeDiscount = 0;
  let allTimeTransactions = 0;
  let allTimeItemsSold = 0;

  for (const y of yearlyList) {
    allTimeRevenue += Number(y.totalRevenue) || 0;
    allTimeProfit += Number(y.totalProfit) || 0;
    allTimeCost += Number(y.totalCost) || 0;
    allTimeTax += Number(y.totalTax) || 0;
    allTimeDiscount += Number(y.totalDiscount) || 0;
    allTimeTransactions += Number(y.totalTransactions) || 0;
    allTimeItemsSold += Number(y.totalItemsSold) || 0;
    for (const [k, v] of Object.entries(y.paymentBreakdown || {})) {
      allTimePaymentBreakdown[k] = roundMoney((allTimePaymentBreakdown[k] || 0) + (Number(v) || 0));
    }
  }

  // Track which dates still have detailed sales records vs archived-only summary records
  const detailedDailyKeySet = new Set(
    detailedSales
      .filter((s) => s.status !== 'cancelled')
      .map((s) => getDatePartsInTimezone(s.createdAt, tz).dailyKey)
  );

  const dailySeries = dailyList.map((d) => {
    const hasDetailed = detailedDailyKeySet.has(d.periodKey);
    const isArchivedOnly = d.periodKey < cutoffParts.dailyKey || !hasDetailed;
    return {
      ...formatBucket(d, d.periodKey),
      source: isArchivedOnly && d.periodKey < cutoffParts.dailyKey ? 'archived_summary' : 'detailed_and_summary',
      hasDetailedRecords: hasDetailed,
    };
  });

  const monthlySeries = monthlyList.map((m) => ({
    ...formatBucket(m, m.periodKey),
    hasArchivedPeriods: m.periodKey < cutoffParts.monthlyKey,
  }));

  const yearlySeries = yearlyList.map((y) => ({
    ...formatBucket(y, y.periodKey),
    hasArchivedPeriods: y.periodKey <= cutoffParts.yearlyKey && dailySeries.some((d) => d.source === 'archived_summary' && d.periodKey.startsWith(y.periodKey)),
  }));

  const archivedSummaryDaysCount = dailySeries.filter((d) => d.source === 'archived_summary' && d.totalTransactions > 0).length;
  const archivedSummaryTransactions = dailySeries
    .filter((d) => d.source === 'archived_summary')
    .reduce((acc, d) => acc + d.totalTransactions, 0);
  const archivedSummaryRevenue = roundMoney(
    dailySeries.filter((d) => d.source === 'archived_summary').reduce((acc, d) => acc + d.totalRevenue, 0)
  );

  const oldestDetailedSale =
    detailedSales.length > 0
      ? detailedSales.reduce((min, s) => (s.createdAt < min ? s.createdAt : min), detailedSales[0].createdAt)
      : null;

  return {
    storeId,
    timezone: tz,
    planId: planDef.planId,
    planName: planDef.name,
    profitAnalyticsLocked: !includeProfit,
    today: todaySummary,
    yesterday: yesterdaySummary,
    thisMonth: thisMonthSummary,
    lastMonth: lastMonthSummary,
    thisYear: thisYearSummary,
    allTime: {
      periodKey: 'all_time',
      totalRevenue: roundMoney(allTimeRevenue),
      totalProfit: includeProfit ? roundMoney(allTimeProfit) : null,
      totalCost: includeProfit ? roundMoney(allTimeCost) : null,
      totalTax: roundMoney(allTimeTax),
      totalDiscount: roundMoney(allTimeDiscount),
      totalTransactions: Math.max(0, allTimeTransactions),
      totalItemsSold: Math.max(0, allTimeItemsSold),
      paymentBreakdown: allTimePaymentBreakdown,
    },
    dailySeries,
    monthlySeries,
    yearlySeries,
    historyMeta: {
      retentionDays,
      cutoffIso: cutoffDate.toISOString(),
      cutoffDateKey: cutoffParts.dailyKey,
      detailedSalesCount: detailedSales.length,
      oldestDetailedDate: oldestDetailedSale,
      archivedSummaryDaysCount,
      archivedSummaryTransactions,
      archivedSummaryRevenue,
      hasArchivedSummaries: archivedSummaryDaysCount > 0,
    },
  };
  }, 45000);
}

// Register lifecycle hooks in db.ts so every SaleRepo.create/refund/partialRefund/exchange/cancel updates permanent summaries
registerSaleLifecycleHooks({
  onSaleCompleted: async (sale) => {
    await recordSaleCompleted(sale);
  },
  onSaleRefunded: async (sale) => {
    await recordSaleRefunded(sale);
  },
  onPartialSaleRefunded: async (sale, delta) => {
    await recordPartialSaleRefunded(sale, delta);
  },
});
