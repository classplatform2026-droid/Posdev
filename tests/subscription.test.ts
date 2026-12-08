import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import express from 'express';
import http from 'http';
import {
  initDatabase,
  closeDatabase,
  getDbContext,
  StoreRepo,
  ProductsRepo,
  CustomersRepo,
  SalesRepo,
  UsersRepo,
  PaymentsRepo,
  buildStoreQuery,
} from '../server/db.ts';
import { cache } from '../server/cache.ts';
import { generateToken } from '../server/auth.ts';
import { authRouter } from '../server/routes/authRoutes.ts';
import { posRouter } from '../server/routes/posRoutes.ts';
import { adminRouter } from '../server/routes/adminRoutes.ts';
import { subscriptionRouter } from '../server/routes/subscriptionRoutes.ts';
import {
  PLAN_CATALOG,
  getSubscriptionSnapshot,
  assertLimitAvailable,
  checkFeatureAccess,
  activateStandardSubscription,
  resolveAndSyncStoreSubscription,
} from '../server/services/subscriptionService.ts';
import {
  recordSaleCompleted,
  recordSaleRefunded,
  getDashboardAnalytics,
} from '../server/services/salesSummaryService.ts';
import { runRetentionForStore } from '../server/services/retentionService.ts';
import { verifyWebhookSignature } from '../server/services/paymentAdapter.ts';

let server: http.Server;
let baseUrl = '';
const createdStoreIds: string[] = [];

async function cleanupStore(storeId: string) {
  await StoreRepo.deleteStore(storeId);
  const { nativeDb, isUsingRemoteMongo, localDb, saveLocalDb } = getDbContext();
  if (isUsingRemoteMongo && nativeDb) {
    await nativeDb.collection('audit_logs').deleteMany(buildStoreQuery(storeId));
    await nativeDb.collection('admin_notices').deleteMany({ targetStoreId: storeId });
  } else {
    localDb.audit_logs = (localDb.audit_logs || []).filter((a) => a.storeId !== storeId);
    localDb.admin_notices = (localDb.admin_notices || []).filter((n) => n.targetStoreId !== storeId);
    saveLocalDb();
  }
}

async function createTestShop(opts: { name: string; plan?: 'Free' | 'Standard'; timezone?: string }) {
  const uniquePhone = `019${Date.now().toString().slice(-5)}${Math.floor(100 + Math.random() * 900)}`;
  const { store, owner } = await StoreRepo.createStoreWithAdmin({
    name: opts.name,
    branch: 'Test Branch',
    storeType: 'grocery',
    phone: uniquePhone,
    ownerName: `Owner ${opts.name}`,
    ownerEmail: `test_${Date.now()}_${Math.floor(Math.random() * 10000)}@shoppos-test.local`,
    plan: opts.plan || 'Free',
    timezone: opts.timezone || 'Asia/Dhaka',
    seedProducts: false,
  });
  createdStoreIds.push(store._id);
  const token = generateToken(owner);
  return { store, owner, token };
}

async function bulkSeedProducts(storeId: string, count: number, prefix = 'p') {
  const { nativeDb, isUsingRemoteMongo, localDb, saveLocalDb } = getDbContext();
  const nowIso = new Date().toISOString();
  const docs = Array.from({ length: count }, (_, i) => ({
    _id: `test_prod_${storeId}_${prefix}_${i}_${Math.random().toString(36).slice(2, 7)}`,
    storeId,
    name: `Test Product ${prefix} ${i + 1}`,
    sku: `SKU-${prefix}-${i}-${Math.random().toString(36).slice(2, 6)}`,
    barcode: `BC-${prefix}-${i}-${Math.random().toString(36).slice(2, 6)}`,
    category: 'General',
    storeType: 'grocery' as const,
    costPrice: 60,
    price: 100,
    stock: 500,
    lowStockThreshold: 5,
    unit: 'Pcs',
    iconType: 'package',
    color: 'blue',
    isArchived: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));

  if (isUsingRemoteMongo && nativeDb) {
    if (docs.length > 0) await nativeDb.collection<any>('products').insertMany(docs);
  } else {
    localDb.products.push(...docs);
    saveLocalDb();
  }
  cache.invalidateProducts(storeId);
  return docs;
}

async function bulkSeedCustomers(storeId: string, count: number, prefix = 'c') {
  const { nativeDb, isUsingRemoteMongo, localDb, saveLocalDb } = getDbContext();
  const nowIso = new Date().toISOString();
  const docs = Array.from({ length: count }, (_, i) => ({
    _id: `test_cust_${storeId}_${prefix}_${i}_${Math.random().toString(36).slice(2, 7)}`,
    storeId,
    name: `Customer ${prefix} ${i + 1}`,
    phone: `017${String(i).padStart(8, '0')}`,
    address: 'Dhaka',
    totalDue: 0,
    totalPaid: 0,
    transactions: [],
    isArchived: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));

  if (isUsingRemoteMongo && nativeDb) {
    if (docs.length > 0) await nativeDb.collection<any>('customers').insertMany(docs);
  } else {
    localDb.customers.push(...docs);
    saveLocalDb();
  }
  cache.invalidateCustomers(storeId);
  return docs;
}

async function bulkSeedSales(
  storeId: string,
  productId: string,
  count: number,
  createdAtIso: string,
  opts: { status?: 'completed' | 'cancelled' | 'refunded'; total?: number; costPrice?: number; unitPrice?: number; discountAmount?: number } = {}
) {
  const { nativeDb, isUsingRemoteMongo, localDb, saveLocalDb } = getDbContext();
  const unitPrice = opts.unitPrice ?? 100;
  const costPrice = opts.costPrice ?? 60;
  const discountAmount = opts.discountAmount ?? 0;
  const total = opts.total ?? unitPrice - discountAmount;
  const docs = Array.from({ length: count }, (_, i) => ({
    _id: `test_sale_${storeId}_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`,
    storeId,
    invoiceNo: `T-${Date.now().toString().slice(-4)}-${i}`,
    createdAt: createdAtIso,
    items: [
      {
        productId,
        productName: 'Test Item',
        quantity: 1,
        unitPrice,
        totalPrice: unitPrice,
        costPrice,
      },
    ],
    subtotal: unitPrice,
    discountType: 'flat' as const,
    discountValue: discountAmount,
    discountAmount,
    taxAmount: 0,
    total,
    paymentMethod: 'Cash' as const,
    amountReceived: total,
    changeGiven: 0,
    cashierName: 'Test Cashier',
    status: opts.status || ('completed' as const),
  }));

  if (isUsingRemoteMongo && nativeDb) {
    if (docs.length > 0) await nativeDb.collection<any>('sales').insertMany(docs);
  } else {
    localDb.sales.push(...docs);
    saveLocalDb();
  }
  cache.invalidateSales(storeId);
  return docs;
}

async function apiJson(path: string, token?: string, init: RequestInit = {}) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string>),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, { ...init, headers });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

