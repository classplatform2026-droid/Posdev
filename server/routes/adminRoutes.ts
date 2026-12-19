import { Router, type Response } from 'express';
import bcrypt from 'bcryptjs';
import {
  StoreRepo,
  UsersRepo,
  AuditRepo,
  PlansRepo,
  PaymentsRepo,
  SupportRepo,
  AccountRequestsRepo,
  LandingVisitorsRepo,
  NoticesRepo,
  PlatformSettingsRepo,
  SYSTEM_FEATURE_DEFINITIONS,
  enforcePlanLimits,
} from '../db.ts';
import { authenticateToken, requireAdmin, type AuthRequest, generateToken } from '../auth.ts';
import { emitTicketUpdated, emitStoreUpdated, emitFeaturesUpdated, emitAdminNotice, emitUserUpdated, emitToAdmin } from '../socket.ts';
import { cache } from '../cache.ts';
import { getAdminAnalytics, type AnalyticsSalesRange } from '../services/adminAnalyticsService.ts';
import {
  getAdminBackupsOverview,
  createShopBackup,
  createBackupsForAllShops,
  updateBackupSettings,
  getBackupWithSnapshot,
  restoreShopFromSnapshot,
  deleteBackup,
  listBackupFolders,
  isValidDateKey,
  getFolderShopSnapshot,
  buildFolderDownloadBundle,
  restoreFullSystemFromDateFolder,
  restoreFromUploadedPayload,
  deleteBackupFolder,
  getBackupSettings,
} from '../services/backupService.ts';

export const adminRouter = Router();

adminRouter.use(authenticateToken as any, requireAdmin as any);

type StoreSubscriptionHealth = 'healthy' | 'expiring_soon' | 'expired' | 'free';

function getDhakaMonthKey(dateInput?: string | Date): string | null {
  try {
    const dt = dateInput ? new Date(dateInput) : new Date();
    if (isNaN(dt.getTime())) return null;
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
    })
      .format(dt)
      .slice(0, 7);
  } catch {
    return null;
  }
}

function getPreviousDhakaMonthKey(currentMonthKey: string): string {
  const [yearStr, monthStr] = currentMonthKey.split('-');
  const y = Number(yearStr) || new Date().getFullYear();
  const m = Number(monthStr) || 1;
  if (m <= 1) return `${y - 1}-12`;
  return `${y}-${String(m - 1).padStart(2, '0')}`;
}

function toWhatsappDigits(rawPhone?: string): string {
  const ascii = normalizeRequestPhone(String(rawPhone || ''));
  const digits = ascii.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('880') && digits.length >= 13) return digits;
  if (digits.startsWith('01') && digits.length === 11) return `88${digits}`;
  if (digits.startsWith('1') && digits.length === 10) return `880${digits}`;
  return digits;
}

function buildRenewalWhatsappUrl(params: {
  phone?: string;
  ownerName?: string;
  shopName: string;
  plan?: string;
  daysRemaining: number | null;
  subscriptionHealth: StoreSubscriptionHealth;
}): string {
  const waDigits = toWhatsappDigits(params.phone);
  if (!waDigits) return '';
  const greetingName = params.ownerName || params.shopName;
  const msg =
    params.subscriptionHealth === 'expired'
      ? `আসসালামু আলাইকুম ${greetingName},\nআপনার "${params.shopName}" দোকানের ShopPOS সাবস্ক্রিপশন মেয়াদ শেষ হয়ে গেছে। নিরবচ্ছিন্ন POS ও ড্যাশবোর্ড সেবা চালু রাখতে অনুগ্রহ করে রিনিউ করুন। প্রয়োজনে এই নম্বরে রিপ্লাই দিন।`
      : `আসসালামু আলাইকুম ${greetingName},\nআপনার "${params.shopName}" দোকানের ShopPOS (${params.plan || 'Standard'} প্ল্যান) সাবস্ক্রিপশনের মেয়াদ ${Math.max(1, params.daysRemaining || 1)} দিনের মধ্যে শেষ হতে যাচ্ছে। ঝামেলাহীনভাবে সেবা চালু রাখতে সময়মতো রিনিউ করুন।`;
  return `https://wa.me/${waDigits}?text=${encodeURIComponent(msg)}`;
}

function computeStoreSubscriptionHealth(
  store: any,
  nowMs = Date.now()
): { subscriptionHealth: StoreSubscriptionHealth; daysRemaining: number | null } {
  const sub = store?.subscription || {};
  const plan = String(sub.plan || 'Free');
  const planLower = plan.toLowerCase();
  const subStatus = String(sub.subscriptionStatus || sub.status || 'active').toLowerCase();
  const expiryMs = sub.expiryDate ? new Date(sub.expiryDate).getTime() : 0;
  const hasValidExpiry = !isNaN(expiryMs) && expiryMs > 0;

  if (subStatus === 'expired' || subStatus === 'cancelled' || (hasValidExpiry && expiryMs <= nowMs)) {
    const days = hasValidExpiry ? Math.ceil((expiryMs - nowMs) / 86400000) : 0;
    return {
      subscriptionHealth: 'expired',
      daysRemaining: days <= 0 ? days : 0,
    };
  }

  if (planLower !== 'free') {
    if (hasValidExpiry) {
      const days = Math.ceil((expiryMs - nowMs) / 86400000);
      return {
        subscriptionHealth: days <= 7 ? 'expiring_soon' : 'healthy',
        daysRemaining: days,
      };
    }
    return {
      subscriptionHealth: 'healthy',
      daysRemaining: null,
    };
  }

  return {
    subscriptionHealth: 'free',
    daysRemaining: null,
  };
}

adminRouter.get('/metrics', async (_req: AuthRequest, res: Response) => {
  try {
    const data = await cache.getOrSet('admin:metrics', async () => {
      const nowMs = Date.now();
      const todayDateKey = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dhaka',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(nowMs));

      const [stores, paymentSummary, openTicketsCount, pendingReqSummary, visitorSummary] = await Promise.all([
        StoreRepo.getAllStores(),
        PaymentsRepo.getMetricsSummary(),
        SupportRepo.countOpenTickets(),
        AccountRequestsRepo.getPendingSummary(5),
        LandingVisitorsRepo.getMetricsSummary(todayDateKey),
      ]);

      const ownerIds = [...new Set(stores.map((s) => s.ownerId).filter(Boolean))];
      const owners = await UsersRepo.findByIds(ownerIds);
      const ownerMap = new Map(owners.map((o) => [o._id, o]));

      const pendingPayments = paymentSummary.pendingList;
      const pendingPaymentsCount = paymentSummary.pendingCount;
      const pendingRequests = pendingReqSummary.items;
      const pendingRequestsCount = pendingReqSummary.count;

      const activeCount = stores.filter((s) => s.status === 'active').length;
      const suspendedCount = stores.filter((s) => s.status === 'suspended').length;

      const nowMonthKey = getDhakaMonthKey(new Date(nowMs)) || '';
      const prevMonthKey = nowMonthKey ? getPreviousDhakaMonthKey(nowMonthKey) : '';

      let paidActiveShops = 0;
      let freeShops = 0;
      let expiringSoonCount = 0;
      let expiredCount = 0;
      let thisMonthNewShops = 0;
      let prevMonthNewShops = 0;

      const renewalCandidates: Array<{
        id: string;
        _id: string;
        name: string;
        branch: string;
        ownerName: string;
        phone: string;
        whatsappPhone: string;
        whatsappUrl: string;
        plan: string;
        status: string;
        expiryDate?: string;
        daysRemaining: number | null;
        subscriptionHealth: StoreSubscriptionHealth;
      }> = [];

      stores.forEach((st) => {
        const owner = st.ownerId ? ownerMap.get(st.ownerId) : null;
        const ownerName = owner?.name || 'Store Owner';
        const contactPhone = owner?.phone || st.phone || '';
        const { subscriptionHealth, daysRemaining } = computeStoreSubscriptionHealth(st, nowMs);

        if (subscriptionHealth === 'free') {
          freeShops += 1;
        } else if (subscriptionHealth === 'expired') {
          expiredCount += 1;
        } else if (subscriptionHealth === 'expiring_soon') {
          paidActiveShops += 1;
          expiringSoonCount += 1;
        } else {
          paidActiveShops += 1;
        }

        const createdMonth = st.createdAt ? getDhakaMonthKey(st.createdAt) : null;
        if (createdMonth === nowMonthKey) thisMonthNewShops += 1;
        else if (createdMonth === prevMonthKey) prevMonthNewShops += 1;

        if (subscriptionHealth === 'expiring_soon' || subscriptionHealth === 'expired') {
          renewalCandidates.push({
            id: st._id,
            _id: st._id,
            name: st.name,
            branch: st.branch || 'Main Branch',
            ownerName,
            phone: contactPhone,
            whatsappPhone: toWhatsappDigits(contactPhone),
            whatsappUrl: buildRenewalWhatsappUrl({
              phone: contactPhone,
              ownerName,
              shopName: st.name,
              plan: st.subscription?.plan || 'Standard',
              daysRemaining,
              subscriptionHealth,
            }),
            plan: st.subscription?.plan || 'Standard',
            status: st.status,
            expiryDate: st.subscription?.expiryDate,
            daysRemaining,
            subscriptionHealth,
          });
        }
      });

      // Sort renewal queue: expired first (most recent / least negative), then expiring soonest
      renewalCandidates.sort((a, b) => {
        if (a.subscriptionHealth !== b.subscriptionHealth) {
          return a.subscriptionHealth === 'expired' ? -1 : 1;
        }
        return (a.daysRemaining ?? 999) - (b.daysRemaining ?? 999);
      });

      const totalRevenue = paymentSummary.totalRevenue;
      let monthlyRevenue = 0;
      let prevMonthRevenue = 0;

      paymentSummary.approvedRecords.forEach((p) => {
        const dt = p.approvedAt || p.submittedAt;
        const mKey = dt ? getDhakaMonthKey(dt) : null;
        if (!mKey) return;
        if (mKey === nowMonthKey) monthlyRevenue += Number(p.amount) || 0;
        else if (mKey === prevMonthKey) prevMonthRevenue += Number(p.amount) || 0;
      });

      const totalShopsGrowth =
        thisMonthNewShops > 0
          ? `+${thisMonthNewShops} this month`
          : prevMonthNewShops > 0
            ? `${prevMonthNewShops} last month`
            : 'No new shops this month';

      let monthlyRevenueGrowth = '৳ 0 vs last month';
      if (prevMonthRevenue > 0) {
        const pct = Math.round(((monthlyRevenue - prevMonthRevenue) / prevMonthRevenue) * 100);
        monthlyRevenueGrowth = `${pct >= 0 ? '+' : ''}${pct}% vs last month`;
      } else if (monthlyRevenue > 0) {
        monthlyRevenueGrowth = `+৳ ${monthlyRevenue.toLocaleString()} this month`;
      }

      const recentShopsRaw = [...stores]
        .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
        .slice(0, 5);

      const recentShops = recentShopsRaw.map((st) => {
        const owner = st.ownerId ? ownerMap.get(st.ownerId) : null;
        const { subscriptionHealth, daysRemaining } = computeStoreSubscriptionHealth(st, nowMs);
        return {
          id: st._id,
          name: st.name,
          owner: owner?.name || 'Store Owner',
          plan: st.subscription?.plan || 'Free',
          status: st.status,
          subscriptionHealth,
          daysRemaining,
          created: st.createdAt
            ? new Date(st.createdAt).toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' })
            : 'N/A',
        };
      });

      const pendingList = pendingPayments.slice(0, 5).map((p) => ({
        id: p._id,
        storeId: p.storeId,
        shop: p.storeName || 'Shop',
        amount: `৳ ${p.amount}`,
        rawAmount: p.amount,
        method: p.method,
        status: p.status,
        date: new Date(p.submittedAt).toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }),
        transactionId: p.transactionId,
      }));

      return {
        success: true,
        stats: {
          totalShops: stores.length,
          totalShopsActual: stores.length,
          totalShopsGrowth,
          thisMonthNewShops,
          activeShops: activeCount,
          activeShopsActual: activeCount,
          activeShopsGrowth: `${paidActiveShops} paid · ${freeShops} free`,
          paidActiveShops,
          freeShops,
          expiringSoonCount,
          expiredCount,
          renewalAlertsCount: expiringSoonCount + expiredCount,
          suspendedShops: suspendedCount,
          monthlyRevenue,
          prevMonthRevenue,
          totalRevenue,
          monthlyRevenueFormatted: `৳ ${monthlyRevenue.toLocaleString()}`,
          monthlyRevenueGrowth,
          pendingPayments: pendingPaymentsCount,
          pendingLabel: pendingPaymentsCount > 0 ? 'Needs review' : 'All clear',
          openTickets: openTicketsCount,
          pendingAccountRequests: pendingRequestsCount,
          visitorsTodayCount: visitorSummary.visitorsTodayCount,
          totalVisitorsCount: visitorSummary.totalVisitorsCount,
          convertedVisitorsCount: visitorSummary.convertedVisitorsCount,
        },
        recentShops,
        pendingPayments: pendingList,
        pendingAccountRequestsList: pendingRequests,
        renewalQueue: renewalCandidates.slice(0, 12),
      };
    }, 30000);

    return res.json(data);
  } catch (err) {
    console.error('Failed to load admin metrics:', err);
    return res.status(500).json({ error: 'Failed to retrieve admin dashboard metrics.' });
  }
});

