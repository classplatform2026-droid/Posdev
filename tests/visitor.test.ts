import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'http';
import {
  initDatabase,
  closeDatabase,
  UsersRepo,
  LandingVisitorsRepo,
  AccountRequestsRepo,
} from '../server/db.ts';
import { cache } from '../server/cache.ts';
import { generateToken } from '../server/auth.ts';
import { publicRouter } from '../server/routes/publicRoutes.ts';
import { adminRouter } from '../server/routes/adminRoutes.ts';

let server: http.Server;
let baseUrl = '';
const createdVisitorIds: string[] = [];
const createdRequestIds: string[] = [];

describe('Landing Visitor Tracking & Admin Analytics', () => {
  let adminToken = '';
  let storeUserToken = '';

  before(async () => {
    await initDatabase();

    const adminUser = await UsersRepo.findByEmail('admin@shoppos.com');
    assert.ok(adminUser, 'Seeded SuperAdmin user must exist');
    adminToken = generateToken(adminUser);

    const storeOwner = await UsersRepo.findByIdentifier('01700000001');
    if (storeOwner) {
      storeUserToken = generateToken(storeOwner);
    }

    const app = express();
    app.use(express.json());
    app.use('/api/public', publicRouter);
    app.use('/api/admin', adminRouter);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    for (const id of createdVisitorIds) {
      await LandingVisitorsRepo.delete(id).catch(() => {});
    }
    for (const id of createdRequestIds) {
      await AccountRequestsRepo.delete(id).catch(() => {});
    }
    cache.clear();
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await closeDatabase();
  });

  test('rejects invalid sessionId on /api/public/visitor-track', async () => {
    const res = await fetch(`${baseUrl}/api/public/visitor-track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: 'ab' }),
    });
    assert.equal(res.status, 400);
  });

  test('captures session attribution, monotonic scroll/duration, returning visitors, and demo conversion linking', async () => {
    const uniqueTag = Date.now().toString(36);
    const visitorId = `v_test_${uniqueTag}`;
    const session1 = `s_test1_${uniqueTag}`;
    const session2 = `s_test2_${uniqueTag}`;

    // 1. Initial page_view from mobile Facebook link with UTM params
    const res1 = await fetch(`${baseUrl}/api/public/visitor-track`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13; SM-A536B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Mobile Safari/537.36',
        'cf-ipcountry': 'BD',
      },
      body: JSON.stringify({
        visitorId,
        sessionId: session1,
        landingPath: `/?utm_source=facebook&utm_campaign=eid_${uniqueTag}`,
        referrer: 'https://l.facebook.com/l.php?u=shoppos',
        utmSource: 'facebook',
        utmMedium: 'paid',
        utmCampaign: `eid_${uniqueTag}`,
        screenResolution: '390x844',
        language: 'bn-BD',
        timezone: 'Asia/Dhaka',
        scrollPercent: 35,
        durationSeconds: 12,
        actionType: 'page_view',
        actionLabel: 'Landing Page Loaded',
      }),
    });
    assert.equal(res1.status, 200);
    const d1 = await res1.json();
    assert.equal(d1.success, true);
    assert.equal(d1.isReturning, false);
    if (d1.id) createdVisitorIds.push(d1.id);

    // 2. Subsequent interaction with lower scroll/duration must keep max, and allowlisted action updates flags
    const res1b = await fetch(`${baseUrl}/api/public/visitor-track`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13; SM-A536B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Mobile Safari/537.36',
      },
      body: JSON.stringify({
        visitorId,
        sessionId: session1,
        scrollPercent: 10,
        durationSeconds: 45,
        selectedPlanInterest: 'standard',
        actionType: 'clicked_whatsapp',
        actionLabel: 'Demo Direct WhatsApp',
      }),
    });
    assert.equal(res1b.status, 200);

    // 3. Submit demo request with session1 -> links conversion
    const testPhone = `018${String(Math.floor(10000000 + Math.random() * 89999999))}`;
    const testShopName = `Test Visitor Shop ${uniqueTag}`;
    const demoRes = await fetch(`${baseUrl}/api/public/demo-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shopName: testShopName,
        ownerPhone: testPhone,
        storeType: 'মুদি ও জেনারেল স্টোর',
        preferredPlan: 'standard',
        visitorSessionId: session1,
        utmSource: 'facebook',
        utmCampaign: `eid_${uniqueTag}`,
        referrerHost: 'l.facebook.com',
      }),
    });
    assert.equal(demoRes.status, 201);
    const allReqs = await AccountRequestsRepo.getAll();
    const matchedReq = allReqs.find((r) => r.ownerPhone === testPhone);
    assert.ok(matchedReq, 'Account request should be saved');
    createdRequestIds.push(matchedReq._id);
    assert.equal(matchedReq.visitorSessionId, session1);
    assert.equal(matchedReq.utmSource, 'facebook');

    // 4. Returning session with same visitorId
    const res2 = await fetch(`${baseUrl}/api/public/visitor-track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorId,
        sessionId: session2,
        scrollPercent: 80,
        durationSeconds: 30,
        actionType: 'page_view',
      }),
    });
    assert.equal(res2.status, 200);
    const d2 = await res2.json();
    assert.equal(d2.isReturning, true);
    if (d2.id) createdVisitorIds.push(d2.id);

    // 5. Unauthorized / non-admin blocked from /api/admin/visitors
    const unauthRes = await fetch(`${baseUrl}/api/admin/visitors`);
    assert.equal(unauthRes.status, 401);
    if (storeUserToken) {
      const storeRes = await fetch(`${baseUrl}/api/admin/visitors`, {
        headers: { Authorization: `Bearer ${storeUserToken}` },
      });
      assert.equal(storeRes.status, 403);
    }

    // 6. Admin queries visitors & checks monotonic scroll, conversion link, and filters
    const adminRes = await fetch(
      `${baseUrl}/api/admin/visitors?range=today&device=mobile&conversion=converted&search=${encodeURIComponent(testPhone)}`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert.equal(adminRes.status, 200);
    const adminData = await adminRes.json();
    assert.equal(adminData.success, true);
    assert.equal(adminData.visitors.length, 1);

    const vDoc = adminData.visitors[0];
    assert.equal(vDoc.deviceType, 'mobile');
    assert.equal(vDoc.os, 'Android');
    assert.equal(vDoc.maxScrollPercent, 35); // preserved monotonic max 35 over 10
    assert.equal(vDoc.durationSeconds, 45);
    assert.equal(vDoc.clickedWhatsapp, true);
    assert.equal(vDoc.selectedPlanInterest, 'standard');
    assert.equal(vDoc.convertedShopName, testShopName);
    assert.equal(vDoc.convertedPhone, testPhone);
    assert.equal(vDoc.country, 'BD');
    assert.equal(vDoc.visitCount, 1);
    assert.ok(Array.isArray(vDoc.actions) && vDoc.actions.length >= 2);
    assert.ok(vDoc.actions[0].timestamp, 'Action timeline entries must include timestamp');

    // Verify returning session visitCount = 2
    const allAdminRes = await fetch(
      `${baseUrl}/api/admin/visitors?range=today&search=${encodeURIComponent(visitorId)}`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert.equal(allAdminRes.status, 200);
    const allAdminData = await allAdminRes.json();
    const session2Doc = allAdminData.visitors.find((item: any) => item.sessionId === session2);
    assert.ok(session2Doc, 'Returning session must be present');
    assert.equal(session2Doc.visitCount, 2);

    // 7. Admin metrics include visitor counts
    const metricsRes = await fetch(`${baseUrl}/api/admin/metrics`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(metricsRes.status, 200);
    const metricsData = await metricsRes.json();
    assert.ok(metricsData.stats.totalVisitorsCount >= 2);
    assert.ok(metricsData.stats.visitorsTodayCount >= 2);

    // 8. Reject invalid olderThanDays instead of clearing all logs
    const invalidPurgeRes = await fetch(`${baseUrl}/api/admin/visitors?olderThanDays=abc`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(invalidPurgeRes.status, 400);

    // 9. Admin deletes a visitor session record
    const delRes = await fetch(`${baseUrl}/api/admin/visitors/${encodeURIComponent(d2.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delRes.status, 200);
  });
});
