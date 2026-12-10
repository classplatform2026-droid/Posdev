import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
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
  CategoriesRepo,
  UsersRepo,
  buildStoreQuery,
} from '../server/db.ts';
import { cache } from '../server/cache.ts';
import { generateToken } from '../server/auth.ts';
import { posRouter } from '../server/routes/posRoutes.ts';
import { authRouter } from '../server/routes/authRoutes.ts';
import { subscriptionRouter } from '../server/routes/subscriptionRoutes.ts';
import { buildOfflineProfitAnalyticsReport } from '../src/utils/offlineProfitAnalytics.ts';
import {
  normalizeBdPhoneClient,
  setActiveOfflineScope,
  saveOfflineSalesQueue,
  getOfflineSalesQueue,
  saveOfflineOperationsQueue,
  getOfflineOperationsQueue,
  rewriteOfflineQueuesIdMapping,
  saveOfflineAuthProfile,
  verifyOfflineAuthCredentials,
  updateOfflineAuthProfileCredentials,
  hasOfflineAuthProfiles,
} from '../src/services/offlineQueue.ts';
import type { Product, Sale, StoreInfo, StaffUser } from '../src/types/index.ts';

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

async function createTestShop(opts: { name: string; plan?: 'Free' | 'Standard' }) {
  const uniquePhone = `018${Date.now().toString().slice(-5)}${Math.floor(100 + Math.random() * 900)}`;
  const { store, owner } = await StoreRepo.createStoreWithAdmin({
    name: opts.name,
    branch: 'Offline Test Branch',
    storeType: 'grocery',
    phone: uniquePhone,
    ownerName: `Owner ${opts.name}`,
    ownerEmail: `offline_${Date.now()}_${Math.floor(Math.random() * 10000)}@shoppos-test.local`,
    plan: opts.plan || 'Standard',
    timezone: 'Asia/Dhaka',
    seedProducts: false,
  });
  createdStoreIds.push(store._id);
  const token = generateToken(owner);
  return { store, owner, token };
}

async function apiReq(method: string, path: string, token?: string, body?: any) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