adminRouter.get('/analytics', async (req: AuthRequest, res: Response) => {
  try {
    const rawMonths = Number(req.query.months);
    const months = rawMonths === 12 ? 12 : 6;

    const rawRange = String(req.query.salesRange || '30d').trim().toLowerCase();
    const salesRange: AnalyticsSalesRange =
      rawRange === 'month' || rawRange === 'all' ? rawRange : '30d';

    const rawInactiveDays = Number(req.query.inactiveDays);
    const inactiveDays =
      Number.isFinite(rawInactiveDays) && rawInactiveDays >= 1
        ? Math.min(365, Math.round(rawInactiveDays))
        : 7;

    const cacheKey = `admin:analytics:${months}:${salesRange}:${inactiveDays}`;
    const data = await cache.getOrSet(
      cacheKey,
      () => getAdminAnalytics({ months, salesRange, inactiveDays }),
      45000
    );

    return res.json(data);
  } catch (err) {
    console.error('Failed to load admin analytics:', err);
    return res.status(500).json({ error: 'Failed to retrieve admin analytics.' });
  }
});

adminRouter.get('/system/cache-status', async (_req: AuthRequest, res: Response) => {
  return res.json({
    success: true,
    cache: cache.getStats(),
  });
});

adminRouter.post('/system/cache-clear', async (_req: AuthRequest, res: Response) => {
  cache.clear();
  return res.json({
    success: true,
    message: 'All in-memory caches have been successfully purged. Fresh data will reload from MongoDB.',
    cache: cache.getStats(),
  });
});

adminRouter.get('/stores', async (req: AuthRequest, res: Response) => {
  try {
    const { status, type, plan, health, search } = req.query;
    const enriched = await cache.getOrSet('admin:stores:enriched', async () => {
      const [stores, usageByStore] = await Promise.all([
        StoreRepo.getAllStores(),
        StoreRepo.getAdminUsageCountsByStore(),
      ]);
      const ownerIds = [...new Set(stores.map((s) => s.ownerId).filter(Boolean))];
      const owners = await UsersRepo.findByIds(ownerIds);
      const ownerMap = new Map(owners.map((o) => [o._id, o]));
      const nowMs = Date.now();

      return stores.map((s) => {
        const owner = s.ownerId ? ownerMap.get(s.ownerId) : null;
        const ownerName = owner?.name || 'Shop Owner';
        const contactPhone = owner?.phone || s.phone || '';
        const { subscriptionHealth, daysRemaining } = computeStoreSubscriptionHealth(s, nowMs);
        const sub = (s.subscription || {}) as any;
        const isStd = (sub.plan || '').toLowerCase() === 'standard';
        const usage = usageByStore[s._id] || { productsCount: 0, monthlySalesCount: 0, staffCount: 1 };

        return {
          ...s,
          ownerName,
          ownerEmail: owner?.email || '',
          ownerPhone: contactPhone,
          whatsappPhone: toWhatsappDigits(contactPhone),
          subscriptionHealth,
          daysRemaining,
          usageSummary: {
            productsCount: usage.productsCount,
            productLimit: sub.productLimit ?? (isStd ? 500 : 120),
            monthlySalesCount: usage.monthlySalesCount,
            monthlySalesLimit: sub.monthlySalesLimit ?? (isStd ? -1 : 360),
            staffCount: Math.max(1, usage.staffCount),
            staffLimit: sub.staffLimit ?? (isStd ? 15 : 10),
          },
        };
      });
    }, 45000);

    let filtered = enriched;
    if (search && typeof search === 'string' && search.trim() !== '') {
      const q = search.trim().toLowerCase();
      const qDigits = q.replace(/\D/g, '');
      filtered = filtered.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.ownerName.toLowerCase().includes(q) ||
          (s.branch && s.branch.toLowerCase().includes(q)) ||
          s.phone.includes(q) ||
          (qDigits && (s.whatsappPhone || '').includes(qDigits))
      );
    }

    if (status && status !== 'all' && status !== 'All Status') {
      filtered = filtered.filter((s) => s.status.toLowerCase() === (status as string).toLowerCase());
    }

    if (type && type !== 'all' && type !== 'All Types') {
      filtered = filtered.filter((s) => s.storeType.toLowerCase() === (type as string).toLowerCase());
    }

    if (plan && plan !== 'all' && plan !== 'All Plans') {
      filtered = filtered.filter((s) => {
        const p = s.subscription?.plan || '';
        return p.toLowerCase().includes((plan as string).toLowerCase());
      });
    }

    if (health && health !== 'all') {
      const h = String(health).toLowerCase();
      filtered = filtered.filter((s) => {
        if (h === 'needs_renewal') {
          return s.subscriptionHealth === 'expiring_soon' || s.subscriptionHealth === 'expired';
        }
        if (h === 'paid_active') {
          return s.subscriptionHealth === 'healthy' || s.subscriptionHealth === 'expiring_soon';
        }
        return s.subscriptionHealth === h;
      });
      if (h === 'needs_renewal' || h === 'expiring_soon' || h === 'expired') {
        filtered = [...filtered].sort((a, b) => {
          if (a.subscriptionHealth !== b.subscriptionHealth) {
            return a.subscriptionHealth === 'expired' ? -1 : 1;
          }
          return (a.daysRemaining ?? 999) - (b.daysRemaining ?? 999);
        });
      }
    }

    const summary = {
      total: enriched.length,
      active: enriched.filter((s) => s.status === 'active').length,
      suspended: enriched.filter((s) => s.status === 'suspended').length,
      expiringSoon: enriched.filter((s) => s.subscriptionHealth === 'expiring_soon').length,
      expired: enriched.filter((s) => s.subscriptionHealth === 'expired').length,
      paidActive: enriched.filter((s) => s.subscriptionHealth === 'healthy' || s.subscriptionHealth === 'expiring_soon').length,
      free: enriched.filter((s) => s.subscriptionHealth === 'free').length,
    };

    return res.json({
      success: true,
      total: enriched.length,
      count: filtered.length,
      summary,
      stores: filtered,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to retrieve shops list.' });
  }
});

adminRouter.get('/stores/:storeId', async (req: AuthRequest, res: Response) => {
  try {
    const { storeId } = req.params;
    const details = await cache.getOrSet(`store:details:${storeId}`, async () => {
      return await StoreRepo.getStoreWithDetails(storeId);
    }, 45000);

    if (!details) {
      return res.status(404).json({ error: 'Store not found.' });
    }

    return res.json({ success: true, ...details });
  } catch {
    return res.status(500).json({ error: 'Failed to retrieve shop details.' });
  }
});

adminRouter.post('/stores', async (req: AuthRequest, res: Response) => {
  try {
    const {
      name,
      branch,
      storeType,
      phone,
      address,
      tagline,
      currency,
      taxRate,
      receiptFooter,
      printerSize,
      ownerName,
      ownerPhone,
      ownerEmail,
      ownerPassword,
      pin,
      plan,
      billingCycle,
      seedProducts,
    } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Shop name is required.' });
    }
    if (!phone || !phone.trim()) {
      return res.status(400).json({ error: 'Shop phone number is required.' });
    }
    if (!ownerName || !ownerName.trim()) {
      return res.status(400).json({ error: 'Owner name is required.' });
    }

    const cleanOwnerPhone = (ownerPhone || phone).toString().trim();
    if (!cleanOwnerPhone) {
      return res.status(400).json({ error: 'Owner mobile number is required for login.' });
    }

    // Check if phone already registered
    const existingUserByPhone = await UsersRepo.findByIdentifier(cleanOwnerPhone);
    if (existingUserByPhone) {
      return res.status(400).json({
        error: `A user account with mobile number "${cleanOwnerPhone}" already exists. Please use a different number.`,
      });
    }

    // If owner email provided, check duplicate
    if (ownerEmail && ownerEmail.trim()) {
      const existingUserByEmail = await UsersRepo.findByEmail(ownerEmail.trim());
      if (existingUserByEmail) {
        return res.status(400).json({ error: `A user with email "${ownerEmail.trim()}" already exists.` });
      }
    }

    const defaultPassword = (ownerPassword && ownerPassword.trim()) ? ownerPassword.trim() : '123456';
    const defaultPin = (pin && pin.trim()) ? pin.trim() : '1234';

    const result = await StoreRepo.createStoreWithAdmin({
      name: name.trim(),
      branch: branch ? branch.trim() : 'Main Branch',
      storeType: storeType || 'grocery',
      phone: phone.trim(),
      address: address ? address.trim() : 'Dhaka, Bangladesh',
      tagline: tagline ? tagline.trim() : 'Retail POS Store',
      currency: currency || '৳',
      taxRate: taxRate !== undefined ? Number(taxRate) : (storeType === 'grocery' ? 0 : 5),
      receiptFooter: receiptFooter ? receiptFooter.trim() : undefined,
      printerSize: printerSize === '58mm' ? '58mm' : '80mm',
      ownerName: ownerName.trim(),
      ownerEmail: ownerEmail ? ownerEmail.trim() : undefined,
      ownerPhone: cleanOwnerPhone,
      ownerPassword: defaultPassword,
      pin: defaultPin,
      plan: plan || 'Free',
      billingCycle: billingCycle || 'monthly',
      seedProducts: seedProducts !== false,
    });

    await AuditRepo.log({
      storeId: result.store._id,
      userId: req.user?._id || 'admin_console',
      userName: req.user?.name || 'Admin Manager',
      action: 'CREATE_SHOP',
      details: `Created new shop ${result.store.name} (${result.store._id}) for owner ${result.owner.name} (${result.owner.phone})`,
    });

    cache.invalidateStores();

    const waDigits = toWhatsappDigits(result.owner.phone);
    const waShareMsg = encodeURIComponent(
      `আসসালামু আলাইকুম ${result.owner.name},\nআপনার "${result.store.name}" দোকানের ShopPOS (${result.store.subscription?.plan || 'Free'} প্ল্যান) অ্যাকাউন্ট তৈরি করা হয়েছে!\n\nলগইন মোবাইল: ${result.owner.phone}\nপাসওয়ার্ড: ${defaultPassword}\nস্টাফ PIN: ${defaultPin}\n\nপ্রথমবার লগইন করে পাসওয়ার্ড পরিবর্তন করে নিতে পারবেন।`
    );

    return res.json({
      success: true,
      message: `Shop "${result.store.name}" created successfully.`,
      store: result.store,
      owner: result.owner,
      whatsappShareUrl: waDigits ? `https://wa.me/${waDigits}?text=${waShareMsg}` : '',
      credentials: {
        shopId: result.store._id,
        shopName: result.store.name,
        branch: result.store.branch,
        ownerName: result.owner.name,
        loginPhone: result.owner.phone,
        loginPassword: defaultPassword,
        pin: defaultPin,
        plan: result.store.subscription?.plan || 'Free',
      },
    });
  } catch (err) {
    console.error('Failed to create shop:', err);
    return res.status(500).json({ error: (err as Error).message || 'Failed to create shop.' });
  }
});

