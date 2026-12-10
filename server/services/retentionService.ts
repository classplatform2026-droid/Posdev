import {
  getDbContext,
  normalizeDoc,
  buildStoreQuery,
  StoreRepo,
  SalesRepo,
  AuditRepo,
  type SaleDoc,
  type RetentionLogDoc,
} from '../db.ts';
import {
  resolveAndSyncStoreSubscription,
  getDatePartsInTimezone,
  validateTimezone,
} from './subscriptionService.ts';
import {
  recordSaleCompleted,
  recordSaleRefunded,
  recordPartialSaleRefunded,
  getStoreSummaries,
  getAppliedEventsForStore,
  computeSaleMetrics,
  roundMoney,
} from './salesSummaryService.ts';
import { cache } from '../cache.ts';

export interface RetentionRunOptions {
  now?: Date;
  simulateSummaryFailure?: boolean;
  simulateVerificationMismatch?: boolean;
}

export interface RetentionRunResult {
  storeId: string;
  planId: 'plan_free' | 'plan_standard';
  retentionDays: number;
  cutoffDate: string;
  verifiedCount: number;
  deletedCount: number;
  status: 'completed' | 'aborted' | 'skipped';
  error?: string;
}

async function saveRetentionLog(log: RetentionLogDoc): Promise<void> {
  const { nativeDb, isUsingRemoteMongo, localDb, saveLocalDb } = getDbContext();
  if (isUsingRemoteMongo && nativeDb) {
    await nativeDb.collection<any>('retention_logs').insertOne(log);
    return;
  }
  if (!localDb.retention_logs) localDb.retention_logs = [];
  localDb.retention_logs.unshift(log);
  saveLocalDb();
}

export async function getRetentionLogs(storeId?: string, limit = 50): Promise<RetentionLogDoc[]> {
  const { nativeDb, isUsingRemoteMongo, localDb } = getDbContext();
  if (isUsingRemoteMongo && nativeDb) {
    const query = storeId ? buildStoreQuery(storeId) : {};
    const docs = await nativeDb
      .collection<any>('retention_logs')
      .find(query)
      .sort({ executedAt: -1 })
      .limit(limit)
      .toArray();
    return docs.map((d: any) => normalizeDoc<RetentionLogDoc>(d));
  }
  return (localDb.retention_logs || [])
    .filter((l) => !storeId || l.storeId === storeId)
    .sort((a, b) => new Date(b.executedAt).getTime() - new Date(a.executedAt).getTime())
    .slice(0, limit)
    .map((l) => normalizeDoc<RetentionLogDoc>(l));
}

export async function purgeRetentionLogsOlderThanDays(days = 90): Promise<number> {
  const cutoffIso = new Date(Date.now() - Math.max(1, days) * 86400000).toISOString();
  const { nativeDb, isUsingRemoteMongo, localDb, saveLocalDb } = getDbContext();
  if (isUsingRemoteMongo && nativeDb) {
    const res = await nativeDb.collection<any>('retention_logs').deleteMany({ executedAt: { $lt: cutoffIso } });
    return res.deletedCount || 0;
  }
  const before = (localDb.retention_logs || []).length;
  localDb.retention_logs = (localDb.retention_logs || []).filter((l) => (l.executedAt || '') >= cutoffIso);
  const removed = before - localDb.retention_logs.length;
  if (removed > 0) saveLocalDb();
  return removed;
}

async function deleteExpiredDetailedSales(storeId: string, saleIds: string[]): Promise<number> {
  if (saleIds.length === 0) return 0;
  const { nativeDb, isUsingRemoteMongo, localDb, saveLocalDb } = getDbContext();
  const idSet = new Set(saleIds);

  if (isUsingRemoteMongo && nativeDb) {
    const res = await nativeDb.collection<any>('sales').deleteMany({
      ...buildStoreQuery(storeId),
      _id: { $in: saleIds },
    });
    cache.invalidateSales(storeId);
    cache.del(`analytics:summary:${storeId}`);
    return res.deletedCount || 0;
  }

  const before = localDb.sales.length;
  localDb.sales = localDb.sales.filter((s) => !(s.storeId === storeId && idSet.has(s._id)));
  const deleted = before - localDb.sales.length;
  if (deleted > 0) saveLocalDb();
  cache.invalidateSales(storeId);
  cache.del(`analytics:summary:${storeId}`);
  return deleted;
}