describe('Offline Sync & Offline Client Logic Tests', () => {
  before(async () => {
    await initDatabase();
    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRouter);
    app.use('/api/subscription', subscriptionRouter);
    app.use('/api', posRouter);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    for (const storeId of createdStoreIds) {
      await cleanupStore(storeId);
    }
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await closeDatabase();
  });

  test('normalizeBdPhoneClient normalizes +880 / 880 / 1XXXXXXXXX and Bangla numerals consistently', () => {
    assert.equal(normalizeBdPhoneClient('+8801712-345678'), '01712345678');
    assert.equal(normalizeBdPhoneClient('8801712345678'), '01712345678');
    assert.equal(normalizeBdPhoneClient('01712345678'), '01712345678');
    assert.equal(normalizeBdPhoneClient('1712345678'), '01712345678');
    assert.equal(normalizeBdPhoneClient('০১৭১২৩৪৫৬৭৮'), '01712345678');
    assert.equal(normalizeBdPhoneClient(''), '');
  });

  test('offline auth supports multi-user profiles, Bangla digits, legacy migration, and password updates', async () => {
    const storeMap = new Map<string, string>();
    const prevStorage = (globalThis as any).localStorage;
    (globalThis as any).localStorage = {
      getItem: (k: string) => storeMap.get(k) ?? null,
      setItem: (k: string, v: string) => storeMap.set(k, String(v)),
      removeItem: (k: string) => storeMap.delete(k),
    };

    try {
      assert.equal(hasOfflineAuthProfiles(), false);

      const ownerUser: StaffUser = {
        id: 'user_off_owner_1',
        storeId: 'store_off_1',
        name: 'Rahim Owner',
        email: 'rahim@shop.local',
        phone: '01711223344',
        role: 'Admin',
        avatarInitials: 'R',
        permissions: ['pos.checkout'],
        status: 'active',
      };

      const cashierUser: StaffUser = {
        id: 'user_off_cashier_1',
        storeId: 'store_off_1',
        name: 'Karim Cashier',
        email: 'karim@shop.local',
        phone: '01855667788',
        role: 'Cashier',
        avatarInitials: 'K',
        permissions: ['pos.checkout'],
        status: 'active',
      };

      await saveOfflineAuthProfile({ user: ownerUser, token: 'tok_owner', password: 'ownerPass123' });
      await saveOfflineAuthProfile({ user: cashierUser, token: 'tok_cashier', password: '4321' });
      assert.equal(hasOfflineAuthProfiles(), true);

      // Owner still logs in offline even after Cashier also logged in on same device
      const verifiedOwnerBn = await verifyOfflineAuthCredentials('০১৭১১২২৩৩৪৪', 'ownerPass123');
      assert.equal(verifiedOwnerBn?.user.id, 'user_off_owner_1');
      assert.equal(verifiedOwnerBn?.token, 'tok_owner');

      const verifiedOwnerEmail = await verifyOfflineAuthCredentials('RAHIM@SHOP.LOCAL', 'ownerPass123');
      assert.equal(verifiedOwnerEmail?.user.id, 'user_off_owner_1');

      const verifiedCashier = await verifyOfflineAuthCredentials('+8801855667788', '4321');
      assert.equal(verifiedCashier?.user.id, 'user_off_cashier_1');
      assert.equal(verifiedCashier?.token, 'tok_cashier');

      // Wrong password rejected
      const wrongPass = await verifyOfflineAuthCredentials('01711223344', 'wrongPass');
      assert.equal(wrongPass, null);

      // Updating password updates offline verifier and invalidates old password
      await updateOfflineAuthProfileCredentials({
        user: ownerUser,
        password: 'newOwnerPass456',
        token: 'tok_owner_2',
      });
      assert.equal(await verifyOfflineAuthCredentials('01711223344', 'ownerPass123'), null);
      const updatedVerified = await verifyOfflineAuthCredentials('01711223344', 'newOwnerPass456');
      assert.equal(updatedVerified?.token, 'tok_owner_2');

      // Suspended cached user is blocked offline
      const suspendedUser: StaffUser = { ...cashierUser, status: 'suspended' };
      await saveOfflineAuthProfile({ user: suspendedUser, token: 'tok_susp', password: '4321' });
      await assert.rejects(
        () => verifyOfflineAuthCredentials('01855667788', '4321'),
        (err: any) => err?.code === 'USER_SUSPENDED'
      );
    } finally {
      (globalThis as any).localStorage = prevStorage;
    }
  });

  test('POST /api/auth/login accepts Bangla phone digits and rejects operator injection objects', async () => {
    const uniquePhone = `019${Date.now().toString().slice(-6)}12`;
    const { store, owner } = await StoreRepo.createStoreWithAdmin({
      name: 'Bangla Login Shop',
      branch: 'Main',
      storeType: 'grocery',
      phone: uniquePhone,
      ownerName: 'Bangla Owner',
      ownerEmail: `bangla_${Date.now()}@shoppos-test.local`,
      ownerPassword: 'secretLogin99',
      plan: 'Standard',
      timezone: 'Asia/Dhaka',
      seedProducts: false,
    });
    createdStoreIds.push(store._id);

    const toBangla = (s: string) =>
      s.replace(/[0-9]/g, (d) => ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'][Number(d)]);

    const okLogin = await apiReq('POST', '/api/auth/login', undefined, {
      number: toBangla(uniquePhone),
      password: 'secretLogin99',
    });
    assert.equal(okLogin.status, 200);
    assert.ok(okLogin.data.token);
    assert.equal(okLogin.data.user._id, owner._id);

    const injRes = await apiReq('POST', '/api/auth/login', undefined, {
      number: { $gt: '' },
      password: 'secretLogin99',
    });
    assert.equal(injRes.status, 400);
  });

  test('rewriteOfflineQueuesIdMapping rewrites temp product & customer IDs in queued operations and sales', () => {
    const storeMap = new Map<string, string>();
    const prevStorage = (globalThis as any).localStorage;
    const prevWindow = (globalThis as any).window;
    const prevCustomEvent = (globalThis as any).CustomEvent;

    (globalThis as any).localStorage = {
      getItem: (k: string) => storeMap.get(k) ?? null,
      setItem: (k: string, v: string) => storeMap.set(k, String(v)),
      removeItem: (k: string) => storeMap.delete(k),
    };
    (globalThis as any).CustomEvent = class {
      type: string;
      detail: any;
      constructor(type: string, init?: { detail?: any }) {
        this.type = type;
        this.detail = init?.detail;
      }
    };
    (globalThis as any).window = {
      dispatchEvent: () => true,
    };

    try {
      const scope = 'store_rewrite_test';
      setActiveOfflineScope(scope);

      saveOfflineOperationsQueue(
        [
          {
            opId: 'op_upd_1',
            storeId: scope,
            type: 'product_update',
            createdAt: new Date().toISOString(),
            payload: { productId: 'prod_off_111', updates: { price: 150 } },
          },
          {
            opId: 'op_stk_1',
            storeId: scope,
            type: 'stock_adjust',
            createdAt: new Date().toISOString(),
            payload: { productId: 'prod_off_111', stock: 25 },
          },
          {
            opId: 'op_due_1',
            storeId: scope,
            type: 'customer_due',
            createdAt: new Date().toISOString(),
            payload: { customerId: 'cust_off_222', amount: 500 },
          },
        ],
        scope
      );

      saveOfflineSalesQueue(
        [
          {
            offlineId: 'off_sale_1',
            storeId: scope,
            invoiceNo: 'OFF-261209-1234',
            createdAt: new Date().toISOString(),
            items: [
              {
                productId: 'prod_off_111',
                productName: 'Offline Tea',
                quantity: 2,
                unitPrice: 120,
                totalPrice: 240,
                costPrice: 80,
              },
            ],
            subtotal: 240,
            discountType: 'flat',
            discountValue: 0,
            discountAmount: 0,
            taxAmount: 0,
            total: 240,
            paymentMethod: 'Cash',
            cashierName: 'Owner',
            status: 'completed',
          },
        ],
        scope
      );

      rewriteOfflineQueuesIdMapping(
        {
          prod_off_111: 'real_prod_999',
          cust_off_222: 'real_cust_888',
        },
        scope
      );

      const opsAfter = getOfflineOperationsQueue(scope);
      assert.equal(opsAfter[0].payload.productId, 'real_prod_999');
      assert.equal(opsAfter[1].payload.productId, 'real_prod_999');
      assert.equal(opsAfter[2].payload.customerId, 'real_cust_888');

      const salesAfter = getOfflineSalesQueue(scope);
      assert.equal(salesAfter[0].items[0].productId, 'real_prod_999');
    } finally {
      (globalThis as any).localStorage = prevStorage;
      (globalThis as any).window = prevWindow;
      (globalThis as any).CustomEvent = prevCustomEvent;
    }
  });

  test('POST /api/offline/sync-operations handles full CRUD, temp ID resolution, due/payment idempotency, store & profile updates', async () => {
    const { store, owner, token } = await createTestShop({ name: 'Offline Ops Shop', plan: 'Standard' });

    const tempProdId = 'prod_off_temp_001';
    const tempCustId = 'cust_off_temp_001';

    // Phase 1: create category, product, and name-only customer offline
    const phase1Res = await apiReq('POST', '/api/offline/sync-operations', token, {
      operations: [
        {
          opId: 'op_cat_create_1',
          storeId: store._id,
          type: 'category_create',
          createdAt: new Date().toISOString(),
          payload: { name: 'Cold Drinks' },
        },
        {
          opId: 'op_prod_create_1',
          storeId: store._id,
          type: 'product_create',
          createdAt: new Date().toISOString(),
          payload: {
            tempProductId: tempProdId,
            product: {
              name: 'Mojo 500ml',
              sku: 'MOJO-500',
              barcode: '8901234567890',
              category: 'Cold Drinks',
              costPrice: 22,
              price: 30,
              stock: 40,
              lowStockThreshold: 5,
              unit: 'Bottle',
            },
          },
        },
        {
          opId: 'op_cust_create_1',
          storeId: store._id,
          type: 'customer_create',
          createdAt: new Date().toISOString(),
          payload: {
            tempCustomerId: tempCustId,
            name: 'Kamal Store Walk-In',
            phone: '',
            initialDue: 200,
          },
        },
      ],
    });

    assert.equal(phase1Res.status, 200);
    assert.equal(phase1Res.data.count, 3);
    const realProdId = phase1Res.data.idMappings?.[tempProdId];
    const realCustId = phase1Res.data.idMappings?.[tempCustId];
    assert.ok(realProdId && !realProdId.startsWith('prod_off_'));
    assert.ok(realCustId && !realCustId.startsWith('cust_off_'));

    const cats = await CategoriesRepo.getAll(store._id);
    assert.ok(cats.includes('Cold Drinks'));

    // Phase 2: update product, adjust stock, add due, collect payment, update store & profile (including temp ID fallback inside same batch)
    const phase2Res = await apiReq('POST', '/api/offline/sync-operations', token, {
      operations: [
        {
          opId: 'op_prod_upd_1',
          storeId: store._id,
          type: 'product_update',
          createdAt: new Date().toISOString(),
          payload: { productId: realProdId, updates: { price: 35, costPrice: 24 } },
        },
        {
          opId: 'op_stock_adj_1',
          storeId: store._id,
          type: 'stock_adjust',
          createdAt: new Date().toISOString(),
          payload: { productId: realProdId, stock: 50 },
        },
        {
          opId: 'op_due_1',
          storeId: store._id,
          type: 'customer_due',
          createdAt: new Date().toISOString(),
          payload: { customerId: realCustId, customerName: 'Kamal Store Walk-In', amount: 300, note: 'Offline due' },
        },
        {
          opId: 'op_pay_1',
          storeId: store._id,
          type: 'customer_payment',
          createdAt: new Date().toISOString(),
          payload: { customerId: realCustId, customerName: 'Kamal Store Walk-In', amount: 150, paymentMethod: 'Cash' },
        },
        {
          opId: 'op_store_upd_1',
          storeId: store._id,
          type: 'store_update',
          createdAt: new Date().toISOString(),
          payload: { updates: { name: 'Updated Offline Shop', currency: 'BDT', timezone: 'Asia/Dhaka' } },
        },
        {
          opId: 'op_prof_upd_1',
          storeId: store._id,
          type: 'profile_update',
          createdAt: new Date().toISOString(),
          payload: { updates: { name: 'Kamrul Owner Updated', address: 'Mirpur, Dhaka' } },
        },
      ],
    });

    assert.equal(phase2Res.status, 200);
    assert.equal(phase2Res.data.count, 6);

    const updatedProd = await ProductsRepo.findById(store._id, realProdId);
    assert.equal(updatedProd?.price, 35);
    assert.equal(updatedProd?.costPrice, 24);
    assert.equal(updatedProd?.stock, 50);

    // Due: 200 initial + 300 due - 150 payment = 350
    const updatedCust = await CustomersRepo.findById(store._id, realCustId);
    assert.equal(updatedCust?.totalDue, 350);
    assert.equal(updatedCust?.totalPaid, 150);

    // Retry payment op_pay_1 -> idempotent, should NOT double subtract due
    const retryPayRes = await apiReq('POST', '/api/offline/sync-operations', token, {
      operations: [
        {
          opId: 'op_pay_1',
          storeId: store._id,
          type: 'customer_payment',
          createdAt: new Date().toISOString(),
          payload: { customerId: realCustId, amount: 150, paymentMethod: 'Cash' },
        },
      ],
    });
    assert.equal(retryPayRes.status, 200);
    const afterRetryCust = await CustomersRepo.findById(store._id, realCustId);
    assert.equal(afterRetryCust?.totalDue, 350);

    const updatedStore = await StoreRepo.getStore(store._id);
    assert.equal(updatedStore?.name, 'Updated Offline Shop');
    assert.equal(updatedStore?.currency, 'BDT');

    const updatedOwner = await UsersRepo.findById(owner._id);
    assert.equal(updatedOwner?.name, 'Kamrul Owner Updated');
    assert.equal(updatedOwner?.address, 'Mirpur, Dhaka');

    // Phase 3: Offline sale sync + idempotency
    const offSaleRes = await apiReq('POST', '/api/sales/sync-offline', token, {
      sales: [
        {
          offlineId: 'off_sale_sync_test_1',
          storeId: store._id,
          invoiceNo: 'OFF-261209-9901',
          createdAt: new Date().toISOString(),
          items: [
            {
              productId: realProdId,
              productName: 'Mojo 500ml',
              quantity: 5,
              unitPrice: 35,
              totalPrice: 175,
              costPrice: 24,
            },
          ],
          subtotal: 175,
          discountType: 'flat',
          discountValue: 0,
          discountAmount: 0,
          taxAmount: 0,
          total: 175,
          paymentMethod: 'Due',
          customerName: 'Kamal Store Walk-In',
          customerPhone: '',
          cashierName: 'Owner',
          status: 'completed',
        },
      ],
    });
    assert.equal(offSaleRes.status, 200);
    assert.deepEqual(offSaleRes.data.syncedIds, ['off_sale_sync_test_1']);

    const prodAfterSale = await ProductsRepo.findById(store._id, realProdId);
    assert.equal(prodAfterSale?.stock, 45);

    // Retry same offline sale -> idempotent
    const offSaleRetry = await apiReq('POST', '/api/sales/sync-offline', token, {
      sales: [
        {
          offlineId: 'off_sale_sync_test_1',
          storeId: store._id,
          invoiceNo: 'OFF-261209-9901',
          createdAt: new Date().toISOString(),
          items: [
            {
              productId: realProdId,
              productName: 'Mojo 500ml',
              quantity: 5,
              unitPrice: 35,
              totalPrice: 175,
              costPrice: 24,
            },
          ],
          subtotal: 175,
          discountType: 'flat',
          discountValue: 0,
          discountAmount: 0,
          taxAmount: 0,
          total: 175,
          paymentMethod: 'Due',
          customerName: 'Kamal Store Walk-In',
          customerPhone: '',
          cashierName: 'Owner',
          status: 'completed',
        },
      ],
    });
    assert.equal(offSaleRetry.status, 200);
    const prodAfterRetry = await ProductsRepo.findById(store._id, realProdId);
    assert.equal(prodAfterRetry?.stock, 45);

    const allSales = await SalesRepo.getAll(store._id);
    assert.equal(allSales.filter((s) => s.offlineId === 'off_sale_sync_test_1').length, 1);

    // Phase 4: Deletes (verify due-protection blocks delete while balance > 0, then settle due and delete cleanly)
    const blockedDelRes = await apiReq('POST', '/api/offline/sync-operations', token, {
      operations: [
        { opId: 'op_cust_del_blocked', storeId: store._id, type: 'customer_delete', createdAt: new Date().toISOString(), payload: { customerId: realCustId } },
      ],
    });
    assert.equal(blockedDelRes.status, 200);
    assert.equal(blockedDelRes.data.blocked.length, 1);

    const delRes = await apiReq('POST', '/api/offline/sync-operations', token, {
      operations: [
        { opId: 'op_pay_clear_1', storeId: store._id, type: 'customer_payment', createdAt: new Date().toISOString(), payload: { customerId: realCustId, amount: 525, paymentMethod: 'Cash' } },
        { opId: 'op_cust_del_1', storeId: store._id, type: 'customer_delete', createdAt: new Date().toISOString(), payload: { customerId: realCustId } },
        { opId: 'op_prod_del_1', storeId: store._id, type: 'product_delete', createdAt: new Date().toISOString(), payload: { productId: realProdId } },
        { opId: 'op_cat_del_1', storeId: store._id, type: 'category_delete', createdAt: new Date().toISOString(), payload: { name: 'Cold Drinks' } },
      ],
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.data.count, 4);
    assert.equal(await ProductsRepo.findById(store._id, realProdId), null);
    assert.equal(await CustomersRepo.findById(store._id, realCustId), null);
  });

  test('POST /api/offline/sync-operations enforces Cashier permissions & Free plan product limits', async () => {
    const { store, token: ownerToken } = await createTestShop({ name: 'Free Limit Offline Shop', plan: 'Free' });

    const cashier = await UsersRepo.create({
      storeId: store._id,
      name: 'Offline Cashier',
      email: 'cashier_off@test.local',
      phone: '01799998888',
      role: 'Cashier',
      permissions: ['sales.create'],
      avatarInitials: 'OC',
    });
    const cashierToken = generateToken(cashier);

    // Cashier blocked on product_create & store_update
    const cashierSync = await apiReq('POST', '/api/offline/sync-operations', cashierToken, {
      operations: [
        {
          opId: 'op_c_1',
          storeId: store._id,
          type: 'product_create',
          createdAt: new Date().toISOString(),
          payload: { product: { name: 'Unauthorized Item', price: 100 } },
        },
        {
          opId: 'op_c_2',
          storeId: store._id,
          type: 'store_update',
          createdAt: new Date().toISOString(),
          payload: { updates: { name: 'Hacked Store' } },
        },
      ],
    });
    assert.equal(cashierSync.status, 200);
    assert.equal(cashierSync.data.count, 0);
    assert.equal(cashierSync.data.blocked.length, 2);
    assert.equal(cashierSync.data.blocked[0].code, 'FORBIDDEN');
    assert.equal(cashierSync.data.blocked[1].code, 'FORBIDDEN');

    // Seed 120 products (Free limit) then try offline product_create
    const { localDb, nativeDb, isUsingRemoteMongo, saveLocalDb } = getDbContext();
    const nowIso = new Date().toISOString();
    const docs = Array.from({ length: 120 }, (_, i) => ({
      _id: `lim_prod_${store._id}_${i}`,
      storeId: store._id,
      name: `Prod ${i}`,
      sku: `LIM-${i}`,
      barcode: `888000${i}`,
      category: 'Grocery',
      storeType: 'grocery' as const,
      costPrice: 10,
      price: 20,
      stock: 10,
      lowStockThreshold: 2,
      unit: 'Pcs',
      iconType: 'box',
      color: '#3B82F6',
      isArchived: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    }));
    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('products').insertMany(docs);
    } else {
      localDb.products.push(...docs);
      saveLocalDb();
    }
    cache.invalidateProducts(store._id);

    const limitRes = await apiReq('POST', '/api/offline/sync-operations', ownerToken, {
      operations: [
        {
          opId: 'op_over_limit_1',
          storeId: store._id,
          type: 'product_create',
          createdAt: new Date().toISOString(),
          payload: { tempProductId: 'prod_off_limit', product: { name: 'Over Limit Item', price: 50 } },
        },
      ],
    });
    assert.equal(limitRes.status, 200);
    assert.equal(limitRes.data.blocked.length, 1);
    assert.equal(limitRes.data.blocked[0].code, 'PLAN_LIMIT_REACHED');
  });

  test('buildOfflineProfitAnalyticsReport accurately computes profit, discount allocation, refunds, and missing cost', () => {
    const storeInfo: StoreInfo = {
      id: 'store_prof_off',
      name: 'Offline Analytics Store',
      branch: 'Main',
      tagline: '',
      phone: '01700000000',
      address: 'Dhaka',
      currency: '৳',
      taxRate: 0,
      receiptFooter: '',
      printerSize: '80mm',
      storeType: 'grocery',
      timezone: 'Asia/Dhaka',
    };

    const products: Product[] = [
      {
        id: 'p1',
        name: 'Rice 5kg',
        sku: 'R5',
        barcode: '111',
        category: 'Grocery',
        storeType: 'grocery',
        costPrice: 300,
        price: 360,
        stock: 10,
        lowStockThreshold: 2,
        unit: 'Bag',
        iconType: 'box',
        color: '#2563EB',
      },
      {
        id: 'p2',
        name: 'Mystery Snack',
        sku: 'MS',
        barcode: '222',
        category: 'Snacks',
        storeType: 'grocery',
        costPrice: 0,
        price: 100,
        stock: 5,
        lowStockThreshold: 2,
        unit: 'Pcs',
        iconType: 'box',
        color: '#2563EB',
      },
    ];

    const todayIso = new Date().toISOString();
    const sales: Sale[] = [
      {
        id: 's1',
        invoiceNo: 'OFF-1',
        createdAt: todayIso,
        items: [
          { productId: 'p1', productName: 'Rice 5kg', quantity: 2, unitPrice: 360, totalPrice: 720, costPrice: 300 },
          { productId: 'p2', productName: 'Mystery Snack', quantity: 1, unitPrice: 100, totalPrice: 100 },
        ],
        subtotal: 820,
        discountType: 'flat',
        discountValue: 20,
        discountAmount: 20,
        taxAmount: 0,
        total: 800,
        paymentMethod: 'Cash',
        cashierName: 'Owner',
        status: 'completed',
        isOfflineQueued: true,
      },
      {
        id: 's2',
        invoiceNo: 'INV-2',
        createdAt: todayIso,
        items: [
          { productId: 'p1', productName: 'Rice 5kg', quantity: 1, unitPrice: 360, totalPrice: 360, costPrice: 300 },
        ],
        subtotal: 360,
        discountType: 'flat',
        discountValue: 0,
        discountAmount: 0,
        taxAmount: 0,
        total: 360,
        paymentMethod: 'Cash',
        cashierName: 'Owner',
        status: 'refunded',
      },
    ];

    const report = buildOfflineProfitAnalyticsReport({
      sales,
      products,
      storeInfo,
      preset: 'today',
      planId: 'plan_standard',
      planName: 'Standard',
    });

    assert.equal(report.kpis.completedOrders, 1);
    assert.equal(report.kpis.grossRevenue, 800);
    assert.equal(report.kpis.totalCost, 600);
    assert.equal(report.kpis.totalDiscount, 20);
    // Gross profit before discount = (720-600) + (100-0) = 220; Net profit = 220 - 20 = 200
    assert.equal(report.kpis.grossProfitBeforeDiscount, 220);
    assert.equal(report.kpis.netProfit, 200);
    assert.equal(report.missingCostProductsCount, 1);
    assert.equal(report.discountAndRefundImpact.refundedOrdersCount, 1);
    assert.equal(report.discountAndRefundImpact.refundedRevenue, 360);
    assert.equal(report.discountAndRefundImpact.refundedProfitReversed, 60);
    assert.equal(report.productBreakdown.length, 2);
    assert.equal(report.categoryBreakdown.length, 2);
  });
});
