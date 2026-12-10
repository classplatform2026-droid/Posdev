import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'http';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import {
  initDatabase,
  closeDatabase,
  UsersRepo,
  StoreRepo,
} from '../server/db.ts';
import { cache } from '../server/cache.ts';
import { generateToken } from '../server/auth.ts';
import { initSocketIO } from '../server/socket.ts';
import { authRouter } from '../server/routes/authRoutes.ts';
import { posRouter } from '../server/routes/posRoutes.ts';
import { adminRouter } from '../server/routes/adminRoutes.ts';

let server: http.Server;
let ioServer: ReturnType<typeof initSocketIO>;
let baseUrl = '';
const createdStoreIds: string[] = [];

function connectTestSocket(token: string): Promise<{ ok: boolean; error?: string; socket?: ClientSocket }> {
  return new Promise((resolve) => {
    const sock = ioClient(baseUrl, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: false,
      timeout: 4000,
    });

    const cleanup = () => {
      sock.off('connect', onConnect);
      sock.off('connect_error', onError);
    };

    const onConnect = () => {
      cleanup();
      resolve({ ok: true, socket: sock });
    };

    const onError = (err: Error) => {
      cleanup();
      sock.disconnect();
      resolve({ ok: false, error: err?.message || 'connect_error' });
    };

    sock.once('connect', onConnect);
    sock.once('connect_error', onError);
  });
}