export async function runRetentionForStore(
  storeId: string,
  options: RetentionRunOptions = {}
): Promise<RetentionRunResult> {
  const rawStore = await StoreRepo.getStore(storeId);
  if (!rawStore) {
    throw new Error(`Store "${storeId}" not found.`);
  }

  const now = options.now || new Date();
  const { store, planDef } = await resolveAndSyncStoreSubscription(rawStore, { persistDowngrade: true });
  const retentionDays =
    store.subscription?.customLimits && typeof store.subscription?.retentionDays === 'number'
      ? Math.max(1, store.subscription.retentionDays)
      : planDef.limits.retentionDays;
  const cutoffDate = new Date(now.getTime() - retentionDays * 86400000);
  const cutoffIso = cutoffDate.toISOString();
  const tz = validateTimezone(store.timezone);

  const allSales = await SalesRepo.getAll(storeId);
  const expiringSales: SaleDoc[] = allSales.filter((sale) => {
    const createdMs = new Date(sale.createdAt).getTime();
    return !isNaN(createdMs) && createdMs < cutoffDate.getTime();
  });

  if (expiringSales.length === 0) {
    return {
      storeId,
      planId: planDef.planId,
      retentionDays,
      cutoffDate: cutoffIso,
      verifiedCount: 0,
      deletedCount: 0,
      status: 'skipped',
    };
  }

  try {
    // 1. Ensure summaries are generated for every expiring sale before any deletion
    if (options.simulateSummaryFailure) {
      throw new Error('Simulated summary generation failure: aborting detailed sales retention cleanup.');
    }

    for (const sale of expiringSales) {
      if (sale.status === 'completed') {
        await recordSaleCompleted(sale, tz);
      } else if (sale.status === 'partially_refunded') {
        await recordSaleCompleted({ ...sale, status: 'completed' }, tz);
        for (const r of sale.refundRecords || []) {
          await recordPartialSaleRefunded(
            sale,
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
        }
      } else if (sale.status === 'refunded' || sale.status === 'cancelled') {
        if (sale.refundRecords && sale.refundRecords.length > 0) {
          await recordSaleCompleted({ ...sale, status: 'completed' }, tz);
          for (const r of sale.refundRecords) {
            await recordPartialSaleRefunded(
              sale,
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
          }
          if (sale.status === 'cancelled') {
            const alreadyRefunded = Number(sale.refundedTotal) || 0;
            const remainingRevenue = Math.max(0, roundMoney((sale.total || 0) - alreadyRefunded));
            const prevTaxRev = sale.refundRecords.reduce((acc, r) => acc + (Number(r.taxReversed) || 0), 0);
            const prevDiscRev = sale.refundRecords.reduce((acc, r) => acc + (Number(r.discountReversed) || 0), 0);
            const remTax = Math.max(0, roundMoney((sale.taxAmount || 0) - prevTaxRev));
            const remDiscount = Math.max(0, roundMoney((sale.discountAmount || 0) - prevDiscRev));
            let remCost = 0;
            let remItems = 0;
            for (const item of sale.items || []) {
              const prevRet = Math.max(0, Number(item.returnedQuantity) || 0);
              const q = Math.max(0, (Number(item.quantity) || 0) - prevRet);
              const unitCost = typeof item.costPrice === 'number' && item.costPrice >= 0 ? item.costPrice : 0;
              remCost += unitCost * q;
              remItems += q;
            }
            remCost = roundMoney(remCost);
            const remProfit = roundMoney(remainingRevenue - remTax - remCost);
            await recordPartialSaleRefunded(
              sale,
              {
                recordId: `cancel_${sale._id}`,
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
          }
        } else {
          await recordSaleRefunded(sale, tz);
        }
      }
    }

    // 2. Verify that summaries exist and totals reconcile accurately
    if (options.simulateVerificationMismatch) {
      throw new Error('Simulated summary total verification mismatch: aborting detailed sales retention cleanup.');
    }

    const [summaries, appliedEvents] = await Promise.all([
      getStoreSummaries(storeId),
      getAppliedEventsForStore(storeId),
    ]);

    const eventMap = new Map(appliedEvents.map((e) => [e._id, e]));
    const summaryMap = new Map(summaries.map((s) => [`${s.periodType}:${s.periodKey}`, s]));

    let expiringRevenue = 0;
    let expiringProfit = 0;
    let expiringTransactions = 0;
    const touchedDailyKeys = new Set<string>();
    const touchedMonthlyKeys = new Set<string>();
    const touchedYearlyKeys = new Set<string>();

    for (const sale of expiringSales) {
      const keys = getDatePartsInTimezone(sale.createdAt, tz);
      if (sale.status === 'completed') {
        const completedEv = eventMap.get(`${storeId}:${sale._id}:completed`);
        if (!completedEv) {
          throw new Error(`Summary verification failed: missing applied event for completed sale ${sale._id}.`);
        }
        const metrics = computeSaleMetrics(sale);
        if (Math.abs(completedEv.amount - metrics.revenue) > 0.05) {
          throw new Error(`Summary verification failed: revenue mismatch on sale ${sale._id}.`);
        }
        expiringRevenue += metrics.revenue;
        expiringProfit += metrics.profit;
        expiringTransactions += 1;
        touchedDailyKeys.add(keys.dailyKey);
        touchedMonthlyKeys.add(keys.monthlyKey);
        touchedYearlyKeys.add(keys.yearlyKey);
      } else if (sale.status === 'partially_refunded') {
        const completedEv = eventMap.get(`${storeId}:${sale._id}:completed`);
        if (!completedEv) {
          throw new Error(`Summary verification failed: missing completed event for partial sale ${sale._id}.`);
        }
        const records = sale.refundRecords || [];
        for (const r of records) {
          if (!eventMap.get(`${storeId}:${sale._id}:partial:${r.id}`)) {
            throw new Error(`Summary verification failed: missing partial refund event ${r.id} for sale ${sale._id}.`);
          }
        }
        const metrics = computeSaleMetrics(sale);
        const refundedRev = records.reduce((acc, r) => acc + (Number(r.returnAmount) || 0), 0);
        const profitRev = records.reduce((acc, r) => acc + (Number(r.profitReversed) || 0), 0);
        const becameFull = records.some((r) => Boolean(r.becameFullyRefunded));
        expiringRevenue += roundMoney(metrics.revenue - refundedRev);
        expiringProfit += roundMoney(metrics.profit - profitRev);
        expiringTransactions += becameFull ? 0 : 1;
        touchedDailyKeys.add(keys.dailyKey);
        touchedMonthlyKeys.add(keys.monthlyKey);
        touchedYearlyKeys.add(keys.yearlyKey);
      } else if (sale.status === 'refunded') {
        const completedEv = eventMap.get(`${storeId}:${sale._id}:completed`);
        const refundedEv = eventMap.get(`${storeId}:${sale._id}:refunded`);
        if (completedEv && !refundedEv) {
          const records = sale.refundRecords || [];
          const hasAllPartial =
            records.length > 0 && records.every((r) => Boolean(eventMap.get(`${storeId}:${sale._id}:partial:${r.id}`)));
          if (!hasAllPartial) {
            throw new Error(`Summary verification failed: refunded sale ${sale._id} is missing its reversal summary event.`);
          }
        }
        if (completedEv) {
          touchedDailyKeys.add(keys.dailyKey);
          touchedMonthlyKeys.add(keys.monthlyKey);
          touchedYearlyKeys.add(keys.yearlyKey);
        }
      } else if (sale.status === 'cancelled') {
        const completedEv = eventMap.get(`${storeId}:${sale._id}:completed`);
        if (completedEv) {
          const refundedEv = eventMap.get(`${storeId}:${sale._id}:refunded`);
          const cancelPartialEv = eventMap.get(`${storeId}:${sale._id}:partial:cancel_${sale._id}`);
          if (!refundedEv && !cancelPartialEv) {
            throw new Error(`Summary verification failed: cancelled sale ${sale._id} still counted in summary.`);
          }
          touchedDailyKeys.add(keys.dailyKey);
          touchedMonthlyKeys.add(keys.monthlyKey);
          touchedYearlyKeys.add(keys.yearlyKey);
        }
      }
    }

    // Reconcile each touched summary bucket against the sum of applied ledger events
    const verifyBuckets = (periodType: 'daily' | 'monthly' | 'yearly', keys: Set<string>) => {
      for (const periodKey of keys) {
        const summaryDoc = summaryMap.get(`${periodType}:${periodKey}`);
        if (!summaryDoc) {
          throw new Error(`Summary verification failed: missing ${periodType} summary document for ${periodKey}.`);
        }
        const matchingEvents = appliedEvents.filter((e) => e.periodKeys[periodType] === periodKey);
        const expectedRevenue = matchingEvents.reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
        const expectedProfit = matchingEvents.reduce((acc, e) => acc + (Number(e.profit) || 0), 0);
        const expectedTx = matchingEvents.reduce(
          (acc, e) => acc + (typeof e.transactionsDelta === 'number' ? e.transactionsDelta : e.eventType === 'completed' ? 1 : -1),
          0
        );

        if (
          Math.abs(summaryDoc.totalRevenue - expectedRevenue) > 0.05 ||
          Math.abs(summaryDoc.totalProfit - expectedProfit) > 0.05 ||
          summaryDoc.totalTransactions !== expectedTx
        ) {
          throw new Error(
            `Summary verification mismatch on ${periodType}:${periodKey} (summary rev=${summaryDoc.totalRevenue} vs ledger=${expectedRevenue}).`
          );
        }
      }
    };

    verifyBuckets('daily', touchedDailyKeys);
    verifyBuckets('monthly', touchedMonthlyKeys);
    verifyBuckets('yearly', touchedYearlyKeys);

    // 3. Preserve accounting & audit trail before executing deletion
    const auditSummary = {
      expiringRevenue: roundMoney(expiringRevenue),
      expiringProfit: roundMoney(expiringProfit),
      expiringTransactions,
      periodKeysVerified: [...touchedDailyKeys].sort(),
    };

    // 4. Only after verification succeeds, delete expired detailed records
    const saleIdsToDelete = expiringSales.map((s) => s._id);
    const deletedCount = await deleteExpiredDetailedSales(storeId, saleIdsToDelete);

    const logDoc: RetentionLogDoc = {
      _id: `ret_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      storeId,
      executedAt: new Date().toISOString(),
      planId: planDef.planId,
      retentionDays,
      cutoffDate: cutoffIso,
      verifiedCount: expiringSales.length,
      deletedCount,
      status: 'completed',
      auditSummary,
    };
    await saveRetentionLog(logDoc);

    await AuditRepo.log({
      storeId,
      userId: 'system_retention_cron',
      userName: 'Data Retention Engine',
      action: 'RETENTION_PURGE_COMPLETED',
      targetStoreId: storeId,
      newValue: {
        planId: planDef.planId,
        retentionDays,
        cutoffDate: cutoffIso,
        deletedCount,
        auditSummary,
      },
      details: `Purged ${deletedCount} expired detailed sale(s) older than ${retentionDays} days (${planDef.name} plan) after verifying permanent summaries.`,
    });

    return {
      storeId,
      planId: planDef.planId,
      retentionDays,
      cutoffDate: cutoffIso,
      verifiedCount: expiringSales.length,
      deletedCount,
      status: 'completed',
    };
  } catch (err: any) {
    const errorMsg = err?.message || 'Unknown summary verification error.';
    const abortedLog: RetentionLogDoc = {
      _id: `ret_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      storeId,
      executedAt: new Date().toISOString(),
      planId: planDef.planId,
      retentionDays,
      cutoffDate: cutoffIso,
      verifiedCount: expiringSales.length,
      deletedCount: 0,
      status: 'aborted',
      error: errorMsg,
    };
    await saveRetentionLog(abortedLog);

    await AuditRepo.log({
      storeId,
      userId: 'system_retention_cron',
      userName: 'Data Retention Engine',
      action: 'RETENTION_PURGE_ABORTED',
      targetStoreId: storeId,
      newValue: { error: errorMsg, expiringSalesCount: expiringSales.length },
      details: `Aborted detailed sales cleanup for "${store.name}": ${errorMsg}`,
    });

    return {
      storeId,
      planId: planDef.planId,
      retentionDays,
      cutoffDate: cutoffIso,
      verifiedCount: expiringSales.length,
      deletedCount: 0,
      status: 'aborted',
      error: errorMsg,
    };
  }
}

export async function runRetentionSweep(options: RetentionRunOptions = {}): Promise<{
  storesChecked: number;
  results: RetentionRunResult[];
}> {
  const stores = await StoreRepo.getAllStores();
  const results: RetentionRunResult[] = [];
  for (const store of stores) {
    const res = await runRetentionForStore(store._id, options);
    results.push(res);
  }
  return { storesChecked: stores.length, results };
}