adminRouter.post('/stores/:storeId/impersonate', async (req: AuthRequest, res: Response) => {
  try {
    const storeId = String(req.params.storeId || '').trim();
    if (!storeId) {
      return res.status(400).json({ error: 'Store ID is required.' });
    }
    const store = await StoreRepo.getStore(storeId);
    if (!store) {
      return res.status(404).json({ error: 'Store not found.' });
    }

    const adminUser = req.user;
    if (!adminUser) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    // Issue a server-signed token keeping the Admin's real identity & role
    // while scoping store API/Socket requests to the target store.
    const token = generateToken(adminUser as any, { impersonatedStoreId: store._id });
    const { passwordHash: _, pinHash: __, password: ___, pin: ____, ...safeAdmin } = adminUser as any;

    await AuditRepo.log({
      storeId: store._id,
      userId: adminUser._id,
      userName: adminUser.name,
      action: 'ADMIN_IMPERSONATE_STORE',
      targetStoreId: store._id,
      details: `Admin "${adminUser.name}" opened Store POS for "${store.name}" (${store.status || 'active'})`,
    }).catch(() => {});

    return res.json({
      success: true,
      token,
      user: safeAdmin,
      store,
      impersonation: {
        active: true,
        storeId: store._id,
        storeName: store.name,
        storeStatus: store.status || 'active',
      },
    });
  } catch (err) {
    return res.status(500).json({ error: (err as Error).message || 'Failed to switch into store session.' });
  }
});

adminRouter.post('/impersonation/exit', async (req: AuthRequest, res: Response) => {
  try {
    const adminUser = req.user;
    if (!adminUser) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const previousStoreId = req.impersonatedStoreId || '';
    const token = generateToken(adminUser as any);
    const { passwordHash: _, pinHash: __, password: ___, pin: ____, ...safeAdmin } = adminUser as any;

    if (previousStoreId) {
      await AuditRepo.log({
        storeId: previousStoreId,
        userId: adminUser._id,
        userName: adminUser.name,
        action: 'ADMIN_EXIT_IMPERSONATION',
        targetStoreId: previousStoreId,
        details: `Admin "${adminUser.name}" returned to Admin Console from store ${previousStoreId}`,
      }).catch(() => {});
    }

    return res.json({
      success: true,
      token,
      user: safeAdmin,
      impersonation: null,
    });
  } catch (err) {
    return res.status(500).json({ error: (err as Error).message || 'Failed to exit store view.' });
  }
});