describe('POS Pricing, Subscription Limits, Permanent Summary & Retention Suite', () => {
  before(async () => {
    await initDatabase();
    // Clean up any leftover test stores from interrupted test runs
    const existingStores = await StoreRepo.getAllStores();
    for (const s of existingStores) {
      if (
        s.name.endsWith(' Shop') ||
        s.name === 'Tenant A' ||
        s.name === 'Tenant A Renamed' ||
        s.name === 'Tenant B'
      ) {
        if (s.branch === 'Test Branch') {
          await cleanupStore(s._id).catch(() => {});
        }
      }
    }
    const app = express();
    app.use(
      express.json({
        verify: (req: any, _res, buf) => {
          req.rawBody = buf.toString('utf8');
        },
      })
    );
    app.use('/api/auth', authRouter);
    app.use('/api/admin', adminRouter);
    app.use('/api', subscriptionRouter);
    app.use('/api', posRouter);
    server = app.listen(0);
    const addr = server.address() as any;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    for (const id of createdStoreIds) {
      await cleanupStore(id).catch(() => {});
    }
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await closeDatabase();
  });

  test('1. Free plan product limit: 120 allowed, 121st blocked with PLAN_LIMIT_REACHED', async () => {
    const { store, token } = await createTestShop({ name: 'Free Product Limit Shop', plan: 'Free' });
    await bulkSeedProducts(store._id, 119, 'fp');

    // 120th via HTTP API should succeed
    const res120 = await apiJson('/api/products', token, {
      method: 'POST',
      body: JSON.stringify({
        name: 'Product 120',
        sku: `SKU-120-${Date.now()}`,
        barcode: `BC-120-${Date.now()}`,
        category: 'General',
        costPrice: 50,
        price: 80,
        stock: 10,
      }),
    });
    assert.equal(res120.status, 201);

    // 121st should fail with 403 PLAN_LIMIT_REACHED
    const res121 = await apiJson('/api/products', token, {
      method: 'POST',
      body: JSON.stringify({
        name: 'Product 121',
        sku: `SKU-121-${Date.now()}`,
        barcode: `BC-121-${Date.now()}`,
        category: 'General',
        costPrice: 50,
        price: 80,
        stock: 10,
      }),
    });
    assert.equal(res121.status, 403);
    assert.equal(res121.body.code, 'PLAN_LIMIT_REACHED');
    assert.equal(res121.body.resource, 'products');
    assert.equal(res121.body.limit, 120);
    assert.equal(res121.body.upgradeRequired, true);
  });

  test('2. Free plan customer limit: 30 allowed, 31st blocked', async () => {
    const { store, token } = await createTestShop({ name: 'Free Customer Limit Shop', plan: 'Free' });
    await bulkSeedCustomers(store._id, 29, 'fc');

    const res30 = await apiJson('/api/customers', token, {
      method: 'POST',
      body: JSON.stringify({ name: 'Customer 30', phone: '01899990030' }),
    });
    assert.equal(res30.status, 201);

    const res31 = await apiJson('/api/customers', token, {
      method: 'POST',
      body: JSON.stringify({ name: 'Customer 31', phone: '01899990031' }),
    });
    assert.equal(res31.status, 403);
    assert.equal(res31.body.code, 'PLAN_LIMIT_REACHED');
    assert.equal(res31.body.resource, 'customers');
    assert.equal(res31.body.limit, 30);
  });

  test('3. Free plan monthly sales limit in store timezone: 360 allowed (prev month excluded), 361st blocked', async () => {
    const { store, token } = await createTestShop({
      name: 'Free Sales Limit Shop',
      plan: 'Free',
      timezone: 'Asia/Dhaka',
    });
    const [prod] = await bulkSeedProducts(store._id, 1, 'fs');

    // Seed 20 sales in previous calendar month (must NOT count against current month)
    const now = new Date();
    const prevMonthDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15, 6, 0, 0));
    await bulkSeedSales(store._id, prod._id, 20, prevMonthDate.toISOString());

    // Seed 359 completed sales in current month
    await bulkSeedSales(store._id, prod._id, 359, now.toISOString());

    // 360th completed sale via API should succeed
    const res360 = await apiJson('/api/sales', token, {
      method: 'POST',
      body: JSON.stringify({
        items: [{ productId: prod._id, productName: prod.name, quantity: 1, unitPrice: 100, totalPrice: 100 }],
        subtotal: 100,
        discountType: 'flat',
        discountValue: 0,
        discountAmount: 0,
        taxAmount: 0,
        total: 100,
        paymentMethod: 'Cash',
        amountReceived: 100,
        changeGiven: 0,
      }),
    });
    assert.equal(res360.status, 201);

    // 361st sale in same calendar month must fail with 403 PLAN_LIMIT_REACHED
    const res361 = await apiJson('/api/sales', token, {
      method: 'POST',
      body: JSON.stringify({
        items: [{ productId: prod._id, productName: prod.name, quantity: 1, unitPrice: 100, totalPrice: 100 }],
        subtotal: 100,
        discountType: 'flat',
        discountValue: 0,
        discountAmount: 0,
        taxAmount: 0,
        total: 100,
        paymentMethod: 'Cash',
        amountReceived: 100,
        changeGiven: 0,
      }),
    });
    assert.equal(res361.status, 403);
    assert.equal(res361.body.code, 'PLAN_LIMIT_REACHED');
    assert.equal(res361.body.resource, 'monthlySales');
    assert.equal(res361.body.limit, 360);
  });

  test('4. Standard plan limits: 500 products, 300 customers, >360 monthly sales unlimited', async () => {
    const { store } = await createTestShop({ name: 'Standard Limits Shop', plan: 'Standard' });
    const prods = await bulkSeedProducts(store._id, 500, 'sp');
    await bulkSeedCustomers(store._id, 300, 'sc');
    await bulkSeedSales(store._id, prods[0]._id, 370, new Date().toISOString());

    const prodLimit = await assertLimitAvailable(store._id, 'products');
    assert.equal(prodLimit.allowed, false);
    assert.equal(prodLimit.limit, 500);

    const custLimit = await assertLimitAvailable(store._id, 'customers');
    assert.equal(custLimit.allowed, false);
    assert.equal(custLimit.limit, 300);

    const salesLimit = await assertLimitAvailable(store._id, 'monthlySales');
    assert.equal(salesLimit.allowed, true);
    assert.equal(salesLimit.limit, -1);
  });

  test('5 & 6. Detailed history retention (60d Free vs 150d Standard) deletes expired sales & Dashboard serves permanent summaries', async () => {
    const { store } = await createTestShop({ name: 'Retention Shop', plan: 'Free', timezone: 'Asia/Dhaka' });
    const [prod] = await bulkSeedProducts(store._id, 1, 'ret');

    const now = new Date();
    const days90Ago = new Date(now.getTime() - 90 * 86400000).toISOString();
    const days10Ago = new Date(now.getTime() - 10 * 86400000).toISOString();

    const oldSales = await bulkSeedSales(store._id, prod._id, 2, days90Ago, { unitPrice: 150, costPrice: 100, total: 150 });
    const recentSales = await bulkSeedSales(store._id, prod._id, 1, days10Ago, { unitPrice: 200, costPrice: 120, total: 200 });

    // Record summaries via idempotent aggregator (simulating normal sale creation)
    for (const s of [...oldSales, ...recentSales]) {
      await recordSaleCompleted(s as any);
    }

    // Upgrade briefly to Standard (150d retention) -> 90d old sales must NOT be deleted
    await activateStandardSubscription(store._id, { months: 1 });
    const stdRetention = await runRetentionForStore(store._id, { now });
    assert.equal(stdRetention.retentionDays, 150);
    assert.equal(stdRetention.deletedCount, 0);

    // Downgrade to Free (60d retention) -> 90d old sales MUST be verified & purged, 10d sales retained
    await StoreRepo.changePlan(store._id, 'Free', 'plan_free');
    const freeRetention = await runRetentionForStore(store._id, { now });
    assert.equal(freeRetention.status, 'completed');
    assert.equal(freeRetention.retentionDays, 60);
    assert.equal(freeRetention.deletedCount, 2);

    const remainingDetailed = await SalesRepo.getAll(store._id);
    assert.equal(remainingDetailed.length, 1);
    assert.equal(remainingDetailed[0]._id, recentSales[0]._id);

    // Permanent summaries & Dashboard analytics still include ALL 3 sales (150 + 150 + 200 = 500)
    const analytics = await getDashboardAnalytics(store._id);
    assert.equal(analytics.allTime.totalTransactions, 3);
    assert.equal(analytics.allTime.totalRevenue, 500);
    assert.equal(analytics.historyMeta.hasArchivedSummaries, true);
    assert.equal(analytics.historyMeta.archivedSummaryTransactions, 2);
    assert.equal(analytics.historyMeta.archivedSummaryRevenue, 300);
  });

  test('7. Idempotency, refunds, discounts & cancelled transaction exclusion', async () => {
    const { store } = await createTestShop({ name: 'Accounting Accuracy Shop', plan: 'Standard' });
    const [prod] = await bulkSeedProducts(store._id, 1, 'acc');

    // Create completed sale with discount (unitPrice 100 * 2 = 200, cost 60 * 2 = 120, discount 20 -> revenue 180, profit = (200 - 120) - 20 = 60)
    const sale1 = await SalesRepo.create({
      storeId: store._id,
      invoiceNo: 'INV-ACC-1',
      createdAt: new Date().toISOString(),
      items: [{ productId: prod._id, productName: prod.name, quantity: 2, unitPrice: 100, totalPrice: 200, costPrice: 60 }],
      subtotal: 200,
      discountType: 'flat',
      discountValue: 20,
      discountAmount: 20,
      taxAmount: 0,
      total: 180,
      paymentMethod: 'Cash',
      cashierName: 'Tester',
      status: 'completed',
    });

    // Duplicate recordSaleCompleted must be ignored
    const dup = await recordSaleCompleted(sale1);
    assert.equal(dup.applied, false);
    assert.equal(dup.reason, 'already_applied');

    // Create sale2 and then cancel it
    const sale2 = await SalesRepo.create({
      storeId: store._id,
      invoiceNo: 'INV-ACC-2',
      createdAt: new Date().toISOString(),
      items: [{ productId: prod._id, productName: prod.name, quantity: 1, unitPrice: 100, totalPrice: 100, costPrice: 60 }],
      subtotal: 100,
      discountType: 'flat',
      discountValue: 0,
      discountAmount: 0,
      taxAmount: 0,
      total: 100,
      paymentMethod: 'bKash',
      cashierName: 'Tester',
      status: 'completed',
    });
    await SalesRepo.cancel(store._id, sale2._id);

    // Create sale3 and refund it (duplicate refund hook call ignored)
    const sale3 = await SalesRepo.create({
      storeId: store._id,
      invoiceNo: 'INV-ACC-3',
      createdAt: new Date().toISOString(),
      items: [{ productId: prod._id, productName: prod.name, quantity: 1, unitPrice: 50, totalPrice: 50, costPrice: 30 }],
      subtotal: 50,
      discountType: 'flat',
      discountValue: 0,
      discountAmount: 0,
      taxAmount: 0,
      total: 50,
      paymentMethod: 'Cash',
      cashierName: 'Tester',
      status: 'completed',
    });
    await SalesRepo.refund(store._id, sale3._id);
    const dupRefund = await recordSaleRefunded({ ...sale3, status: 'refunded' });
    assert.equal(dupRefund.applied, false);

    // Directly inserted cancelled sale must NOT count
    await SalesRepo.create({
      storeId: store._id,
      invoiceNo: 'INV-ACC-4',
      createdAt: new Date().toISOString(),
      items: [{ productId: prod._id, productName: prod.name, quantity: 1, unitPrice: 500, totalPrice: 500, costPrice: 200 }],
      subtotal: 500,
      discountType: 'flat',
      discountValue: 0,
      discountAmount: 0,
      taxAmount: 0,
      total: 500,
      paymentMethod: 'Cash',
      cashierName: 'Tester',
      status: 'cancelled',
    });

    const analytics = await getDashboardAnalytics(store._id);
    assert.equal(analytics.allTime.totalTransactions, 1);
    assert.equal(analytics.allTime.totalRevenue, 180);
    assert.equal(analytics.allTime.totalProfit, 60);
    assert.equal(analytics.allTime.totalItemsSold, 2);
  });

  test('8. Retention safety: summary failure or verification mismatch aborts with zero deletions', async () => {
    const { store } = await createTestShop({ name: 'Retention Abort Safety Shop', plan: 'Free' });
    const [prod] = await bulkSeedProducts(store._id, 1, 'safe');
    const oldIso = new Date(Date.now() - 80 * 86400000).toISOString();
    await bulkSeedSales(store._id, prod._id, 2, oldIso);

    const resFail = await runRetentionForStore(store._id, { simulateSummaryFailure: true });
    assert.equal(resFail.status, 'aborted');
    assert.equal(resFail.deletedCount, 0);

    const resMismatch = await runRetentionForStore(store._id, { simulateVerificationMismatch: true });
    assert.equal(resMismatch.status, 'aborted');
    assert.equal(resMismatch.deletedCount, 0);

    const stillPresent = await SalesRepo.getAll(store._id);
    assert.equal(stillPresent.length, 2);
  });

  test('9 & 10. Upgrade Free->Standard and Expiry Downgrade Standard->Free preserve all data cleanly', async () => {
    const { store } = await createTestShop({ name: 'Lifecycle Migration Shop', plan: 'Free' });
    const prods = await bulkSeedProducts(store._id, 120, 'life');
    await bulkSeedCustomers(store._id, 30, 'life');

    // Upgrade to Standard
    await activateStandardSubscription(store._id, { months: 1, transactionReference: 'TRX-LIFE-1' });
    let snap = await getSubscriptionSnapshot(store._id);
    assert.equal(snap.planId, 'plan_standard');
    assert.equal(snap.retentionDays, 150);
    assert.equal(snap.usage.products.used, 120);
    assert.equal(snap.usage.products.atLimit, false);

    // Add 10 more products (total 130 > Free limit 120)
    await bulkSeedProducts(store._id, 10, 'life2');
    assert.equal((await ProductsRepo.getAll(store._id)).length, 130);

    // Expire Standard subscription (backdate expiryDate)
    const currentStore = await StoreRepo.getStore(store._id);
    await StoreRepo.updateStore(store._id, {
      subscription: {
        ...currentStore!.subscription,
        expiryDate: new Date(Date.now() - 3600 * 1000).toISOString(),
      },
    });

    const syncRes = await resolveAndSyncStoreSubscription((await StoreRepo.getStore(store._id))!, { persistDowngrade: true });
    assert.equal(syncRes.downgradedNow, true);
    assert.equal(syncRes.planDef.planId, 'plan_free');

    snap = await getSubscriptionSnapshot(store._id);
    assert.equal(snap.planId, 'plan_free');
    assert.equal(snap.retentionDays, 60);
    // Existing 130 products & 30 customers preserved cleanly
    assert.equal(snap.usage.products.used, 130);
    assert.equal(snap.usage.products.atLimit, true);
    // New product creation blocked until under 120 or upgraded
    const blocked = await assertLimitAvailable(store._id, 'products');
    assert.equal(blocked.allowed, false);
    assert.equal(prods.length, 120);
  });

  test('11. Feature gating: Free locks Barcode Printing, Profit Analytics, Priority Support; Standard unlocks all', async () => {
    const { store, token } = await createTestShop({ name: 'Feature Gate Shop', plan: 'Free' });

    for (const feat of ['barcode_printing', 'profit_analytics', 'priority_support'] as const) {
      const access = await checkFeatureAccess(store._id, feat);
      assert.equal(access.allowed, false);
    }

    const freeAnalytics = await apiJson('/api/analytics/summary', token);
    assert.equal(freeAnalytics.status, 200);
    assert.equal(freeAnalytics.body.profitAnalyticsLocked, true);
    assert.equal(freeAnalytics.body.allTime.totalProfit, null);

    // Support with priority_support check returns normal support (non-priority) on Free
    const supportRes = await apiJson('/api/support', token, {
      method: 'POST',
      body: JSON.stringify({ subject: 'Need help', message: 'Testing priority', priority: 'high' }),
    });
    assert.equal(supportRes.status, 201);
    assert.equal(supportRes.body.prioritySupport, false);

    // Upgrade to Standard
    await activateStandardSubscription(store._id, { months: 1 });
    for (const feat of ['barcode_printing', 'profit_analytics', 'priority_support'] as const) {
      const access = await checkFeatureAccess(store._id, feat);
      assert.equal(access.allowed, true);
    }
    const stdAnalytics = await apiJson('/api/analytics/summary', token);
    assert.equal(stdAnalytics.status, 200);
    assert.equal(stdAnalytics.body.profitAnalyticsLocked, false);
    assert.notEqual(stdAnalytics.body.allTime.totalProfit, null);
  });

  test('12. Security & Multi-tenancy: owner cannot self-upgrade via PUT /api/store, webhook checks HMAC, cross-store isolation', async () => {
    const shopA = await createTestShop({ name: 'Tenant A', plan: 'Free' });
    const shopB = await createTestShop({ name: 'Tenant B', plan: 'Standard' });

    // Owner tries to spoof subscription via PUT /api/store
    const spoofRes = await apiJson('/api/store', shopA.token, {
      method: 'PUT',
      body: JSON.stringify({
        name: 'Tenant A Renamed',
        timezone: 'Asia/Dubai',
        subscription: { plan: 'Standard', planId: 'plan_standard', status: 'active' },
      }),
    });
    assert.equal(spoofRes.status, 200);
    assert.equal(spoofRes.body.store.name, 'Tenant A Renamed');
    assert.equal(spoofRes.body.store.timezone, 'Asia/Dubai');
    assert.equal(spoofRes.body.store.subscription.plan, 'Free');
    assert.equal(spoofRes.body.store.subscription.planId, 'plan_free');

    // Webhook signature verification rejects bad/missing signature when secret is configured
    const prevSecret = process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET;
    process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET = 'test_secret_123';
    try {
      const badWebhook = await apiJson('/api/payments/webhook/sslcommerz', undefined, {
        method: 'POST',
        headers: { 'x-webhook-signature': 'invalid_sig' },
        body: JSON.stringify({ transactionReference: 'TRX-NONE', amount: 399, status: 'VALID' }),
      });
      assert.equal(badWebhook.status, 401);

      const payloadStr = JSON.stringify({ transactionReference: 'TRX-OK', amount: 399 });
      const validSig = crypto.createHmac('sha256', 'test_secret_123').update(payloadStr).digest('hex');
      assert.equal(verifyWebhookSignature(payloadStr, validSig), true);
      assert.equal(verifyWebhookSignature(payloadStr, 'deadbeef'), false);
    } finally {
      if (prevSecret === undefined) delete process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET;
      else process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET = prevSecret;
    }

    // Cross-store isolation: Shop A's subscription snapshot remains Free even though Shop B is Standard
    const snapA = await apiJson('/api/subscription', shopA.token);
    const snapB = await apiJson('/api/subscription', shopB.token);
    assert.equal(snapA.body.subscription.planId, 'plan_free');
    assert.equal(snapB.body.subscription.planId, 'plan_standard');
    assert.equal(PLAN_CATALOG.plan_standard.price, 399);
  });

  test('13. Dedicated Profit Analytics endpoint: Free plan strictly blocked (403), Standard delivers accurate category/product/discount/refund data', async () => {
    const { store, token } = await createTestShop({ name: 'Profit Analytics Shop', plan: 'Free' });

    // Free store gets 403 FEATURE_LOCKED with zero profit payload
    const freeRes = await apiJson('/api/analytics/profit?preset=30d', token);
    assert.equal(freeRes.status, 403);
    assert.equal(freeRes.body.code, 'FEATURE_LOCKED');
    assert.equal(freeRes.body.locked, true);
    assert.equal(freeRes.body.kpis, undefined);

    // Upgrade store to Standard
    await activateStandardSubscription(store._id, { months: 1 });

    // Create 2 products in different categories
    const prodA = await ProductsRepo.create({
      storeId: store._id,
      name: 'Premium Tea',
      sku: 'TEA-01',
      barcode: '880011',
      category: 'Beverages',
      storeType: 'grocery',
      costPrice: 100,
      price: 150,
      stock: 50,
      lowStockThreshold: 5,
      unit: 'Pack',
      iconType: 'coffee',
      color: '#10B981',
      isArchived: false,
    });
    const prodB = await ProductsRepo.create({
      storeId: store._id,
      name: 'Basmati Rice',
      sku: 'RICE-01',
      barcode: '880012',
      category: 'Grocery',
      storeType: 'grocery',
      costPrice: 80,
      price: 100,
      stock: 50,
      lowStockThreshold: 5,
      unit: 'Kg',
      iconType: 'rice',
      color: '#3B82F6',
      isArchived: false,
    });

    // Completed Sale 1: 2x Tea (300 rev, 200 cost) + 1x Rice (100 rev, 80 cost), discount = 40 -> total = 360, profit = (100+20)-40 = 80
    await SalesRepo.create({
      storeId: store._id,
      invoiceNo: 'INV-PA-001',
      createdAt: new Date().toISOString(),
      items: [
        { productId: prodA._id, productName: prodA.name, quantity: 2, unitPrice: 150, totalPrice: 300, costPrice: 100 },
        { productId: prodB._id, productName: prodB.name, quantity: 1, unitPrice: 100, totalPrice: 100, costPrice: 80 },
      ],
      subtotal: 400,
      discountType: 'flat',
      discountValue: 40,
      discountAmount: 40,
      taxAmount: 0,
      total: 360,
      paymentMethod: 'Cash',
      cashierName: 'Owner',
      status: 'completed',
    });

    // Sale 2: Created completed then refunded: 1x Tea (150 rev, 100 cost -> 50 profit)
    const saleToRefund = await SalesRepo.create({
      storeId: store._id,
      invoiceNo: 'INV-PA-002',
      createdAt: new Date().toISOString(),
      items: [
        { productId: prodA._id, productName: prodA.name, quantity: 1, unitPrice: 150, totalPrice: 150, costPrice: 100 },
      ],
      subtotal: 150,
      discountType: 'flat',
      discountValue: 0,
      discountAmount: 0,
      taxAmount: 0,
      total: 150,
      paymentMethod: 'bKash',
      cashierName: 'Owner',
      status: 'completed',
    });
    await SalesRepo.refund(store._id, saleToRefund._id);

    const stdRes = await apiJson('/api/analytics/profit?preset=30d', token);
    assert.equal(stdRes.status, 200);
    assert.equal(stdRes.body.locked, false);
    assert.equal(stdRes.body.kpis.grossRevenue, 360);
    assert.equal(stdRes.body.kpis.totalCost, 280);
    assert.equal(stdRes.body.kpis.totalDiscount, 40);
    assert.equal(stdRes.body.kpis.netProfit, 80);
    assert.equal(stdRes.body.kpis.completedOrders, 1);

    // Discount & refund impact checks
    assert.equal(stdRes.body.discountAndRefundImpact.grossProfitBeforeDiscount, 120);
    assert.equal(stdRes.body.discountAndRefundImpact.totalDiscountGiven, 40);
    assert.equal(stdRes.body.discountAndRefundImpact.refundedOrdersCount, 1);
    assert.equal(stdRes.body.discountAndRefundImpact.refundedRevenue, 150);
    assert.equal(stdRes.body.discountAndRefundImpact.refundedProfitReversed, 50);

    // Category & product breakdowns
    assert.equal(stdRes.body.categoryBreakdown.length, 2);
    assert.equal(stdRes.body.productBreakdown.length, 2);
    const bevCat = stdRes.body.categoryBreakdown.find((c: any) => c.category === 'Beverages');
    const grocCat = stdRes.body.categoryBreakdown.find((c: any) => c.category === 'Grocery');
    // Proportional discount allocation: 300/400 * 40 = 30 on Tea -> profit = 100 - 30 = 70; 100/400 * 40 = 10 on Rice -> profit = 20 - 10 = 10
    assert.equal(bevCat.netProfit, 70);
    assert.equal(grocCat.netProfit, 10);
    assert.ok(stdRes.body.trendSeries.daily.length >= 1);
    assert.ok(stdRes.body.trendSeries.monthly.length >= 1);
  });

  test('14. Standard Plan renewal/upgrade allows bKash (01991725107) and rejects locked Nagad/Rocket/Bank methods', async () => {
    const { token } = await createTestShop({ name: 'Payment Lock Shop', plan: 'Standard' });

    const capRes = await apiJson('/api/subscription', token);
    assert.equal(capRes.status, 200);
    assert.equal(capRes.body.gateway.bkashAccountNumber, '01991725107');
    assert.deepEqual(capRes.body.gateway.lockedMethods, ['Nagad', 'Rocket', 'Bank']);
    assert.deepEqual(capRes.body.gateway.durationDiscounts, { '1': 0, '3': 100, '6': 300, '12': 700 });

    for (const lockedMethod of ['Nagad', 'Rocket', 'Bank']) {
      const lockedRes = await apiJson('/api/subscription/payments/initiate', token, {
        method: 'POST',
        body: JSON.stringify({
          method: lockedMethod,
          senderPhone: '01700000001',
          transactionId: `TRX-LOCK-${lockedMethod.toUpperCase()}`,
          durationMonths: 1,
        }),
      });
      assert.equal(lockedRes.status, 400);
    }

    const expectedCases = [
      { months: 1, expectedAmount: 399 },
      { months: 3, expectedAmount: 1097 }, // 399*3 - 100
      { months: 6, expectedAmount: 2094 }, // 399*6 - 300
      { months: 12, expectedAmount: 4088 }, // 399*12 - 700
    ];

    for (const c of expectedCases) {
      const bkashRes = await apiJson('/api/subscription/payments/initiate', token, {
        method: 'POST',
        body: JSON.stringify({
          method: 'bKash',
          senderPhone: '01700000001',
          transactionId: `TRX-BKASH-${c.months}M-${Date.now()}`,
          durationMonths: c.months,
        }),
      });
      assert.equal(bkashRes.status, 201);
      assert.equal(bkashRes.body.success, true);
      assert.equal(bkashRes.body.payment.method, 'bKash');
      assert.equal(bkashRes.body.payment.durationMonths, c.months);
      assert.equal(bkashRes.body.payment.amount, c.expectedAmount);
    }
  });

  test('15. Partial refund -> cancel remaining reverses full remaining due and reconciles retention/summaries', async () => {
    const { store, token } = await createTestShop({ name: 'Refund Cancel Recon Shop', plan: 'Standard' });
    const [prod] = await bulkSeedProducts(store._id, 1, 'rcr');
    const customerPhone = '01755001122';

    // Create a Due sale of 2 units @ 100 = 200
    const saleRes = await apiJson('/api/sales', token, {
      method: 'POST',
      body: JSON.stringify({
        items: [{ productId: prod._id, productName: prod.name, quantity: 2, unitPrice: 100, totalPrice: 200 }],
        subtotal: 200,
        discountType: 'flat',
        discountValue: 0,
        discountAmount: 0,
        taxAmount: 0,
        total: 200,
        paymentMethod: 'Due',
        amountReceived: 0,
        changeGiven: 0,
        customerName: 'Due Buyer',
        customerPhone,
      }),
    });
    assert.equal(saleRes.status, 201);
    const saleId = saleRes.body.sale._id;

    let customer = await CustomersRepo.findByPhone(store._id, customerPhone);
    assert.ok(customer);
    assert.equal(customer!.totalDue, 200);

    // Partial refund 1 unit (100)
    const partRes = await apiJson(`/api/sales/${saleId}/partial-refund`, token, {
      method: 'POST',
      body: JSON.stringify({
        returnedItems: [{ productId: prod._id, quantity: 1 }],
        note: 'Partial return 1',
      }),
    });
    assert.equal(partRes.status, 200);
    assert.equal(partRes.body.sale.status, 'partially_refunded');

    customer = await CustomersRepo.findByPhone(store._id, customerPhone);
    assert.equal(customer!.totalDue, 100);

    // Cancel remaining partially refunded sale -> should restore remaining stock & reverse remaining 100 due
    const cancelRes = await apiJson(`/api/sales/${saleId}/cancel`, token, { method: 'POST' });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.sale.status, 'cancelled');

    customer = await CustomersRepo.findByPhone(store._id, customerPhone);
    assert.equal(customer!.totalDue, 0);

    const updatedProd = await ProductsRepo.findById(store._id, prod._id);
    assert.equal(updatedProd!.stock, 500);

    // Analytics must show 0 revenue / 0 net transactions
    const analytics = await getDashboardAnalytics(store._id);
    assert.equal(analytics.allTime.totalTransactions, 0);
    assert.equal(analytics.allTime.totalRevenue, 0);
  });

  test('16. Sequential numeric invoice numbers ignore OFF-* offline IDs and never reset', async () => {
    const { store } = await createTestShop({ name: 'Invoice Seq Shop', plan: 'Standard' });
    const [prod] = await bulkSeedProducts(store._id, 1, 'inv');

    await SalesRepo.create({
      storeId: store._id,
      invoiceNo: 'OFF-99999999',
      createdAt: new Date().toISOString(),
      items: [{ productId: prod._id, productName: prod.name, quantity: 1, unitPrice: 100, totalPrice: 100, costPrice: 60 }],
      subtotal: 100,
      discountType: 'flat',
      discountValue: 0,
      discountAmount: 0,
      taxAmount: 0,
      total: 100,
      paymentMethod: 'Cash',
      cashierName: 'Owner',
      status: 'completed',
    });

    const first = await SalesRepo.generateNextInvoiceNo(store._id);
    const second = await SalesRepo.generateNextInvoiceNo(store._id);
    assert.match(first, /^\d{1,8}$/);
    assert.match(second, /^\d{1,8}$/);
    assert.equal(Number(second), Number(first) + 1);
  });

  test('17. /api/system/status requires JWT and PUT /products protects storeId & rejects invalid prices', async () => {
    const unauthStatus = await apiJson('/api/system/status');
    assert.equal(unauthStatus.status, 401);

    const { store, token } = await createTestShop({ name: 'Product Guard Shop', plan: 'Standard' });
    const [prod] = await bulkSeedProducts(store._id, 1, 'pg');

    const badCreate = await apiJson('/api/products', token, {
      method: 'POST',
      body: JSON.stringify({ name: 'Bad Price', price: -50, stock: 5 }),
    });
    assert.equal(badCreate.status, 400);

    const massAssignPut = await apiJson(`/api/products/${prod._id}`, token, {
      method: 'PUT',
      body: JSON.stringify({
        name: 'Updated Safe Name',
        storeId: 'evil_other_store',
        isArchived: true,
        price: 120,
      }),
    });
    assert.equal(massAssignPut.status, 200);
    assert.equal(massAssignPut.body.product.storeId, store._id);
    assert.equal(massAssignPut.body.product.isArchived, false);
    assert.equal(massAssignPut.body.product.price, 120);
  });

  test('18. Expired custom-limits subscription restores Free plan limits and clears customLimits', async () => {
    const { store } = await createTestShop({ name: 'Custom Limits Expire Shop', plan: 'Standard' });
    await StoreRepo.updateStore(store._id, {
      subscription: {
        ...store.subscription,
        plan: 'Standard',
        planId: 'plan_standard',
        status: 'active',
        subscriptionStatus: 'active',
        productLimit: 999,
        customerLimit: 888,
        retentionDays: 200,
        customLimits: true,
        expiryDate: new Date(Date.now() - 86400000).toISOString(),
      },
    });

    const expiredStore = await StoreRepo.expireSubscription(store._id);
    assert.ok(expiredStore);
    assert.equal(expiredStore!.subscription.plan, 'Free');
    assert.equal(expiredStore!.subscription.customLimits, false);
    assert.equal(expiredStore!.subscription.productLimit, 120);
    assert.equal(expiredStore!.subscription.customerLimit, 30);
    assert.equal(expiredStore!.subscription.retentionDays, 60);
  });

  test('19. Payment approval is idempotent and rawBody webhook signature verification succeeds with valid secret', async () => {
    const { store } = await createTestShop({ name: 'Pay Idemp Shop', plan: 'Free' });
    const payment = await PaymentsRepo.create({
      storeId: store._id,
      storeName: store.name,
      ownerName: 'Owner',
      ownerPhone: store.phone,
      planName: 'Standard',
      plan: 'Standard',
      billingCycle: 'monthly',
      durationMonths: 3,
      transactionId: `TRX-IDEMP-${Date.now()}`,
      amount: 1097,
      method: 'bKash',
      status: 'pending',
      submittedAt: new Date().toISOString(),
    });

    const firstApprove = await PaymentsRepo.approve(payment._id, { id: 'adm1', name: 'Admin' });
    const expiryAfterFirst = firstApprove.store?.subscription.expiryDate;
    assert.ok(expiryAfterFirst);

    const secondApprove = await PaymentsRepo.approve(payment._id, { id: 'adm1', name: 'Admin' });
    assert.equal(secondApprove.store?.subscription.expiryDate, expiryAfterFirst);

    // Webhook HTTP check with valid HMAC over raw body
    const trxWh = `TRX-WH-${Date.now()}`;
    await PaymentsRepo.create({
      storeId: store._id,
      storeName: store.name,
      ownerName: 'Owner',
      ownerPhone: store.phone,
      planName: 'Standard',
      plan: 'Standard',
      billingCycle: 'monthly',
      durationMonths: 1,
      transactionId: trxWh,
      transactionReference: trxWh,
      amount: 399,
      method: 'bKash',
      status: 'pending',
      submittedAt: new Date().toISOString(),
    });
    const prevSecret = process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET;
    process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET = 'webhook_raw_secret';
    try {
      const bodyStr = JSON.stringify({
        transactionReference: trxWh,
        amount: 399,
        status: 'VALID',
      });
      const sig = crypto.createHmac('sha256', 'webhook_raw_secret').update(bodyStr).digest('hex');
      const okWebhook = await apiJson('/api/payments/webhook/sslcommerz', undefined, {
        method: 'POST',
        headers: { 'x-webhook-signature': sig },
        body: bodyStr,
      });
      assert.equal(okWebhook.status, 200);
      assert.equal(okWebhook.body.verified, true);
    } finally {
      if (prevSecret === undefined) delete process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET;
      else process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET = prevSecret;
    }
  });

  test('20. DELETE /api/admin/stores/:id requires valid administrator password', async () => {
    const { store } = await createTestShop({ name: 'Admin Delete Guard Shop', plan: 'Free' });
    const adminUser = await UsersRepo.findByEmail('admin@shoppos.com');
    assert.ok(adminUser);
    const adminToken = generateToken(adminUser!);

    const missingPw = await apiJson(`/api/admin/stores/${store._id}`, adminToken, {
      method: 'DELETE',
      body: JSON.stringify({}),
    });
    assert.equal(missingPw.status, 400);

    const wrongPw = await apiJson(`/api/admin/stores/${store._id}`, adminToken, {
      method: 'DELETE',
      body: JSON.stringify({ adminPassword: 'definitely_wrong_password' }),
    });
    assert.equal(wrongPw.status, 403);
  });

  test('21. UsersRepo.create never persists plaintext password/pin and omits hashes from response', async () => {
    const { store } = await createTestShop({ name: 'User Sanitize Shop', plan: 'Standard' });
    const created: any = await UsersRepo.create({
      storeId: store._id,
      name: 'Safe Staff',
      email: `safe_staff_${Date.now()}@shoppos-test.local`,
      phone: '01812345678',
      role: 'Cashier',
      passwordHash: '$2b$10$abcdefghijklmnopqrstuv',
      pinHash: '$2b$10$zyxwvutsrqponmlkjihgfe',
      status: 'active',
      password: 'plaintext_should_not_persist',
      pin: '9999',
    } as any);

    assert.equal(created.password, undefined);
    assert.equal(created.pin, undefined);
    assert.equal(created.passwordHash, undefined);
    assert.equal(created.pinHash, undefined);

    const loaded: any = await UsersRepo.findById(created._id);
    assert.ok(loaded);
    assert.equal(loaded.password, undefined);
    assert.equal(loaded.pin, undefined);
    assert.equal(loaded.passwordHash, '$2b$10$abcdefghijklmnopqrstuv');
  });
});
