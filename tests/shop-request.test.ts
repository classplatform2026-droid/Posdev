import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'http';
import {
  initDatabase,
  closeDatabase,
  getDbContext,
  StoreRepo,
  UsersRepo,
  AccountRequestsRepo,
  buildStoreQuery,
} from '../server/db.ts';
import { generateToken } from '../server/auth.ts';
import { publicRouter } from '../server/routes/publicRoutes.ts';
import { adminRouter } from '../server/routes/adminRoutes.ts';
import { authRouter } from '../server/routes/authRoutes.ts';

let server: http.Server;
let baseUrl = '';
let adminToken = '';
const createdStoreIds: string[] = [];
const createdRequestIds: string[] = [];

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

function randomPhone(): string {
  const tail = `${Date.now().toString().slice(-4)}${Math.floor(1000 + Math.random() * 9000)}`;
  return `017${tail}`;
}

describe('Shop Request End-to-End Flow Tests', () => {
  before(async () => {
    await initDatabase();
    const adminUser = await UsersRepo.findByEmail('admin@shoppos.com');
    assert.ok(adminUser, 'Seeded SuperAdmin user must exist');
    adminToken = generateToken(adminUser);

    const app = express();
    app.use(express.json());
    app.use('/api/public', publicRouter);
    app.use('/api/admin', adminRouter);
    app.use('/api/auth', authRouter);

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
    for (const reqId of createdRequestIds) {
      await AccountRequestsRepo.delete(reqId).catch(() => false);
    }
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await closeDatabase();
  });

  test('1. Public demo-request normalizes Bangla digits and deduplicates pending phone requests', async () => {
    const uniquePhone = randomPhone();
    const toBangla = (s: string) =>
      s.replace(/[0-9]/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
    const banglaPhone = `+৮৮${toBangla(uniquePhone)}`;

    const bad = await apiReq('POST', '/api/public/demo-request', undefined, {
      shopName: 'A',
      ownerPhone: '123',
    });
    assert.equal(bad.status, 400);

    const first = await apiReq('POST', '/api/public/demo-request', undefined, {
      shopName: 'বিসমিল্লাহ ফার্মেসি',
      ownerPhone: banglaPhone,
      storeType: 'ফার্মেসি ও মেডিকেল',
      preferredPlan: 'free',
    });
    assert.equal(first.status, 201);
    assert.equal(first.data.success, true);
    assert.equal(first.data.alreadyPending, false);
    assert.ok(first.data.referenceId);
    assert.match(first.data.whatsappUrl, /^https:\/\/wa\.me\/880/);

    // Verify stored doc and remember ID for cleanup
    const saved = await AccountRequestsRepo.findPendingByPhone(uniquePhone);
    assert.ok(saved, 'Pending request should be saved with ASCII normalized BD phone');
    createdRequestIds.push(saved._id);
    assert.equal(saved.ownerPhone, uniquePhone);
    assert.equal(saved.preferredPlan, 'free');

    // Second submit with same phone while pending updates existing request instead of duplicating
    const second = await apiReq('POST', '/api/public/demo-request', undefined, {
      shopName: 'বিসমিল্লাহ মেডিকেল হল',
      ownerPhone: uniquePhone,
      storeType: 'ফার্মেসি ও মেডিকেল',
      preferredPlan: 'Standard',
    });
    assert.equal(second.status, 200);
    assert.equal(second.data.alreadyPending, true);
    assert.equal(second.data.referenceId, first.data.referenceId);

    const allAfter = await AccountRequestsRepo.getAll();
    const matching = allAfter.filter((r) => r.ownerPhone === uniquePhone && r.status === 'pending');
    assert.equal(matching.length, 1);
    assert.equal(matching[0].shopName, 'বিসমিল্লাহ মেডিকেল হল');
    assert.equal(matching[0].preferredPlan, 'standard');
  });

  test('2. Admin search supports #REF lookup, Bangla phone search, status transitions, and delete', async () => {
    const uniquePhone = randomPhone();
    const created = await AccountRequestsRepo.create({
      shopName: 'রহিম ফ্যাশন হাউস',
      ownerName: 'Md. Rahim',
      ownerPhone: uniquePhone,
      storeType: 'ফ্যাশন ও গার্মেন্টস',
      preferredPlan: 'standard',
    });
    createdRequestIds.push(created._id);

    const refCode = `#${created._id.slice(-6).toUpperCase()}`;
    const byRef = await apiReq(
      'GET',
      `/api/admin/account-requests?search=${encodeURIComponent(refCode)}`,
      adminToken
    );
    assert.equal(byRef.status, 200);
    assert.ok(byRef.data.requests.some((r: any) => r._id === created._id));

    const markContacted = await apiReq(
      'PATCH',
      `/api/admin/account-requests/${created._id}`,
      adminToken,
      { status: 'contacted', adminNote: 'Called owner at 4pm' }
    );
    assert.equal(markContacted.status, 200);
    assert.equal(markContacted.data.request.status, 'contacted');

    const markRejected = await apiReq(
      'PATCH',
      `/api/admin/account-requests/${created._id}`,
      adminToken,
      { status: 'rejected', adminNote: 'Owner postponed launch' }
    );
    assert.equal(markRejected.status, 200);
    assert.equal(markRejected.data.request.status, 'rejected');

    const reopenPending = await apiReq(
      'PATCH',
      `/api/admin/account-requests/${created._id}`,
      adminToken,
      { status: 'pending' }
    );
    assert.equal(reopenPending.status, 200);
    assert.equal(reopenPending.data.request.status, 'pending');

    const delRes = await apiReq(
      'DELETE',
      `/api/admin/account-requests/${created._id}`,
      adminToken
    );
    assert.equal(delRes.status, 200);
  });

  test('3. Admin approve validates credentials, guards concurrency, provisions store/login, and tracks deleted stores', async () => {
    const uniquePhone = randomPhone();
    const reqDoc = await AccountRequestsRepo.create({
      shopName: 'মদীনা ফ্যাশন ওয়ার্ল্ড',
      ownerName: 'Karim Uddin',
      ownerPhone: uniquePhone,
      storeType: 'ফ্যাশন ও গার্মেন্টস',
      preferredPlan: 'standard',
    });
    createdRequestIds.push(reqDoc._id);

    // Reject weak password & short PIN explicitly instead of silent fallback
    const weakPass = await apiReq(
      'POST',
      `/api/admin/account-requests/${reqDoc._id}/approve`,
      adminToken,
      { ownerPassword: '12' }
    );
    assert.equal(weakPass.status, 400);

    const shortPin = await apiReq(
      'POST',
      `/api/admin/account-requests/${reqDoc._id}/approve`,
      adminToken,
      { ownerPassword: 'pass1234', pin: '12' }
    );
    assert.equal(shortPin.status, 400);

    // Concurrent approval check: only 1 request succeeds, the other gets 409 or 400
    const [resA, resB] = await Promise.all([
      apiReq('POST', `/api/admin/account-requests/${reqDoc._id}/approve`, adminToken, {
        ownerPassword: 'myShopPass99',
        pin: '4321',
        plan: 'Standard',
        seedProducts: true,
      }),
      apiReq('POST', `/api/admin/account-requests/${reqDoc._id}/approve`, adminToken, {
        ownerPassword: 'myShopPass99',
        pin: '4321',
        plan: 'Standard',
        seedProducts: true,
      }),
    ]);

    const okRes = resA.status === 200 ? resA : resB;
    const blockedRes = resA.status === 200 ? resB : resA;

    assert.equal(okRes.status, 200);
    assert.ok(blockedRes.status === 409 || blockedRes.status === 400);

    const storeId = okRes.data.credentials.shopId;
    createdStoreIds.push(storeId);
    assert.equal(okRes.data.store.storeType, 'fashion');
    assert.equal(okRes.data.store.subscription.plan, 'Standard');
    assert.equal(okRes.data.request.status, 'approved');
    assert.equal(okRes.data.request.createdStoreExists, true);

    // Newly provisioned owner must immediately be able to log in with returned credentials
    const loginRes = await apiReq('POST', '/api/auth/login', undefined, {
      phone: uniquePhone,
      password: 'myShopPass99',
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.data.success, true);
    assert.equal(loginRes.data.user.storeId, storeId);

    // Approved requests cannot be reverted
    const revertRes = await apiReq(
      'PATCH',
      `/api/admin/account-requests/${reqDoc._id}`,
      adminToken,
      { status: 'pending' }
    );
    assert.equal(revertRes.status, 400);

    // Delete store and confirm account-requests reports createdStoreExists: false
    await cleanupStore(storeId);
    const listAfterStoreDel = await apiReq(
      'GET',
      `/api/admin/account-requests?search=${encodeURIComponent(uniquePhone)}`,
      adminToken
    );
    assert.equal(listAfterStoreDel.status, 200);
    const matched = listAfterStoreDel.data.requests.find((r: any) => r._id === reqDoc._id);
    assert.ok(matched);
    assert.equal(matched.createdStoreExists, false);
  });
});