adminRouter.post('/stores/:storeId/suspend', async (req: AuthRequest, res: Response) => {
  try {
    const { storeId } = req.params;
    const { reason } = req.body;

    const store = await StoreRepo.getStore(storeId);
    if (!store) {
      return res.status(404).json({ error: 'Store not found.' });
    }

    const adminUser = {
      id: req.user?._id || 'admin_console',
      name: req.user?.name || 'Admin Manager',
    };

    const updated = await StoreRepo.suspendStore(
      storeId,
      reason || 'Your account has been suspended by the administrator.',
      adminUser
    );

    cache.invalidateStores(storeId);

    return res.json({
      success: true,
      message: `Store ${store.name} has been suspended. Affected owner/staff are logged out in realtime.`,
      store: updated,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to suspend store.' });
  }
});

adminRouter.post('/stores/:storeId/activate', async (req: AuthRequest, res: Response) => {
  try {
    const { storeId } = req.params;
    const store = await StoreRepo.getStore(storeId);
    if (!store) {
      return res.status(404).json({ error: 'Store not found.' });
    }

    const adminUser = {
      id: req.user?._id || 'admin_console',
      name: req.user?.name || 'Admin Manager',
    };

    const updated = await StoreRepo.activateStore(storeId, adminUser);
    cache.invalidateStores(storeId);

    return res.json({
      success: true,
      message: `Store ${store.name} has been activated.`,
      store: updated,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to activate store.' });
  }
});

adminRouter.post('/stores/:storeId/plan', async (req: AuthRequest, res: Response) => {
  try {
    const { storeId } = req.params;
    const { plan, planId, durationDays, billingCycle } = req.body;
    if (!plan) return res.status(400).json({ error: 'Plan name is required.' });

    const adminUser = {
      id: req.user?._id || 'admin_console',
      name: req.user?.name || 'Admin Manager',
    };

    const updated = await StoreRepo.changePlan(storeId, plan, planId, adminUser, {
      durationDays: durationDays !== undefined ? Number(durationDays) : undefined,
      billingCycle: billingCycle === 'yearly' ? 'yearly' : billingCycle === 'monthly' ? 'monthly' : undefined,
    });
    if (!updated) return res.status(404).json({ error: 'Store not found.' });

    cache.invalidateStores(storeId);
    cache.invalidatePayments();

    return res.json({
      success: true,
      message: `Plan changed to ${updated.subscription?.plan || plan} for ${updated.name}. Limits updated and broadcasted.`,
      store: updated,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to update store plan.' });
  }
});

adminRouter.put('/stores/:storeId/subscription', async (req: AuthRequest, res: Response) => {
  try {
    const { storeId } = req.params;
    const adminUser = {
      id: req.user?._id || 'admin_console',
      name: req.user?.name || 'Admin Manager',
    };

    const updated = await StoreRepo.updateSubscriptionControl(storeId, req.body || {}, adminUser);
    if (!updated) return res.status(404).json({ error: 'Store not found.' });

    cache.invalidateStores(storeId);
    cache.invalidatePayments();

    return res.json({
      success: true,
      message: `Subscription settings saved for "${updated.name}".`,
      subscription: updated.subscription,
      store: updated,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to update subscription settings.' });
  }
});

adminRouter.post('/stores/:storeId/expire-subscription', async (req: AuthRequest, res: Response) => {
  try {
    const { storeId } = req.params;
    const updated = await StoreRepo.expireSubscription(storeId);
    if (!updated) return res.status(404).json({ error: 'Store not found.' });

    await AuditRepo.log({
      storeId,
      adminId: req.user?._id || 'admin_console',
      userId: req.user?._id || 'admin_console',
      userName: req.user?.name || 'Super Admin',
      action: 'SUBSCRIPTION_EXPIRED_BY_ADMIN',
      targetStoreId: storeId,
      details: `Admin expired subscription and downgraded "${updated.name}" to Free plan.`,
    });

    cache.invalidateStores(storeId);
    cache.invalidatePayments();

    return res.json({
      success: true,
      message: `Subscription expired and "${updated.name}" switched to Free plan.`,
      subscription: updated.subscription,
      store: updated,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to expire subscription.' });
  }
});

adminRouter.post('/stores/:storeId/approve-payment', async (req: AuthRequest, res: Response) => {
  try {
    const { storeId } = req.params;
    const { paymentId, months } = req.body || {};
    const updated = await StoreRepo.approvePayment(storeId, paymentId, Number(months) || 1);
    if (!updated) return res.status(404).json({ error: 'Store not found.' });

    await AuditRepo.log({
      storeId,
      adminId: req.user?._id || 'admin_console',
      userId: req.user?._id || 'admin_console',
      userName: req.user?.name || 'Super Admin',
      action: 'SUBSCRIPTION_ACTIVATED_MANUAL',
      targetStoreId: storeId,
      details: `Admin activated Standard plan (${Number(months) || 1} month(s)) for "${updated.name}".`,
    });

    cache.invalidateStores(storeId);
    cache.invalidatePayments();

    return res.json({
      success: true,
      message: `Standard plan activated for "${updated.name}".`,
      subscription: updated.subscription,
      store: updated,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to activate subscription.' });
  }
});

adminRouter.post('/stores/:storeId/subscription-status', async (req: AuthRequest, res: Response) => {
  try {
    const { storeId } = req.params;
    const { status } = req.body;
    if (!status || !['active', 'pending', 'expired', 'cancelled'].includes(status)) {
      return res.status(400).json({ error: 'Valid status is required: active, pending, expired, cancelled.' });
    }

    const adminUser = {
      id: req.user?._id || 'admin_console',
      name: req.user?.name || 'Admin Manager',
    };

    const updated = await StoreRepo.changeSubscriptionStatus(storeId, status, adminUser);
    if (!updated) return res.status(404).json({ error: 'Store not found.' });

    cache.invalidateStores(storeId);

    return res.json({
      success: true,
      message: `Subscription status for "${updated.name}" set to "${status}".`,
      store: updated,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to update subscription status.' });
  }
});

adminRouter.put('/stores/:storeId', async (req: AuthRequest, res: Response) => {
  try {
    const { storeId } = req.params;
    const { name, branch, phone, address, storeType } = req.body;

    const existing = await StoreRepo.getStore(storeId);
    if (!existing) return res.status(404).json({ error: 'Store not found.' });

    const updated = await StoreRepo.updateStore(storeId, {
      name: name ?? existing.name,
      branch: branch ?? existing.branch,
      phone: phone ?? existing.phone,
      address: address ?? existing.address,
      storeType: storeType ?? existing.storeType,
    });

    cache.invalidateStores(storeId);

    return res.json({
      success: true,
      message: `Shop "${updated?.name}" details updated successfully.`,
      store: updated,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to update shop details.' });
  }
});

adminRouter.post('/stores/:storeId/extend-subscription', async (req: AuthRequest, res: Response) => {
  try {
    const { storeId } = req.params;
    const days = Number(req.body.days) || 30;

    const adminUser = {
      id: req.user?._id || 'admin_console',
      name: req.user?.name || 'Admin Manager',
    };

    const updated = await StoreRepo.extendSubscription(storeId, days, adminUser);
    if (!updated) return res.status(404).json({ error: 'Store not found.' });

    cache.invalidateStores(storeId);
    cache.invalidatePayments();

    return res.json({
      success: true,
      message: `Subscription extended by ${days} days for ${updated.name}.`,
      store: updated,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to extend subscription.' });
  }
});

adminRouter.delete('/stores/:storeId', async (req: AuthRequest, res: Response) => {
  try {
    const { storeId } = req.params;
    const { adminPassword } = (req.body || {}) as { adminPassword?: string };

    if (!adminPassword || !String(adminPassword).trim()) {
      return res.status(400).json({ error: 'Administrator password is required to delete a store.' });
    }

    const adminUser = req.user;
    if (!adminUser) {
      return res.status(401).json({ error: 'Unauthorized.' });
    }
    const freshAdmin = await UsersRepo.findById(adminUser._id);
    const storedHash = freshAdmin?.passwordHash || adminUser.passwordHash;
    const storedPass = freshAdmin?.password || adminUser.password;
    let passwordMatches = false;
    if (storedHash) {
      passwordMatches = await bcrypt.compare(String(adminPassword), storedHash);
    } else if (storedPass) {
      passwordMatches = String(adminPassword) === storedPass;
    }
    if (!passwordMatches) {
      return res.status(403).json({ error: 'Incorrect administrator password.' });
    }

    const store = await StoreRepo.getStore(storeId);
    if (!store) return res.status(404).json({ error: 'Store not found.' });

    const deleted = await StoreRepo.deleteStore(storeId);
    if (!deleted) return res.status(500).json({ error: 'Failed to delete store.' });

    cache.invalidateStores();

    await AuditRepo.log({
      storeId: 'admin_console',
      adminId: req.user?._id || 'admin_console',
      userId: req.user?._id || 'admin_console',
      userName: req.user?.name || 'Super Admin',
      action: 'DELETE_STORE',
      targetStoreId: storeId,
      details: `Permanently deleted store "${store.name}" (ID: ${storeId}) and all associated records.`,
    });

    return res.json({
      success: true,
      message: `Store "${store.name}" and all associated data have been permanently deleted.`,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to delete store.' });
  }
});

adminRouter.post('/stores/:storeId/staff', async (req: AuthRequest, res: Response) => {
  try {
    const { storeId } = req.params;
    const { name, email, role, password, pin, phone } = req.body || {};

    if (!name || !String(name).trim() || !email || !String(email).trim() || !role) {
      return res.status(400).json({ error: 'Name, email, and role are required.' });
    }

    const normalizedRole = role === 'Manager' ? 'Manager' : role === 'Cashier' ? 'Cashier' : null;
    if (!normalizedRole) {
      return res.status(400).json({ error: 'Staff role must be Manager or Cashier.' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }

    const rawPassword = password !== undefined && password !== null && String(password).trim() !== ''
      ? String(password).trim()
      : '123456';
    if (rawPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }

    const rawPin = pin !== undefined && pin !== null && String(pin).trim() !== ''
      ? String(pin).trim()
      : '1234';
    if (!/^\d{4,6}$/.test(rawPin)) {
      return res.status(400).json({ error: 'PIN must be 4 to 6 digits.' });
    }

    const store = await StoreRepo.getStore(storeId);
    if (!store) return res.status(404).json({ error: 'Store not found.' });

    const limitCheck = await enforcePlanLimits(storeId, 'staff');
    if (!limitCheck.allowed) {
      return res.status(403).json({
        error: limitCheck.message,
        code: 'PLAN_LIMIT_REACHED',
        limit: limitCheck.limit,
        current: limitCheck.current,
      });
    }

    const existing = await UsersRepo.findByEmail(normalizedEmail);
    if (existing) return res.status(400).json({ error: 'A user with this email already exists.' });

    const defaultPermissions =
      normalizedRole === 'Manager'
        ? ['pos.checkout', 'pos.discount', 'products.create', 'products.edit', 'products.stock', 'sales.view', 'sales.refund']
        : ['pos.checkout', 'sales.view'];

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(rawPassword, salt);
    const pinHash = await bcrypt.hash(rawPin, salt);

    const user = await UsersRepo.create({
      name: String(name).trim(),
      email: normalizedEmail,
      role: normalizedRole,
      passwordHash,
      pinHash,
      phone: phone ? String(phone).trim() : '',
      status: 'active',
      storeId,
      permissions: defaultPermissions,
    });

    cache.invalidateUsers(storeId);

    const { passwordHash: _ph, pinHash: _pnh, password: _pw, pin: _p, ...safeUser } = user as any;

    return res.json({
      success: true,
      message: `Staff member "${safeUser.name}" added to store "${store.name}".`,
      user: safeUser,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to add staff member.' });
  }
});

adminRouter.patch('/stores/:storeId/staff/:userId/status', async (req: AuthRequest, res: Response) => {
  try {
    const { storeId, userId } = req.params;
    const { status } = req.body;

    if (!status || !['active', 'suspended', 'inactive'].includes(status)) {
      return res.status(400).json({ error: 'Valid status required: active, suspended, inactive.' });
    }

    const target = await UsersRepo.findById(userId);
    if (!target || (target.storeId && target.storeId !== storeId)) {
      return res.status(404).json({ error: 'Staff member not found in this store.' });
    }

    if (target._id === req.user?._id || target.role === 'SuperAdmin' || target.role === 'Admin') {
      return res.status(403).json({ error: 'Platform administrator accounts cannot be suspended here.' });
    }

    if (target.role === 'Owner' && status !== 'active') {
      return res.status(400).json({ error: 'Use "Suspend Shop" to suspend the store owner workspace.' });
    }

    const adminUser = {
      id: req.user?._id || 'admin_console',
      name: req.user?.name || 'Admin Manager',
    };

    const updated = await UsersRepo.updateUserStatus(storeId, userId, status, adminUser);
    if (!updated) return res.status(404).json({ error: 'Staff member not found.' });

    cache.invalidateUsers(storeId, userId);

    return res.json({
      success: true,
      message: `Staff member "${updated.name}" status changed to "${status}".`,
      user: updated,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to update staff status.' });
  }
});

adminRouter.put('/stores/:storeId/staff/:userId', async (req: AuthRequest, res: Response) => {
  try {
    const { storeId, userId } = req.params;
    const { role, permissions } = req.body;

    if (!role) {
      return res.status(400).json({ error: 'Role is required.' });
    }

    const adminUser = {
      id: req.user?._id || 'admin_console',
      name: req.user?.name || 'Admin Manager',
    };

    const updated = await UsersRepo.updateUserRoleAndPermissions(
      storeId,
      userId,
      role,
      Array.isArray(permissions) ? permissions : ['pos.checkout', 'sales.view'],
      adminUser
    );

    if (!updated) return res.status(404).json({ error: 'Staff member not found.' });

    cache.invalidateUsers(storeId);

    return res.json({
      success: true,
      message: `Staff member "${updated.name}" role updated to "${role}".`,
      user: updated,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to update staff role.' });
  }
});

adminRouter.get('/plans', async (_req: AuthRequest, res: Response) => {
  try {
    const data = await cache.getOrSet('admin:plans:all', async () => {
      const plans = await PlansRepo.getAll();
      const stores = await StoreRepo.getAllStores();

      const recentSubs = stores.map((s) => ({
        id: s._id,
        shop: s.name,
        plan: s.subscription?.plan || 'Free',
        status: s.subscription?.status || 'active',
        expires: s.subscription?.expiryDate
          ? new Date(s.subscription.expiryDate).toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' })
          : 'Oct 02, 2026',
      }));

      return {
        plans,
        recentSubscriptions: recentSubs,
      };
    }, 180000);

    return res.json({ success: true, ...data });
  } catch {
    return res.status(500).json({ error: 'Failed to retrieve plans.' });
  }
});

adminRouter.post('/plans', async (req: AuthRequest, res: Response) => {
  try {
    const { name, price, billingPeriod, staffLimit, productLimit, features } = req.body;
    if (!name || price === undefined) {
      return res.status(400).json({ error: 'Plan name and price are required.' });
    }

    const created = await PlansRepo.create({
      name,
      price: Number(price),
      billingPeriod: billingPeriod || 'month',
      status: 'active',
      staffLimit: staffLimit !== undefined ? Number(staffLimit) : 10,
      productLimit: productLimit !== undefined ? Number(productLimit) : 500,
      features: Array.isArray(features) ? features : ['POS Access'],
    });

    cache.invalidatePlans();
    return res.json({ success: true, plan: created });
  } catch {
    return res.status(500).json({ error: 'Failed to create plan.' });
  }
});

adminRouter.put('/plans/:planId', async (req: AuthRequest, res: Response) => {
  try {
    const { planId } = req.params;
    const updated = await PlansRepo.update(planId, req.body);
    if (!updated) return res.status(404).json({ error: 'Plan not found.' });

    cache.invalidatePlans();
    return res.json({ success: true, plan: updated });
  } catch {
    return res.status(500).json({ error: 'Failed to update plan.' });
  }
});

adminRouter.delete('/plans/:planId', async (req: AuthRequest, res: Response) => {
  try {
    const { planId } = req.params;
    const current = await PlansRepo.getById(planId);
    if (!current) return res.status(404).json({ error: 'Plan not found.' });

    // Check if any stores are actively using this plan
    const allStores = await StoreRepo.getAllStores();
    const usingStores = allStores.filter(
      (s) => (s.subscription?.plan || '').toLowerCase() === current.name.toLowerCase()
    );
    if (usingStores.length > 0) {
      return res.status(400).json({
        error: `Cannot delete plan "${current.name}" because it is currently assigned to ${usingStores.length} store(s). Please migrate those stores first.`,
      });
    }

    const success = await PlansRepo.delete(planId);
    if (!success) return res.status(500).json({ error: 'Failed to delete plan.' });

    cache.invalidatePlans();

    await AuditRepo.log({
      storeId: 'admin_console',
      adminId: req.user?._id || 'admin_console',
      userId: req.user?._id || 'admin_console',
      userName: req.user?.name || 'Super Admin',
      action: 'DELETE_PLAN',
      details: `Admin deleted subscription plan "${current.name}" (ID: ${planId})`,
    });

    return res.json({ success: true, message: `Plan "${current.name}" has been removed.` });
  } catch {
    return res.status(500).json({ error: 'Failed to delete plan.' });
  }
});

adminRouter.get('/payments', async (req: AuthRequest, res: Response) => {
  try {
    const { status, method, search } = req.query;
    const allPayments = await PaymentsRepo.getAll();
    const trxCounts = new Map<string, number>();
    allPayments.forEach((p) => {
      const key = String(p.transactionId || '').trim().toUpperCase();
      if (!key) return;
      trxCounts.set(key, (trxCounts.get(key) || 0) + 1);
    });

    const cacheKey = `admin:payments:${status || 'all'}:${method || 'all'}`;
    let list = await cache.getOrSet(cacheKey, async () => {
      return await PaymentsRepo.getAll({
        status: typeof status === 'string' && status !== 'all' ? status : undefined,
        method: typeof method === 'string' && method !== 'all' ? method : undefined,
      });
    }, 20000);

    if (search && typeof search === 'string' && search.trim() !== '') {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (p) =>
          p.storeName.toLowerCase().includes(q) ||
          p.transactionId.toLowerCase().includes(q) ||
          (p.ownerName && p.ownerName.toLowerCase().includes(q)) ||
          (p.senderPhone && p.senderPhone.toLowerCase().includes(q))
      );
    }

    const enrichedList = list.map((p) => {
      const key = String(p.transactionId || '').trim().toUpperCase();
      return {
        ...p,
        duplicateTransactionCount: key ? (trxCounts.get(key) || 1) : 1,
      };
    });

    return res.json({ success: true, payments: enrichedList, total: enrichedList.length });
  } catch {
    return res.status(500).json({ error: 'Failed to retrieve payments.' });
  }
});

adminRouter.post('/payments', async (req: AuthRequest, res: Response) => {
  try {
    const { storeId, amount, method, transactionId, planName, status, notes, senderPhone } = req.body;
    if (!storeId || amount === undefined || !transactionId) {
      return res.status(400).json({ error: 'Store, amount, and transaction ID are required.' });
    }

    const store = await StoreRepo.getStore(storeId);
    if (!store) {
      return res.status(404).json({ error: 'Store not found.' });
    }

    const allUsers = await UsersRepo.getAll(storeId);
    const owner = (await UsersRepo.findById(store.ownerId)) || allUsers.find((u) => u.role === 'Owner' || u.role === 'SuperAdmin');

    const payment = await PaymentsRepo.create({
      storeId,
      storeName: store.name,
      ownerName: owner?.name || 'Store Owner',
      ownerPhone: owner?.phone || store.phone,
      senderPhone: senderPhone || owner?.phone || store.phone,
      planName: planName || store.subscription?.plan || 'Standard',
      plan: planName || store.subscription?.plan || 'Standard',
      billingCycle: store.subscription?.billingCycle || 'monthly',
      transactionId: transactionId.trim(),
      amount: Number(amount) || 0,
      method: method || 'bKash',
      status: status || 'approved',
      submittedAt: new Date().toISOString(),
      notes: notes || 'Payment added by Admin',
    });

    if (payment.status === 'approved') {
      const adminUser = {
        id: req.user?._id || 'admin_console',
        name: req.user?.name || 'Admin Manager',
      };
      await PaymentsRepo.approve(payment._id, adminUser);
    }

    cache.invalidatePayments();
    cache.invalidateStores(storeId);

    return res.status(201).json({ success: true, payment });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to add payment.' });
  }
});

adminRouter.post('/payments/:paymentId/approve', async (req: AuthRequest, res: Response) => {
  try {
    const { paymentId } = req.params;
    const adminUser = {
      id: req.user?._id || 'admin_console',
      name: req.user?.name || 'Admin Manager',
    };

    const result = await PaymentsRepo.approve(paymentId, adminUser);
    if (!result.payment) {
      return res.status(404).json({ error: 'Payment record not found.' });
    }

    cache.invalidatePayments();
    cache.invalidateStores(result.payment.storeId);

    return res.json({
      success: true,
      message: `Payment ${result.payment.transactionId} approved successfully. Related shop subscription has been activated in realtime.`,
      payment: result.payment,
      store: result.store,
    });
  } catch (err) {
    console.error('Approve payment error:', err);
    return res.status(500).json({ error: 'Failed to approve payment.' });
  }
});

adminRouter.post('/payments/:paymentId/reject', async (req: AuthRequest, res: Response) => {
  try {
    const { paymentId } = req.params;
    const { reason } = req.body;
    const adminUser = {
      id: req.user?._id || 'admin_console',
      name: req.user?.name || 'Admin Manager',
    };

    const updated = await PaymentsRepo.reject(paymentId, reason, adminUser);
    if (!updated) {
      return res.status(404).json({ error: 'Payment record not found.' });
    }

    cache.invalidatePayments();
    cache.invalidateStores(updated.storeId);

    return res.json({
      success: true,
      message: `Payment ${updated.transactionId} was rejected.`,
      payment: updated,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to reject payment.' });
  }
});

adminRouter.get('/support', async (req: AuthRequest, res: Response) => {
  try {
    const { status, priority, search } = req.query;
    const cacheKey = `admin:support:${status || 'all'}:${priority || 'all'}`;
    let list = await cache.getOrSet(cacheKey, async () => {
      return await SupportRepo.getAll({
        status: typeof status === 'string' && status !== 'all' ? status : undefined,
        priority: typeof priority === 'string' && priority !== 'all' ? priority : undefined,
      });
    }, 20000);

    if (search && typeof search === 'string' && search.trim() !== '') {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (t) =>
          t.subject.toLowerCase().includes(q) ||
          t.storeName.toLowerCase().includes(q) ||
          t.ownerName.toLowerCase().includes(q)
      );
    }

    return res.json({ success: true, tickets: list });
  } catch {
    return res.status(500).json({ error: 'Failed to retrieve support tickets.' });
  }
});

adminRouter.get('/support/:ticketId', async (req: AuthRequest, res: Response) => {
  try {
    const { ticketId } = req.params;
    const ticket = await SupportRepo.getById(ticketId);
    if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
    return res.json({ success: true, ticket });
  } catch {
    return res.status(500).json({ error: 'Failed to retrieve ticket details.' });
  }
});

adminRouter.post('/support/:ticketId/reply', async (req: AuthRequest, res: Response) => {
  try {
    const { ticketId } = req.params;
    const { text } = req.body;
    if (!text || text.trim() === '') {
      return res.status(400).json({ error: 'Reply text cannot be empty.' });
    }

    const updated = await SupportRepo.addReply(ticketId, {
      sender: req.user?.name || 'Admin Manager',
      senderRole: req.user?.role || 'SuperAdmin',
      text: text.trim(),
    });

    if (!updated) return res.status(404).json({ error: 'Ticket not found.' });

    cache.invalidateSupport();
    emitTicketUpdated(ticketId, updated);

    return res.json({ success: true, ticket: updated });
  } catch {
    return res.status(500).json({ error: 'Failed to send reply.' });
  }
});

adminRouter.patch('/support/:ticketId/status', async (req: AuthRequest, res: Response) => {
  try {
    const { ticketId } = req.params;
    const { status } = req.body;
    if (!status) return res.status(400).json({ error: 'Status is required.' });

    const updated = await SupportRepo.updateStatus(ticketId, status);
    if (!updated) return res.status(404).json({ error: 'Ticket not found.' });

    cache.invalidateSupport();
    emitTicketUpdated(ticketId, updated);

    return res.json({ success: true, ticket: updated });
  } catch {
    return res.status(500).json({ error: 'Failed to update ticket status.' });
  }
});

adminRouter.post('/support', async (req: AuthRequest, res: Response) => {
  try {
    const { storeId, storeName, ownerName, ownerEmail, subject, priority, initialMessage } = req.body;
    if (!subject || !ownerName) {
      return res.status(400).json({ error: 'Subject and owner name are required.' });
    }

    const created = await SupportRepo.create(
      {
        storeId: storeId || 'store_001',
        storeName: storeName || 'Store',
        ownerName,
        ownerEmail: ownerEmail || 'owner@shoppos.com',
        subject,
        priority: priority || 'medium',
        status: 'open',
      },
      initialMessage
    );

    cache.invalidateSupport();
    emitTicketUpdated(created._id, created);

    return res.json({ success: true, ticket: created });
  } catch {
    return res.status(500).json({ error: 'Failed to create support ticket.' });
  }
});

adminRouter.get('/settings', async (req: AuthRequest, res: Response) => {
  try {
    const settings = await cache.getOrSet('admin:settings', async () => {
      return await PlatformSettingsRepo.getSettings();
    }, 300000);

    return res.json({
      success: true,
      settings,
      currentAdmin: {
        id: req.user?._id,
        name: req.user?.name || settings.name,
        email: req.user?.email || settings.email,
        role: req.user?.role,
      },
    });
  } catch {
    return res.status(500).json({ error: 'Failed to retrieve platform settings.' });
  }
});

adminRouter.put('/settings/profile', async (req: AuthRequest, res: Response) => {
  try {
    const { name, email, password } = req.body || {};
    const adminId = req.user?._id;
    if (!adminId) return res.status(401).json({ error: 'Unauthorized.' });

    if (name !== undefined && !String(name).trim()) {
      return res.status(400).json({ error: 'Admin name cannot be empty.' });
    }

    let normalizedEmail: string | undefined;
    if (email !== undefined) {
      normalizedEmail = String(email).trim().toLowerCase();
      if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        return res.status(400).json({ error: 'Please provide a valid email address.' });
      }
      const existing = await UsersRepo.findByEmail(normalizedEmail);
      if (existing && String(existing._id) !== String(adminId)) {
        return res.status(400).json({ error: 'This email is already associated with another account.' });
      }
    }

    let cleanPassword: string | undefined;
    if (password !== undefined && String(password).trim() !== '') {
      cleanPassword = String(password).trim();
      if (cleanPassword.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      }
    }

    const updatedUser = await PlatformSettingsRepo.updateAdminProfile(adminId, {
      name: name !== undefined ? String(name).trim() : undefined,
      email: normalizedEmail,
      password: cleanPassword,
    });
    if (!updatedUser) {
      return res.status(404).json({ error: 'Administrator user not found.' });
    }
    cache.invalidateSettings();

    return res.json({
      success: true,
      message: 'Admin profile updated successfully.',
      admin: { id: updatedUser._id, name: updatedUser.name, email: updatedUser.email },
    });
  } catch {
    return res.status(500).json({ error: 'Failed to update admin profile.' });
  }
});

adminRouter.put('/settings/platform', async (req: AuthRequest, res: Response) => {
  try {
    const updated = await PlatformSettingsRepo.updateSettings(req.body);
    cache.invalidateSettings();
    return res.json({ success: true, message: 'Platform settings updated successfully.', settings: updated });
  } catch {
    return res.status(500).json({ error: 'Failed to update platform settings.' });
  }
});

adminRouter.get('/audit-logs', async (_req: AuthRequest, res: Response) => {
  try {
    const logs = await AuditRepo.getAll(50);
    return res.json({ success: true, logs });
  } catch {
    return res.status(500).json({ error: 'Failed to retrieve audit logs.' });
  }
});

// GET /api/admin/features - List feature definitions and all stores with their feature switches
adminRouter.get('/features', async (_req: AuthRequest, res: Response) => {
  try {
    const stores = await StoreRepo.getAllStores();
    const settings = await PlatformSettingsRepo.getSettings();

    return res.json({
      success: true,
      definitions: SYSTEM_FEATURE_DEFINITIONS,
      globalFeatures: settings.defaultFeatures || {},
      stores: stores.map((s) => ({
        id: s._id,
        _id: s._id,
        name: s.name,
        branch: s.branch,
        ownerId: s.ownerId,
        status: s.status,
        plan: s.subscription?.plan || 'Free',
        features: s.features || {},
      })),
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to fetch features.' });
  }
});

// PUT /api/admin/stores/:storeId/features - Update feature switches for a specific store
adminRouter.put('/stores/:storeId/features', async (req: AuthRequest, res: Response) => {
  try {
    const { storeId } = req.params;
    const { features } = req.body;

    if (!features || typeof features !== 'object') {
      return res.status(400).json({ error: 'Invalid features payload.' });
    }

    const store = await StoreRepo.getStore(storeId);
    if (!store) return res.status(404).json({ error: 'Store not found.' });

    const updated = await StoreRepo.updateStore(storeId, {
      features: { ...(store.features || {}), ...features },
    });

    await AuditRepo.log({
      storeId,
      adminId: req.user?.id || 'admin_console',
      userId: req.user?.id || 'admin_console',
      userName: req.user?.name || 'Super Admin',
      action: 'STORE_FEATURES_UPDATED',
      targetStoreId: storeId,
      newValue: features,
      details: `Admin updated features & page access for store "${store.name}"`,
    });

    cache.invalidateStores(storeId);

    if (updated) {
      emitStoreUpdated(storeId, updated);
      emitFeaturesUpdated(storeId, updated.features || {});
    }

    return res.json({
      success: true,
      message: `Features for "${store.name}" updated successfully.`,
      features: updated?.features || {},
      store: updated,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to update store features.' });
  }
});

// PUT /api/admin/features/global - Update system-wide global feature defaults
adminRouter.put('/features/global', async (req: AuthRequest, res: Response) => {
  try {
    const { features, applyToAllStores } = req.body;

    if (!features || typeof features !== 'object') {
      return res.status(400).json({ error: 'Invalid features payload.' });
    }

    const current = await PlatformSettingsRepo.getSettings();
    const merged = { ...(current.defaultFeatures || {}), ...features };
    await PlatformSettingsRepo.updateSettings({ defaultFeatures: merged });

    if (applyToAllStores) {
      const stores = await StoreRepo.getAllStores();
      for (const st of stores) {
        const updated = await StoreRepo.updateStore(st._id, {
          features: { ...(st.features || {}), ...features },
        });
        cache.invalidateStores(st._id);
        if (updated) {
          emitStoreUpdated(st._id, updated);
          emitFeaturesUpdated(st._id, updated.features || {});
        }
      }
    }

    await AuditRepo.log({
      storeId: 'platform',
      adminId: req.user?.id || 'admin_console',
      userId: req.user?.id || 'admin_console',
      userName: req.user?.name || 'Super Admin',
      action: 'GLOBAL_FEATURES_UPDATED',
      newValue: { features, applyToAllStores },
      details: `Admin updated global default features${applyToAllStores ? ' (applied to all shops)' : ''}`,
    });

    return res.json({
      success: true,
      message: applyToAllStores
        ? 'Global features updated and applied to all stores successfully.'
        : 'Global default features updated successfully.',
      defaultFeatures: merged,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to update global features.' });
  }
});

// GET /api/admin/notices - Retrieve sent admin notices
adminRouter.get('/notices', async (req: AuthRequest, res: Response) => {
  try {
    const storeId = typeof req.query.storeId === 'string' ? req.query.storeId.trim() : undefined;
    const notices = await NoticesRepo.getAll(storeId);
    return res.json({ success: true, notices });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to retrieve notices.' });
  }
});

// POST /api/admin/notices - Send direct notice, segment notice, or broadcast to all shops
adminRouter.post('/notices', async (req: AuthRequest, res: Response) => {
  try {
    const rawTarget = typeof req.body?.targetStoreId === 'string' ? req.body.targetStoreId.trim() : 'all';
    const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const rawPriority = req.body?.priority;

    if (!rawTitle || rawTitle.length < 2) {
      return res.status(400).json({ error: 'Notice title is required.' });
    }
    if (!rawMessage || rawMessage.length < 2) {
      return res.status(400).json({ error: 'Notice message is required.' });
    }

    const priority: 'info' | 'warning' | 'urgent' = ['info', 'warning', 'urgent'].includes(rawPriority)
      ? rawPriority
      : 'info';

    const VALID_SEGMENTS = new Map<string, string>([
      ['segment:free', 'Free Plan Shops'],
      ['segment:standard', 'Standard Plan Shops'],
      ['segment:expiring_soon', 'Expiring Soon (<=7d)'],
      ['segment:expired', 'Expired Paid Shops'],
    ]);

    let targetStoreName = 'All Shops';
    let targetStoreIds: string[] | undefined;
    let targetSegment: string | undefined;

    if (VALID_SEGMENTS.has(rawTarget)) {
      const allStores = await StoreRepo.getAllStores();
      const nowMs = Date.now();
      const matched = allStores.filter((st) => {
        const { subscriptionHealth } = computeStoreSubscriptionHealth(st, nowMs);
        if (rawTarget === 'segment:free') return subscriptionHealth === 'free';
        if (rawTarget === 'segment:standard') {
          return (st.subscription?.plan || '').toLowerCase() === 'standard' && subscriptionHealth !== 'expired';
        }
        if (rawTarget === 'segment:expiring_soon') return subscriptionHealth === 'expiring_soon';
        if (rawTarget === 'segment:expired') return subscriptionHealth === 'expired';
        return false;
      });
      if (matched.length === 0) {
        return res.status(400).json({ error: `No stores currently match "${VALID_SEGMENTS.get(rawTarget)}".` });
      }
      targetStoreIds = matched.map((st) => st._id);
      targetSegment = rawTarget;
      targetStoreName = `${VALID_SEGMENTS.get(rawTarget)} (${matched.length} shops)`;
    } else if (rawTarget !== 'all') {
      const store = await StoreRepo.getStore(rawTarget);
      if (!store) {
        return res.status(404).json({ error: 'Target store not found.' });
      }
      targetStoreName = store.name;
    }

    const notice = await NoticesRepo.create({
      targetStoreId: rawTarget,
      targetStoreIds,
      targetSegment,
      targetStoreName,
      title: rawTitle.slice(0, 140),
      message: rawMessage.slice(0, 1000),
      priority,
      senderId: req.user?._id || 'admin_console',
      senderName: req.user?.name || 'Platform Admin',
    });

    await AuditRepo.log({
      storeId: rawTarget === 'all' || targetSegment ? 'platform' : rawTarget,
      adminId: req.user?._id || 'admin_console',
      userId: req.user?._id || 'admin_console',
      userName: req.user?.name || 'Super Admin',
      action: 'ADMIN_NOTICE_SENT',
      targetStoreId: rawTarget,
      details: `Sent ${priority} notice "${notice.title}" to ${targetStoreName}`,
    });

    emitAdminNotice(rawTarget, notice, targetStoreIds);

    return res.status(201).json({
      success: true,
      message:
        rawTarget === 'all'
          ? 'Broadcast notice sent to all shops.'
          : targetSegment
            ? `Notice delivered to ${targetStoreName}.`
            : `Notice sent to "${targetStoreName}".`,
      notice,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to send admin notice.' });
  }
});

// POST /api/admin/stores/:storeId/reset-credentials - Reset owner or staff password / PIN
adminRouter.post('/stores/:storeId/reset-credentials', async (req: AuthRequest, res: Response) => {
  try {
    const { storeId } = req.params;
    const rawUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';
    const newPin = typeof req.body?.newPin === 'string' ? req.body.newPin.trim() : '';

    if (!newPassword && !newPin) {
      return res.status(400).json({ error: 'Provide a new password or PIN to reset.' });
    }
    if (newPassword && newPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }
    if (newPin && !/^\d{4,6}$/.test(newPin)) {
      return res.status(400).json({ error: 'PIN must be 4 to 6 numeric digits.' });
    }

    const store = await StoreRepo.getStore(storeId);
    if (!store) {
      return res.status(404).json({ error: 'Store not found.' });
    }

    const targetUserId = rawUserId || store.ownerId;
    const targetUser = await UsersRepo.findById(targetUserId);
    if (!targetUser || (targetUser.storeId && targetUser.storeId !== storeId)) {
      return res.status(404).json({ error: 'Target user not found in this store.' });
    }

    const salt = await bcrypt.genSalt(10);
    const updates: Record<string, any> = {};
    const changedFields: string[] = [];

    if (newPassword) {
      updates.passwordHash = await bcrypt.hash(newPassword, salt);
      updates.password = '';
      changedFields.push('password');
    }
    if (newPin) {
      updates.pinHash = await bcrypt.hash(newPin, salt);
      updates.pin = '';
      changedFields.push('PIN');
    }

    const updatedUser = await UsersRepo.update(storeId, targetUser._id, updates);
    if (!updatedUser) {
      return res.status(500).json({ error: 'Failed to update credentials.' });
    }

    await AuditRepo.log({
      storeId,
      adminId: req.user?._id || 'admin_console',
      userId: req.user?._id || 'admin_console',
      userName: req.user?.name || 'Super Admin',
      action: 'ADMIN_RESET_CREDENTIALS',
      targetStoreId: storeId,
      targetUserId: targetUser._id,
      details: `Admin reset ${changedFields.join(' & ')} for ${targetUser.name} (${targetUser.role}) in "${store.name}"`,
    });

    emitUserUpdated(targetUser._id, storeId, {
      _id: targetUser._id,
      name: updatedUser.name,
      role: updatedUser.role,
    });

    const targetPhone = updatedUser.phone || store.phone || '';
    const waDigits = toWhatsappDigits(targetPhone);
    const credentialLines = [
      `আসসালামু আলাইকুম ${updatedUser.name},`,
      `"${store.name}" এর ShopPOS লগইন তথ্য আপডেট করা হয়েছে:`,
      `লগইন মোবাইল/ইমেইল: ${updatedUser.phone || updatedUser.email}`,
      ...(newPassword ? [`নতুন পাসওয়ার্ড: ${newPassword}`] : []),
      ...(newPin ? [`নতুন স্টাফ PIN: ${newPin}`] : []),
    ];
    const whatsappShareUrl = waDigits ? `https://wa.me/${waDigits}?text=${encodeURIComponent(credentialLines.join('\n'))}` : '';

    const { passwordHash: _, pinHash: __, password: ___, pin: ____, ...safeUser } = updatedUser as any;
    return res.json({
      success: true,
      message: `Reset ${changedFields.join(' & ')} for ${updatedUser.name}.`,
      user: safeUser,
      whatsappShareUrl,
      resetSummary: {
        userName: updatedUser.name,
        userRole: updatedUser.role,
        loginIdentifier: updatedUser.phone || updatedUser.email,
        newPassword: newPassword || undefined,
        newPin: newPin || undefined,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to reset credentials.' });
  }
});

adminRouter.post('/retention/run', async (req: AuthRequest, res: Response) => {
  try {
    const { runRetentionSweep, runRetentionForStore } = await import('../services/retentionService.ts');
    const storeId = typeof req.body?.storeId === 'string' ? req.body.storeId.trim() : '';
    if (storeId) {
      const result = await runRetentionForStore(storeId);
      return res.json({ success: true, result });
    }
    const sweep = await runRetentionSweep();
    return res.json({ success: true, ...sweep });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to run retention sweep.' });
  }
});

adminRouter.get('/retention/logs', async (req: AuthRequest, res: Response) => {
  try {
    const { getRetentionLogs } = await import('../services/retentionService.ts');
    const storeId = typeof req.query.storeId === 'string' ? req.query.storeId.trim() : undefined;
    const logs = await getRetentionLogs(storeId, 100);
    return res.json({ success: true, logs });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load retention logs.' });
  }
});

// ================= ACCOUNT REQUEST MANAGEMENT ROUTES =================

const BANGLA_DIGITS_ADMIN_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

function normalizeRequestPhone(raw: string): string {
  const ascii = (raw || '').replace(/[০-৯]/g, (ch) => BANGLA_DIGITS_ADMIN_MAP[ch] ?? ch);
  const cleaned = ascii.replace(/[\s\-()]/g, '').replace(/^\+?88/, '');
  if (/^1[3-9]\d{8}$/.test(cleaned)) return `0${cleaned}`;
  return cleaned;
}

const VALID_STORE_TYPES = new Set(['grocery', 'fashion', 'electronics', 'pharmacy', 'restaurant', 'general']);

function mapLandingStoreType(rawType: string): 'grocery' | 'fashion' | 'electronics' | 'pharmacy' | 'restaurant' | 'general' {
  const trimmed = (rawType || '').trim();
  const lower = trimmed.toLowerCase();
  if (VALID_STORE_TYPES.has(lower)) {
    return lower as any;
  }
  if (lower.includes('ফার্মেসি') || lower.includes('মেডিকেল') || lower.includes('pharmacy') || lower.includes('medical')) return 'pharmacy';
  if (lower.includes('ফ্যাশন') || lower.includes('গার্মেন্টস') || lower.includes('fashion')) return 'fashion';
  if (lower.includes('ইলেকট্রনিক্স') || lower.includes('মোবাইল') || lower.includes('electronics')) return 'electronics';
  if (lower.includes('রেস্টুরেন্ট') || lower.includes('ক্যাফে') || lower.includes('restaurant') || lower.includes('cafe')) return 'restaurant';
  if (lower.includes('মুদি') || lower.includes('grocery')) return 'grocery';
  return 'general';
}

const inFlightRequestApprovals = new Set<string>();

adminRouter.get('/account-requests', async (req: AuthRequest, res: Response) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
    const plan = typeof req.query.plan === 'string' ? req.query.plan.trim() : 'all';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const [all, allStores] = await Promise.all([
      AccountRequestsRepo.getAll(),
      StoreRepo.getAllStores(),
    ]);
    const existingStoreIds = new Set(allStores.map((s) => s._id));

    const counts = {
      total: all.length,
      pending: all.filter((r) => r.status === 'pending').length,
      contacted: all.filter((r) => r.status === 'contacted').length,
      approved: all.filter((r) => r.status === 'approved').length,
      rejected: all.filter((r) => r.status === 'rejected').length,
    };

    let filtered = all;
    if (status && status !== 'all') {
      filtered = filtered.filter((r) => r.status === status);
    }
    if (plan && plan !== 'all') {
      filtered = filtered.filter((r) => r.preferredPlan === plan);
    }
    if (search) {
      const refSearch = search.startsWith('#') ? search.slice(1) : search;
      const phoneSearch = normalizeRequestPhone(search);
      filtered = filtered.filter(
        (r) =>
          (r.shopName || '').toLowerCase().includes(search) ||
          (r.ownerName || '').toLowerCase().includes(search) ||
          (r.ownerPhone || '').includes(search) ||
          (phoneSearch && (r.ownerPhone || '').includes(phoneSearch)) ||
          (r.storeType || '').toLowerCase().includes(search) ||
          (r.adminNote || '').toLowerCase().includes(search) ||
          (r.note || '').toLowerCase().includes(search) ||
          (r._id || '').toLowerCase().includes(refSearch)
      );
    }

    const enriched = filtered.map((r) => ({
      ...r,
      createdStoreExists: r.createdStoreId ? existingStoreIds.has(r.createdStoreId) : false,
    }));

    return res.json({
      success: true,
      counts,
      requests: enriched,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load account requests.' });
  }
});

adminRouter.patch('/account-requests/:requestId', async (req: AuthRequest, res: Response) => {
  try {
    const { requestId } = req.params;
    const existing = await AccountRequestsRepo.getById(requestId);
    if (!existing) {
      return res.status(404).json({ error: 'Account request not found.' });
    }

    const updates: Record<string, any> = {};
    if (req.body?.status !== undefined) {
      const nextStatus = String(req.body.status);
      if (!['pending', 'contacted', 'rejected'].includes(nextStatus)) {
        return res.status(400).json({ error: 'Invalid status. Use pending, contacted, or rejected.' });
      }
      if (existing.status === 'approved') {
        return res.status(400).json({ error: 'Approved requests cannot be reverted.' });
      }
      updates.status = nextStatus;
      updates.reviewedBy = req.user?.name || 'Admin Manager';
      updates.reviewedAt = new Date().toISOString();
    }

    if (typeof req.body?.adminNote === 'string') {
      updates.adminNote = req.body.adminNote.trim().slice(0, 500);
    }

    const updated = await AccountRequestsRepo.update(requestId, updates);
    if (!updated) {
      return res.status(404).json({ error: 'Account request not found.' });
    }

    await AuditRepo.log({
      storeId: existing.createdStoreId || 'platform',
      adminId: req.user?._id || 'admin_console',
      userId: req.user?._id || 'admin_console',
      userName: req.user?.name || 'Admin Manager',
      action: 'UPDATE_ACCOUNT_REQUEST',
      details: `Updated account request for "${existing.shopName}" (${existing.ownerPhone}) status -> ${updated.status}`,
    });

    emitToAdmin('ACCOUNT_REQUEST_UPDATED', { requestId: updated._id, request: updated });
    return res.json({ success: true, request: updated });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to update account request.' });
  }
});

adminRouter.post('/account-requests/:requestId/approve', async (req: AuthRequest, res: Response) => {
  const { requestId } = req.params;
  if (inFlightRequestApprovals.has(requestId)) {
    return res.status(409).json({ error: 'This request is already being processed. Please wait.' });
  }

  inFlightRequestApprovals.add(requestId);
  try {
    const existing = await AccountRequestsRepo.getById(requestId);
    if (!existing) {
      return res.status(404).json({ error: 'Account request not found.' });
    }
    if (existing.status === 'approved') {
      return res.status(400).json({ error: 'This request has already been approved and provisioned.' });
    }

    const shopName = typeof req.body?.shopName === 'string' && req.body.shopName.trim()
      ? req.body.shopName.trim().slice(0, 100)
      : existing.shopName;
    if (!shopName || shopName.length < 2) {
      return res.status(400).json({ error: 'Valid shop name is required.' });
    }

    const branch = typeof req.body?.branch === 'string' && req.body.branch.trim()
      ? req.body.branch.trim().slice(0, 80)
      : 'Main Branch';
    const ownerName = typeof req.body?.ownerName === 'string' && req.body.ownerName.trim()
      ? req.body.ownerName.trim().slice(0, 80)
      : (existing.ownerName || shopName);
    const rawPhone = typeof req.body?.ownerPhone === 'string' && req.body.ownerPhone.trim()
      ? req.body.ownerPhone.trim()
      : existing.ownerPhone;
    const cleanPhone = normalizeRequestPhone(rawPhone);

    if (!/^01[3-9]\d{8}$/.test(cleanPhone)) {
      return res.status(400).json({ error: 'Valid 11-digit mobile number (01XXXXXXXXX) is required.' });
    }

    const existingUser = await UsersRepo.findByIdentifier(cleanPhone);
    if (existingUser) {
      return res.status(400).json({
        error: `A user account with mobile number "${cleanPhone}" already exists.`,
      });
    }

    const ownerEmail = typeof req.body?.ownerEmail === 'string' && req.body.ownerEmail.trim()
      ? req.body.ownerEmail.trim().toLowerCase()
      : undefined;
    if (ownerEmail) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) {
        return res.status(400).json({ error: 'Invalid owner email format.' });
      }
      const existingByEmail = await UsersRepo.findByEmail(ownerEmail);
      if (existingByEmail) {
        return res.status(400).json({ error: `A user with email "${ownerEmail}" already exists.` });
      }
    }

    let ownerPassword = '123456';
    if (req.body?.ownerPassword !== undefined && String(req.body.ownerPassword).trim() !== '') {
      const candidatePass = String(req.body.ownerPassword).trim();
      if (candidatePass.length < 4) {
        return res.status(400).json({ error: 'Initial password must be at least 4 characters.' });
      }
      ownerPassword = candidatePass;
    }

    let pin = '1234';
    if (req.body?.pin !== undefined && String(req.body.pin).trim() !== '') {
      const candidatePin = String(req.body.pin).trim();
      if (candidatePin.length < 4) {
        return res.status(400).json({ error: 'Staff PIN must be at least 4 characters.' });
      }
      pin = candidatePin.slice(0, 12);
    }

    const storeType = typeof req.body?.storeType === 'string' && req.body.storeType.trim()
      ? mapLandingStoreType(req.body.storeType.trim())
      : mapLandingStoreType(existing.storeType);
    const plan = req.body?.plan === 'Standard' || req.body?.plan === 'standard'
      ? 'Standard'
      : 'Free';
    const seedProducts = req.body?.seedProducts !== false;
    const adminNote = typeof req.body?.adminNote === 'string' ? req.body.adminNote.trim().slice(0, 500) : existing.adminNote;
    const defaultTaxRate = storeType === 'fashion' || storeType === 'electronics' || storeType === 'general' ? 5 : 0;

    const result = await StoreRepo.createStoreWithAdmin({
      name: shopName,
      branch,
      storeType,
      phone: cleanPhone,
      address: typeof req.body?.address === 'string' && req.body.address.trim() ? req.body.address.trim() : 'Dhaka, Bangladesh',
      tagline: 'Retail POS Store',
      currency: '৳',
      taxRate: defaultTaxRate,
      printerSize: '80mm',
      ownerName,
      ownerEmail,
      ownerPhone: cleanPhone,
      ownerPassword,
      pin,
      plan,
      billingCycle: 'monthly',
      seedProducts,
    });

    const updatedRequest = await AccountRequestsRepo.update(requestId, {
      status: 'approved',
      createdStoreId: result.store._id,
      createdOwnerId: result.owner._id,
      reviewedBy: req.user?.name || 'Admin Manager',
      reviewedAt: new Date().toISOString(),
      ...(adminNote !== undefined ? { adminNote } : {}),
    });

    await AuditRepo.log({
      storeId: result.store._id,
      adminId: req.user?._id || 'admin_console',
      userId: req.user?._id || 'admin_console',
      userName: req.user?.name || 'Admin Manager',
      action: 'APPROVE_ACCOUNT_REQUEST',
      targetStoreId: result.store._id,
      targetUserId: result.owner._id,
      details: `Approved account request #${requestId.slice(-6).toUpperCase()} and provisioned ${plan} store "${result.store.name}" (${cleanPhone})`,
    });

    cache.invalidateStores(result.store._id);
    cache.invalidateUsers(result.store._id);
    cache.invalidateAccountRequests();
    emitToAdmin('ACCOUNT_REQUEST_UPDATED', { requestId, request: updatedRequest });
    emitToAdmin('STORE_STATUS_CHANGED', { storeId: result.store._id, status: 'active' });

    const waDigits = cleanPhone.startsWith('88') ? cleanPhone : `88${cleanPhone}`;
    const waMessage = encodeURIComponent(
      `আসসালামু আলাইকুম ${ownerName},\nআপনার "${result.store.name}" দোকানের ShopPOS (${result.store.subscription?.plan || plan} প্ল্যান) অ্যাকাউন্টটি চালু করা হয়েছে!\n\nলগইন মোবাইল: ${cleanPhone}\nপাসওয়ার্ড: ${ownerPassword}\nস্টাফ PIN: ${pin}\n\nপ্রথমবার লগইন করে পাসওয়ার্ড পরিবর্তন করে নিতে পারবেন।`
    );

    const { passwordHash: _ph, pinHash: _pih, password: _pw, pin: _pn, ...safeOwner } = result.owner as any;

    return res.json({
      success: true,
      message: `Account created for "${result.store.name}" (${plan} Plan).`,
      request: updatedRequest ? { ...updatedRequest, createdStoreExists: true } : updatedRequest,
      store: result.store,
      owner: safeOwner,
      credentials: {
        shopId: result.store._id,
        shopName: result.store.name,
        branch: result.store.branch,
        ownerName: result.owner.name,
        loginPhone: cleanPhone,
        loginPassword: ownerPassword,
        pin,
        plan: result.store.subscription?.plan || plan,
      },
      whatsappShareUrl: `https://wa.me/${waDigits}?text=${waMessage}`,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to approve account request.' });
  } finally {
    inFlightRequestApprovals.delete(requestId);
  }
});

adminRouter.delete('/account-requests/:requestId', async (req: AuthRequest, res: Response) => {
  try {
    const { requestId } = req.params;
    const existing = await AccountRequestsRepo.getById(requestId);
    if (!existing) {
      return res.status(404).json({ error: 'Account request not found.' });
    }

    const deleted = await AccountRequestsRepo.delete(requestId);
    if (!deleted) {
      return res.status(404).json({ error: 'Account request not found.' });
    }

    await AuditRepo.log({
      storeId: existing.createdStoreId || 'platform',
      adminId: req.user?._id || 'admin_console',
      userId: req.user?._id || 'admin_console',
      userName: req.user?.name || 'Admin Manager',
      action: 'DELETE_ACCOUNT_REQUEST',
      details: `Deleted account request for "${existing.shopName}" (${existing.ownerPhone})`,
    });

    emitToAdmin('ACCOUNT_REQUEST_UPDATED', { requestId, deleted: true });
    return res.json({ success: true, message: 'Account request deleted.' });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to delete account request.' });
  }
});

// ================= LANDING PAGE VISITOR ANALYTICS & LOGS =================

function getDhakaDayKey(dateInput?: string | Date): string {
  try {
    const dt = dateInput ? new Date(dateInput) : new Date();
    if (isNaN(dt.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dt);
  } catch {
    return '';
  }
}

adminRouter.get('/visitors', async (req: AuthRequest, res: Response) => {
  try {
    const rawRange = typeof req.query.range === 'string' ? req.query.range.trim() : '30d';
    const range = ['today', '7d', '30d', 'all'].includes(rawRange) ? rawRange : '30d';
    const rawDevice = typeof req.query.device === 'string' ? req.query.device.trim() : 'all';
    const device = ['all', 'mobile', 'tablet', 'desktop'].includes(rawDevice) ? rawDevice : 'all';
    const rawConversion = typeof req.query.conversion === 'string' ? req.query.conversion.trim() : 'all';
    const conversion = ['all', 'converted', 'whatsapp', 'engaged', 'bounced'].includes(rawConversion) ? rawConversion : 'all';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase().slice(0, 100) : '';
    const limit = Math.min(Math.max(Number(req.query.limit) || 500, 1), 2000);

    const all = await LandingVisitorsRepo.getAll(2000);
    const visitorSessionCounts = new Map<string, number>();
    all.forEach((v) => {
      const vid = v.visitorId || v.sessionId;
      visitorSessionCounts.set(vid, (visitorSessionCounts.get(vid) || 0) + 1);
    });

    const nowMs = Date.now();
    const todayKey = getDhakaDayKey(new Date(nowMs));

    const rangeFiltered = all.filter((v) => {
      const ts = v.lastActiveAt || v.firstSeenAt;
      const ms = new Date(ts).getTime();
      if (isNaN(ms)) return false;
      if (range === 'today') return getDhakaDayKey(ts) === todayKey;
      if (range === '7d') return ms >= nowMs - 7 * 86400000;
      if (range === '30d') return ms >= nowMs - 30 * 86400000;
      return true;
    });

    const uniqueVisitors = new Set(rangeFiltered.map((v) => v.visitorId || v.sessionId)).size;
    const todaySessions = all.filter((v) => getDhakaDayKey(v.lastActiveAt || v.firstSeenAt) === todayKey).length;
    const convertedCount = rangeFiltered.filter((v) => Boolean(v.convertedRequestId)).length;
    const whatsappClicksCount = rangeFiltered.filter((v) => v.clickedWhatsapp).length;
    const mobileCount = rangeFiltered.filter((v) => v.deviceType === 'mobile').length;
    const totalDuration = rangeFiltered.reduce((sum, v) => sum + (Number(v.durationSeconds) || 0), 0);
    const totalScroll = rangeFiltered.reduce((sum, v) => sum + (Number(v.maxScrollPercent) || 0), 0);

    const sourceMap = new Map<string, number>();
    let freeInterest = 0;
    let standardInterest = 0;
    rangeFiltered.forEach((v) => {
      const sourceLabel = v.utmSource ? `${v.utmSource} (${v.referrerHost || 'UTM'})` : v.referrerHost || 'Direct';
      sourceMap.set(sourceLabel, (sourceMap.get(sourceLabel) || 0) + 1);
      if (v.selectedPlanInterest === 'free') freeInterest += 1;
      if (v.selectedPlanInterest === 'standard') standardInterest += 1;
    });

    const topSources = Array.from(sourceMap.entries())
      .map(([source, count]) => ({ source, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    let filtered = rangeFiltered;
    if (device !== 'all') {
      filtered = filtered.filter((v) => v.deviceType === device);
    }
    if (conversion === 'converted') {
      filtered = filtered.filter((v) => Boolean(v.convertedRequestId));
    } else if (conversion === 'whatsapp') {
      filtered = filtered.filter((v) => v.clickedWhatsapp || v.clickedCall);
    } else if (conversion === 'engaged') {
      filtered = filtered.filter(
        (v) => v.maxScrollPercent >= 50 || v.durationSeconds >= 20 || Boolean(v.selectedPlanInterest)
      );
    } else if (conversion === 'bounced') {
      filtered = filtered.filter(
        (v) => !v.convertedRequestId && !v.clickedWhatsapp && v.maxScrollPercent < 25 && v.durationSeconds < 10
      );
    }

    if (search) {
      filtered = filtered.filter(
        (v) =>
          (v.visitorId || '').toLowerCase().includes(search) ||
          (v.sessionId || '').toLowerCase().includes(search) ||
          (v.referrerHost || '').toLowerCase().includes(search) ||
          (v.utmSource || '').toLowerCase().includes(search) ||
          (v.utmCampaign || '').toLowerCase().includes(search) ||
          (v.browser || '').toLowerCase().includes(search) ||
          (v.os || '').toLowerCase().includes(search) ||
          (v.ipAddress || '').toLowerCase().includes(search) ||
          (v.country || '').toLowerCase().includes(search) ||
          (v.city || '').toLowerCase().includes(search) ||
          (v.convertedShopName || '').toLowerCase().includes(search) ||
          (v.convertedPhone || '').includes(search)
      );
    }

    const normalizedVisitors = filtered.slice(0, limit).map((v) => {
      const totalForVisitor = visitorSessionCounts.get(v.visitorId || v.sessionId) || 1;
      return {
        ...v,
        visitCount: Number(v.visitCount) > 0 ? Number(v.visitCount) : totalForVisitor,
        actions: Array.isArray(v.actions)
          ? v.actions.map((a: any) => ({
              type: a?.type || 'engagement',
              ...(a?.label ? { label: a.label } : {}),
              timestamp: a?.timestamp || a?.at || v.lastActiveAt || v.firstSeenAt,
              at: a?.at || a?.timestamp || v.lastActiveAt || v.firstSeenAt,
            }))
          : [],
      };
    });

    const totalSessions = rangeFiltered.length;
    const conversionRate = totalSessions > 0 ? Number(((convertedCount / totalSessions) * 100).toFixed(1)) : 0;
    const mobileSharePercent = totalSessions > 0 ? Math.round((mobileCount / totalSessions) * 100) : 0;
    const avgDurationSeconds = totalSessions > 0 ? Math.round(totalDuration / totalSessions) : 0;
    const avgScrollPercent = totalSessions > 0 ? Math.round(totalScroll / totalSessions) : 0;

    return res.json({
      success: true,
      summary: {
        totalAllTime: all.length,
        totalSessions,
        uniqueVisitors,
        todaySessions,
        convertedCount,
        whatsappClicksCount,
        conversionRate,
        mobileSharePercent,
        avgDurationSeconds,
        avgScrollPercent,
        topSources,
        planInterest: {
          free: freeInterest,
          standard: standardInterest,
        },
      },
      visitors: normalizedVisitors,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load landing visitors.' });
  }
});

adminRouter.delete('/visitors/:visitorId', async (req: AuthRequest, res: Response) => {
  try {
    const rawId = typeof req.params.visitorId === 'string' ? req.params.visitorId.trim() : '';
    if (!rawId || rawId.length > 128) {
      return res.status(400).json({ error: 'Valid visitor record ID is required.' });
    }
    const deleted = await LandingVisitorsRepo.delete(rawId);
    if (!deleted) {
      return res.status(404).json({ error: 'Visitor record not found.' });
    }
    return res.json({ success: true, message: 'Visitor record deleted.' });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to delete visitor record.' });
  }
});

adminRouter.delete('/visitors', async (req: AuthRequest, res: Response) => {
  try {
    let olderThanDays: number | undefined;
    if (req.query.olderThanDays !== undefined && String(req.query.olderThanDays).trim() !== '') {
      const parsed = Number(req.query.olderThanDays);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 3650) {
        return res.status(400).json({ error: 'olderThanDays must be an integer between 1 and 3650.' });
      }
      olderThanDays = parsed;
    }
    const deletedCount = await LandingVisitorsRepo.purge(olderThanDays);
    return res.json({
      success: true,
      deletedCount,
      message: olderThanDays
        ? `Cleared ${deletedCount} visitor record(s) older than ${olderThanDays} days.`
        : `Cleared ${deletedCount} visitor record(s).`,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to clear visitor logs.' });
  }
});

function sanitizeBackupDownloadName(name: string): string {
  const cleaned = String(name || 'backup.json')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 80);
  return cleaned.endsWith('.json') ? cleaned : `${cleaned}.json`;
}

// GET /api/admin/backups - Overview of all shops' backup status, settings, failed alerts, and logs
adminRouter.get('/backups', async (req: AuthRequest, res: Response) => {
  try {
    const storeId = typeof req.query.storeId === 'string' ? req.query.storeId.trim() : undefined;
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
    const status = rawStatus === 'success' || rawStatus === 'failed' ? rawStatus : 'all';
    const rawTrigger = typeof req.query.trigger === 'string' ? req.query.trigger.trim() : 'all';
    const trigger = rawTrigger === 'manual' || rawTrigger === 'auto' ? rawTrigger : 'all';
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));

    const overview = await getAdminBackupsOverview({ storeId, status, trigger, limit });
    return res.json(overview);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load backup overview.' });
  }
});

// POST /api/admin/backups/run - Run backup for one shop or all shops
adminRouter.post('/backups/run', async (req: AuthRequest, res: Response) => {
  try {
    const runAll = Boolean(req.body?.all);
    const storeId = typeof req.body?.storeId === 'string' ? req.body.storeId.trim() : '';

    if (runAll) {
      const summary = await createBackupsForAllShops({
        trigger: 'manual',
        source: 'admin',
        createdById: req.user?._id || 'admin',
        createdByName: req.user?.name || 'Admin',
        respectAutoToggle: false,
      });
      return res.json({ success: true, mode: 'all', summary });
    }

    if (!storeId || storeId.includes('$')) {
      return res.status(400).json({ error: 'Valid storeId is required.' });
    }

    const result = await createShopBackup(storeId, {
      trigger: 'manual',
      source: 'admin',
      createdById: req.user?._id || 'admin',
      createdByName: req.user?.name || 'Admin',
    });

    if (!result.ok) {
      return res.status(500).json({ success: false, error: result.error || 'Backup failed.', backup: result.backup });
    }

    return res.status(201).json({ success: true, mode: 'single', backup: result.backup });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to run backup.' });
  }
});

// PUT /api/admin/backups/settings - Update global or per-shop auto backup settings
adminRouter.put('/backups/settings', async (req: AuthRequest, res: Response) => {
  try {
    const {
      globalAutoBackupEnabled,
      intervalHours,
      retentionDays,
      retentionCountPerShop,
      storeId,
      storeAutoBackupEnabled,
    } = req.body || {};

    const settings = await updateBackupSettings({
      globalAutoBackupEnabled:
        typeof globalAutoBackupEnabled === 'boolean' ? globalAutoBackupEnabled : undefined,
      intervalHours: intervalHours !== undefined ? Number(intervalHours) : undefined,
      retentionDays: retentionDays !== undefined ? Number(retentionDays) : undefined,
      retentionCountPerShop:
        retentionCountPerShop !== undefined ? Number(retentionCountPerShop) : undefined,
      storeId: typeof storeId === 'string' ? storeId : undefined,
      storeAutoBackupEnabled:
        typeof storeAutoBackupEnabled === 'boolean' ? storeAutoBackupEnabled : undefined,
    });

    return res.json({ success: true, settings });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to update backup settings.' });
  }
});

// GET /api/admin/backups/:backupId/download - Download any shop's backup JSON
adminRouter.get('/backups/:backupId/download', async (req: AuthRequest, res: Response) => {
  try {
    const backupId = typeof req.params.backupId === 'string' ? req.params.backupId.trim() : '';
    if (!backupId || backupId.includes('$')) {
      return res.status(400).json({ error: 'Invalid backup ID.' });
    }
    const doc = await getBackupWithSnapshot(backupId);
    if (!doc || !doc.snapshot) {
      return res.status(404).json({ error: 'Backup not found.' });
    }
    const safeName = sanitizeBackupDownloadName(doc.fileName);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    return res.send(JSON.stringify(doc.snapshot, null, 2));
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to download backup.' });
  }
});

// POST /api/admin/backups/:backupId/restore - Restore any shop from a saved snapshot
adminRouter.post('/backups/:backupId/restore', async (req: AuthRequest, res: Response) => {
  try {
    const backupId = typeof req.params.backupId === 'string' ? req.params.backupId.trim() : '';
    if (!backupId || backupId.includes('$')) {
      return res.status(400).json({ error: 'Invalid backup ID.' });
    }
    const doc = await getBackupWithSnapshot(backupId);
    if (!doc || !doc.snapshot) {
      return res.status(404).json({ error: 'Backup not found.' });
    }
    const result = await restoreShopFromSnapshot(doc.storeId, doc.snapshot, {
      userId: req.user?._id || 'admin',
      userName: req.user?.name || 'Admin',
      role: req.user?.role || 'Admin',
    });
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to restore backup.' });
  }
});

// DELETE /api/admin/backups/:backupId - Delete a backup record
adminRouter.delete('/backups/:backupId', async (req: AuthRequest, res: Response) => {
  try {
    const backupId = typeof req.params.backupId === 'string' ? req.params.backupId.trim() : '';
    if (!backupId || backupId.includes('$')) {
      return res.status(400).json({ error: 'Invalid backup ID.' });
    }
    const deleted = await deleteBackup(backupId);
    if (!deleted) {
      return res.status(404).json({ error: 'Backup not found.' });
    }
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to delete backup.' });
  }
});

// GET /api/admin/backups/folders - List last 7 days folders and shop files
adminRouter.get('/backups/folders', async (_req: AuthRequest, res: Response) => {
  try {
    const [folders, settings] = await Promise.all([listBackupFolders(), getBackupSettings()]);
    return res.json({ success: true, settings, folders });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to list backup folders.' });
  }
});

// GET /api/admin/backups/folders/:dateKey/download - Download full system bundle for a date folder
adminRouter.get('/backups/folders/:dateKey/download', async (req: AuthRequest, res: Response) => {
  try {
    const dateKey = String(req.params.dateKey || '').trim();
    if (!isValidDateKey(dateKey)) {
      return res.status(400).json({ error: 'Invalid date folder format.' });
    }
    const data = await buildFolderDownloadBundle(dateKey);
    if (!data) {
      return res.status(404).json({ error: 'No backups found in this folder.' });
    }
    const safeName = sanitizeBackupDownloadName(data.fileName);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    return res.send(JSON.stringify(data.bundle, null, 2));
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to download folder backup.' });
  }
});

// POST /api/admin/backups/folders/:dateKey/restore-all - Restore entire system from a date folder
adminRouter.post('/backups/folders/:dateKey/restore-all', async (req: AuthRequest, res: Response) => {
  try {
    const dateKey = String(req.params.dateKey || '').trim();
    if (!isValidDateKey(dateKey)) {
      return res.status(400).json({ error: 'Invalid date folder format.' });
    }
    const result = await restoreFullSystemFromDateFolder(dateKey, {
      userId: req.user?._id || 'admin',
      userName: req.user?.name || 'Admin',
      role: req.user?.role || 'Admin',
    });
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to restore system backup.' });
  }
});

// POST /api/admin/backups/folders/:dateKey/shops/:storeId/restore - Restore one shop from a date folder
adminRouter.post('/backups/folders/:dateKey/shops/:storeId/restore', async (req: AuthRequest, res: Response) => {
  try {
    const dateKey = String(req.params.dateKey || '').trim();
    const storeId = String(req.params.storeId || '').trim();
    if (!isValidDateKey(dateKey) || !storeId || storeId.includes('$')) {
      return res.status(400).json({ error: 'Invalid date folder or store ID.' });
    }
    const doc = await getFolderShopSnapshot(dateKey, storeId);
    if (!doc || !doc.snapshot) {
      return res.status(404).json({ error: 'Shop backup not found in this date folder.' });
    }
    const result = await restoreShopFromSnapshot(storeId, doc.snapshot, {
      userId: req.user?._id || 'admin',
      userName: req.user?.name || 'Admin',
      role: req.user?.role || 'Admin',
    });
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to restore shop backup.' });
  }
});

// DELETE /api/admin/backups/folders/:dateKey - Delete a date folder and its DB records
adminRouter.delete('/backups/folders/:dateKey', async (req: AuthRequest, res: Response) => {
  try {
    const dateKey = String(req.params.dateKey || '').trim();
    if (!isValidDateKey(dateKey)) {
      return res.status(400).json({ error: 'Invalid date folder format.' });
    }
    const result = await deleteBackupFolder(dateKey);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to delete date folder.' });
  }
});

// POST /api/admin/backups/restore-upload - Restore single shop or full system bundle from uploaded JSON
adminRouter.post('/backups/restore-upload', async (req: AuthRequest, res: Response) => {
  try {
    const payload = req.body?.payload ?? req.body?.snapshot ?? req.body;
    const targetStoreId = typeof req.body?.targetStoreId === 'string' ? req.body.targetStoreId.trim() : undefined;
    const result = await restoreFromUploadedPayload(payload, targetStoreId, {
      userId: req.user?._id || 'admin',
      userName: req.user?.name || 'Admin',
      role: req.user?.role || 'Admin',
    });
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to restore uploaded backup.' });
  }
});