describe('Suspended System End-to-End Enforcement & Reactivation', () => {
  let adminToken = '';

  before(async () => {
    await initDatabase();

    const adminUser = await UsersRepo.findByEmail('admin@shoppos.com');
    assert.ok(adminUser, 'Seeded SuperAdmin user must exist');
    adminToken = generateToken(adminUser);

    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRouter);
    app.use('/api/admin', adminRouter);
    app.use('/api', posRouter);

    server = http.createServer(app);
    ioServer = initSocketIO(server);

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    for (const storeId of createdStoreIds) {
      await StoreRepo.deleteStore(storeId).catch(() => {});
    }
    cache.clear();
    if (ioServer) {
      await new Promise<void>((resolve) => ioServer.close(() => resolve()));
    }
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await closeDatabase();
  });

  test('store suspend blocks login, HTTP APIs, impersonation, and Socket.IO; reactivate restores access and handles expired Standard', async () => {
    const tag = Date.now().toString(36);
    const ownerPhone = `017${String(Math.floor(10000000 + Math.random() * 89999999))}`;
    const staffPhone = `018${String(Math.floor(10000000 + Math.random() * 89999999))}`;

    // 1. Create a fresh store
    const createRes = await fetch(`${baseUrl}/api/admin/stores`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: `Suspend Test Shop ${tag}`,
        phone: ownerPhone,
        ownerName: 'Test Owner',
        ownerPhone,
        ownerPassword: 'password123',
        pin: '4321',
        plan: 'Standard',
        seedProducts: false,
      }),
    });
    assert.equal(createRes.status, 200);
    const createData = await createRes.json();
    const storeId = createData.store._id as string;
    const ownerId = createData.owner._id as string;
    createdStoreIds.push(storeId);

    // 2. Owner logs in and gets token
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ number: ownerPhone, password: 'password123' }),
    });
    assert.equal(loginRes.status, 200);
    const loginData = await loginRes.json();
    const ownerToken = loginData.token as string;
    assert.ok(ownerToken);

    // 3. Create a staff account under this store
    const addStaffRes = await fetch(`${baseUrl}/api/auth/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        name: 'Cashier Kamal',
        phone: staffPhone,
        role: 'Cashier',
        password: 'staffpass123',
        pin: '1122',
      }),
    });
    assert.equal(addStaffRes.status, 201);
    const addStaffData = await addStaffRes.json();
    const staffId = addStaffData.user._id as string;

    const staffLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ number: staffPhone, password: 'staffpass123' }),
    });
    assert.equal(staffLoginRes.status, 200);
    const staffToken = (await staffLoginRes.json()).token as string;

    // 4. Verify live Socket.IO connection before suspension
    const liveSockRes = await connectTestSocket(ownerToken);
    assert.equal(liveSockRes.ok, true);
    let receivedSuspendedEvent = false;
    let receivedMsg = '';
    liveSockRes.socket!.on('ACCOUNT_SUSPENDED', (payload: any) => {
      receivedSuspendedEvent = true;
      receivedMsg = payload?.message || '';
    });

    // 5. Admin suspends store with a custom reason
    const customReason = 'Unpaid invoice — billing overdue';
    const suspendRes = await fetch(`${baseUrl}/api/admin/stores/${storeId}/suspend`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ reason: customReason }),
    });
    assert.equal(suspendRes.status, 200);
    const suspendData = await suspendRes.json();
    assert.equal(suspendData.store.status, 'suspended');
    assert.equal(suspendData.store.suspendReason, customReason);

    // Give socket brief window to receive realtime push & disconnect
    await new Promise((r) => setTimeout(r, 450));
    assert.equal(receivedSuspendedEvent, true);
    assert.equal(receivedMsg, customReason);
    liveSockRes.socket?.disconnect();

    // 6. Owner & Staff HTTP requests must now return 403 ACCOUNT_SUSPENDED with custom reason
    const ownerStoreRes = await fetch(`${baseUrl}/api/store`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(ownerStoreRes.status, 403);
    const ownerStoreErr = await ownerStoreRes.json();
    assert.equal(ownerStoreErr.code, 'ACCOUNT_SUSPENDED');
    assert.equal(ownerStoreErr.error, customReason);

    const staffProdsRes = await fetch(`${baseUrl}/api/products`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.equal(staffProdsRes.status, 403);
    assert.equal((await staffProdsRes.json()).code, 'ACCOUNT_SUSPENDED');

    // 7. Re-login attempts by owner or staff must be blocked with 403 ACCOUNT_SUSPENDED
    const ownerRelogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ number: ownerPhone, password: 'password123' }),
    });
    assert.equal(ownerRelogin.status, 403);
    const reloginErr = await ownerRelogin.json();
    assert.equal(reloginErr.code, 'ACCOUNT_SUSPENDED');
    assert.equal(reloginErr.error, customReason);

    // 8. Admin impersonation on suspended store must be rejected
    const impRes = await fetch(`${baseUrl}/api/admin/stores/${storeId}/impersonate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(impRes.status, 403);
    assert.equal((await impRes.json()).code, 'ACCOUNT_SUSPENDED');

    // 9. Socket.IO reconnection by suspended store must be rejected
    const rejectedSock = await connectTestSocket(ownerToken);
    assert.equal(rejectedSock.ok, false);
    assert.ok((rejectedSock.error || '').includes('ACCOUNT_SUSPENDED'));

    // 10. Simulate expired Standard expiryDate while suspended -> activateStore must normalize cleanly
    const currentStore = await StoreRepo.getStore(storeId);
    assert.ok(currentStore);
    const pastIso = new Date(Date.now() - 2 * 86400000).toISOString();
    await StoreRepo.updateStore(
      storeId,
      {
        subscription: {
          ...currentStore.subscription,
          expiryDate: pastIso,
          endDate: pastIso,
        },
      },
      { skipStatusEmit: true }
    );

    const activateRes = await fetch(`${baseUrl}/api/admin/stores/${storeId}/activate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(activateRes.status, 200);
    const activateData = await activateRes.json();
    assert.equal(activateData.store.status, 'active');
    assert.equal(activateData.store.suspendReason, '');
    assert.equal(activateData.store.subscription.plan, 'Free');
    assert.equal(activateData.store.subscription.subscriptionStatus, 'expired');

    // 11. Owner login, API access, and Socket.IO must succeed after activation
    const restoredLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ number: ownerPhone, password: 'password123' }),
    });
    assert.equal(restoredLogin.status, 200);

    const restoredSock = await connectTestSocket(ownerToken);
    assert.equal(restoredSock.ok, true);
    restoredSock.socket?.disconnect();

    // 11b. Active store impersonation succeeds and yields a valid owner session token
    const activeImpRes = await fetch(`${baseUrl}/api/admin/stores/${storeId}/impersonate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(activeImpRes.status, 200);
    const activeImpData = await activeImpRes.json();
    assert.equal(activeImpData.success, true);
    assert.ok(activeImpData.token);
    assert.equal(activeImpData.user._id, ownerId);
    assert.equal(activeImpData.store._id, storeId);

    const impStoreRes = await fetch(`${baseUrl}/api/store`, {
      headers: { Authorization: `Bearer ${activeImpData.token}` },
    });
    assert.equal(impStoreRes.status, 200);

    // 12. Staff-level suspension protection & enforcement
    // Cannot pass invalid status
    const badStatusRes = await fetch(`${baseUrl}/api/auth/users/${staffId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ status: 'banned_xyz' }),
    });
    assert.equal(badStatusRes.status, 400);

    // Admin endpoint rejects suspending the Owner directly
    const suspOwnerRes = await fetch(`${baseUrl}/api/admin/stores/${storeId}/staff/${ownerId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ status: 'suspended' }),
    });
    assert.equal(suspOwnerRes.status, 400);

    // Suspend the cashier staff member
    const suspStaffRes = await fetch(`${baseUrl}/api/admin/stores/${storeId}/staff/${staffId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ status: 'suspended' }),
    });
    assert.equal(suspStaffRes.status, 200);

    // Suspended staff blocked from login, HTTP, and Socket.IO, while owner still works
    const staffBlockedLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ number: staffPhone, password: 'staffpass123' }),
    });
    assert.equal(staffBlockedLogin.status, 403);
    assert.equal((await staffBlockedLogin.json()).code, 'USER_SUSPENDED');

    const staffBlockedApi = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.equal(staffBlockedApi.status, 403);
    assert.equal((await staffBlockedApi.json()).code, 'USER_SUSPENDED');

    const staffRejectedSock = await connectTestSocket(staffToken);
    assert.equal(staffRejectedSock.ok, false);
    assert.ok((staffRejectedSock.error || '').includes('USER_SUSPENDED'));

    const ownerStillOk = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(ownerStillOk.status, 200);

    // Reactivate staff via owner route PUT /api/auth/users/:id
    const reactivateStaffRes = await fetch(`${baseUrl}/api/auth/users/${staffId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ status: 'active' }),
    });
    assert.equal(reactivateStaffRes.status, 200);

    const staffRestoredApi = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.equal(staffRestoredApi.status, 200);

    const staffRestoredSock = await connectTestSocket(staffToken);
    assert.equal(staffRestoredSock.ok, true);
    staffRestoredSock.socket?.disconnect();
  });
});
