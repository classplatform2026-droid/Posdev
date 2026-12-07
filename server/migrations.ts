import {
  getDbContext,
  StoreRepo,
  AuditRepo,
  type PlanDoc,
  type StoreSubscription,
} from './db.ts';
import {
  PLAN_CATALOG,
  validateTimezone,
  resolveAndSyncStoreSubscription,
} from './services/subscriptionService.ts';
import { backfillStoreSummaries } from './services/salesSummaryService.ts';
import { cache } from './cache.ts';

let migrationRan = false;

export async function runSubscriptionMigrations(options: { force?: boolean } = {}): Promise<{
  plansSynced: boolean;
  storesMigrated: number;
  summariesBackfilled: number;
}> {
  if (migrationRan && !options.force) {
    return { plansSynced: false, storesMigrated: 0, summariesBackfilled: 0 };
  }

  const { nativeDb, isUsingRemoteMongo, localDb, saveLocalDb } = getDbContext();
  const nowIso = new Date().toISOString();

  // 1. Upsert official Free (0) and Standard (399) plans and deactivate legacy plan_trial
  const officialPlans: PlanDoc[] = [
    {
      _id: 'plan_free',
      name: 'Free',
      price: 0,
      billingPeriod: 'month',
      status: 'active',
      staffLimit: PLAN_CATALOG.plan_free.limits.staff,
      productLimit: PLAN_CATALOG.plan_free.limits.products,
      customerLimit: PLAN_CATALOG.plan_free.limits.customers,
      monthlySalesLimit: PLAN_CATALOG.plan_free.limits.monthlySales,
      retentionDays: PLAN_CATALOG.plan_free.limits.retentionDays,
      popular: false,
      features: PLAN_CATALOG.plan_free.featureList.filter((f) => f.included).map((f) => f.label),
      featureFlags: PLAN_CATALOG.plan_free.features,
      updatedAt: nowIso,
    },
    {
      _id: 'plan_standard',
      name: 'Standard',
      price: 399,
      billingPeriod: 'month',
      status: 'active',
      staffLimit: PLAN_CATALOG.plan_standard.limits.staff,
      productLimit: PLAN_CATALOG.plan_standard.limits.products,
      customerLimit: PLAN_CATALOG.plan_standard.limits.customers,
      monthlySalesLimit: PLAN_CATALOG.plan_standard.limits.monthlySales,
      retentionDays: PLAN_CATALOG.plan_standard.limits.retentionDays,
      popular: true,
      features: PLAN_CATALOG.plan_standard.featureList.filter((f) => f.included).map((f) => f.label),
      featureFlags: PLAN_CATALOG.plan_standard.features,
      updatedAt: nowIso,
    },
  ];

  if (isUsingRemoteMongo && nativeDb) {
    for (const plan of officialPlans) {
      await nativeDb.collection<any>('plans').updateOne(
        { _id: plan._id },
        {
          $set: plan,
          $setOnInsert: { createdAt: nowIso },
        },
        { upsert: true }
      );
    }
    await nativeDb.collection<any>('plans').updateMany(
      { _id: { $nin: ['plan_free', 'plan_standard'] } },
      { $set: { status: 'inactive', updatedAt: nowIso } }
    );
  } else {
    const existingPlans = localDb.plans || [];
    const byId = new Map<string, PlanDoc>(existingPlans.map((p) => [p._id, p]));
    for (const plan of officialPlans) {
      const prev = byId.get(plan._id);
      byId.set(plan._id, {
        ...(prev || {}),
        ...plan,
        createdAt: prev?.createdAt || nowIso,
      });
    }
    for (const [id, p] of byId.entries()) {
      if (id !== 'plan_free' && id !== 'plan_standard') {
        byId.set(id, { ...p, status: 'inactive', updatedAt: nowIso });
      }
    }
    localDb.plans = Array.from(byId.values());
    saveLocalDb();
  }
  cache.invalidatePlans();

  // 2. Migrate existing stores safely without removing or corrupting existing business records
  const stores = await StoreRepo.getAllStores();
  let storesMigrated = 0;
  let summariesBackfilled = 0;

  for (const store of stores) {
    const sub = store.subscription;
    const rawPlan = (sub?.plan || '').toLowerCase();
    const isStandard =
      (rawPlan === 'standard' || sub?.planId === 'plan_standard') &&
      sub?.status !== 'expired' &&
      sub?.status !== 'cancelled' &&
      (!sub?.expiryDate || new Date(sub.expiryDate).getTime() > Date.now());

    const needsStorePatch =
      !store.timezone ||
      !sub ||
      (isStandard &&
        (sub.planId !== 'plan_standard' ||
          sub.productLimit !== 500 ||
          sub.customerLimit !== 300 ||
          sub.monthlySalesLimit !== -1 ||
          sub.retentionDays !== 150 ||
          sub.amount === 999)) ||
      (!isStandard &&
        (sub.plan !== 'Free' ||
          sub.planId !== 'plan_free' ||
          sub.productLimit !== 120 ||
          sub.customerLimit !== 30 ||
          sub.monthlySalesLimit !== 360 ||
          sub.retentionDays !== 60));

    if (needsStorePatch) {
      const tz = validateTimezone(store.timezone);
      if (isStandard && sub) {
        const migratedSub: StoreSubscription = {
          ...sub,
          plan: 'Standard',
          planId: 'plan_standard',
          status: 'active',
          subscriptionStatus: 'active',
          amount: sub.amount === 999 ? 399 : (sub.amount || 399),
          staffLimit: PLAN_CATALOG.plan_standard.limits.staff,
          productLimit: PLAN_CATALOG.plan_standard.limits.products,
          customerLimit: PLAN_CATALOG.plan_standard.limits.customers,
          monthlySalesLimit: PLAN_CATALOG.plan_standard.limits.monthlySales,
          retentionDays: PLAN_CATALOG.plan_standard.limits.retentionDays,
          createdAt: sub.createdAt || store.createdAt || nowIso,
          updatedAt: nowIso,
        };
        await StoreRepo.updateStore(store._id, { timezone: tz, subscription: migratedSub });
      } else {
        await StoreRepo.updateStore(store._id, { timezone: tz });
        await resolveAndSyncStoreSubscription({ ...store, timezone: tz }, { persistDowngrade: true });
      }
      storesMigrated++;
    }

    // 3. Idempotently backfill permanent sales summaries for each store
    const backfillRes = await backfillStoreSummaries(store._id);
    summariesBackfilled += backfillRes.newlyApplied;
  }

  if (storesMigrated > 0 || summariesBackfilled > 0) {
    await AuditRepo.log({
      storeId: 'platform',
      userId: 'system_migration',
      userName: 'Migration Runner',
      action: 'SUBSCRIPTION_MIGRATION_APPLIED',
      newValue: { storesMigrated, summariesBackfilled },
      details: `Synchronized Free/Standard plans, migrated ${storesMigrated} store(s), and backfilled ${summariesBackfilled} historical sale summary record(s).`,
    });
  }

  migrationRan = true;
  cache.invalidateStores();
  return { plansSynced: true, storesMigrated, summariesBackfilled };
}
