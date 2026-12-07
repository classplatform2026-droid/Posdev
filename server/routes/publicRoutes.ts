import { Router, type Request, type Response } from 'express';
import { PlatformSettingsRepo, PlansRepo, SupportRepo } from '../db.ts';
import { PLAN_CATALOG } from '../services/subscriptionService.ts';
import { cache } from '../cache.ts';
import { emitToAdmin } from '../socket.ts';

export const publicRouter = Router();

const demoRequestsByIp: Map<string, { count: number; resetTime: number }> = new Map();

function checkDemoRateLimit(ip: string): boolean {
  const now = Date.now();
  const record = demoRequestsByIp.get(ip);
  if (!record || now > record.resetTime) {
    demoRequestsByIp.set(ip, { count: 1, resetTime: now + 15 * 60 * 1000 });
    return true;
  }
  if (record.count >= 12) {
    return false;
  }
  record.count += 1;
  return true;
}

function normalizeBangladeshPhone(raw: string): string | null {
  const cleaned = raw.replace(/[\s\-()]/g, '').replace(/^\+?88/, '');
  if (/^01[3-9]\d{8}$/.test(cleaned)) {
    return cleaned;
  }
  return null;
}

publicRouter.get('/landing-config', async (_req: Request, res: Response) => {
  try {
    const config = await cache.getOrSet(
      'public:landing-config',
      async () => {
        const [settings, dbPlans] = await Promise.all([
          PlatformSettingsRepo.getSettings().catch(() => null),
          PlansRepo.getAll().catch(() => []),
        ]);

        const activePlans = (dbPlans || []).filter((p) => p.status === 'active');
        const supportPhone = settings?.supportPhone || process.env.SUPPORT_PHONE || '01915647290';
        const supportEmail = settings?.supportEmail || 'zumooflex.official@gmail.com';

        return {
          supportPhone,
          supportEmail,
          plans: activePlans.length >= 2 ? activePlans : [PLAN_CATALOG.plan_free, PLAN_CATALOG.plan_standard],
        };
      },
      60000
    );

    return res.json({ success: true, ...config });
  } catch {
    return res.json({
      success: true,
      supportPhone: '01915647290',
      supportEmail: 'zumooflex.official@gmail.com',
      plans: [PLAN_CATALOG.plan_free, PLAN_CATALOG.plan_standard],
    });
  }
});

publicRouter.post('/demo-request', async (req: Request, res: Response) => {
  try {
    const clientIp = req.ip || req.socket.remoteAddress || '127.0.0.1';
    if (!checkDemoRateLimit(clientIp)) {
      return res.status(429).json({
        error: 'অনুগ্রহ করে কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করুন।',
      });
    }

    const shopName = typeof req.body?.shopName === 'string' ? req.body.shopName.trim().slice(0, 100) : '';
    const ownerName = typeof req.body?.ownerName === 'string' ? req.body.ownerName.trim().slice(0, 80) : '';
    const rawPhone = typeof req.body?.ownerPhone === 'string' ? req.body.ownerPhone.trim() : '';
    const storeType = typeof req.body?.storeType === 'string' ? req.body.storeType.trim().slice(0, 60) : 'মুদি ও সাধারণ দোকান';
    const preferredPlan = req.body?.preferredPlan === 'standard' ? 'standard' : 'free';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : '';

    if (shopName.length < 2) {
      return res.status(400).json({ error: 'আপনার দোকানের সঠিক নাম লিখুন।' });
    }

    const validPhone = normalizeBangladeshPhone(rawPhone);
    if (!validPhone) {
      return res.status(400).json({ error: '১১ সংখ্যার সঠিক মোবাইল নম্বর লিখুন (যেমন: 017XXXXXXXX)।' });
    }

    const planLabel = preferredPlan === 'standard' ? 'Standard (৳৩৯৯/মাস)' : 'Free (৳০/মাস)';
    const displayOwner = ownerName || shopName;
    const messageBody = [
      `নতুন ডেমো ও অ্যাকাউন্ট রিকোয়েস্ট:`,
      `দোকানের নাম: ${shopName}`,
      `দোকানের ধরন: ${storeType}`,
      `মোবাইল: ${validPhone}`,
      `পছন্দের প্ল্যান: ${planLabel}`,
      note ? `নোট: ${note}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    const created = await SupportRepo.create(
      {
        storeId: 'lead_public',
        storeName: shopName,
        ownerName: displayOwner,
        ownerEmail: `${validPhone}@demo.shoppos`,
        subject: `[DEMO REQUEST] ${shopName} — ${planLabel}`,
        priority: preferredPlan === 'standard' ? 'high' : 'medium',
        status: 'open',
      },
      messageBody
    );

    cache.invalidateSupport();
    emitToAdmin('TICKET_UPDATED', { ticketId: created._id, ticket: created, action: 'demo_request' });
    emitToAdmin('ticket:created', created);

    const settings = await PlatformSettingsRepo.getSettings().catch(() => null);
    const supportPhone = (settings?.supportPhone || process.env.SUPPORT_PHONE || '01915647290').replace(/[^\d]/g, '');
    const waNumber = supportPhone.startsWith('88') ? supportPhone : `88${supportPhone}`;
    const waText = encodeURIComponent(
      `আসসালামু আলাইকুম, আমি "${shopName}" (${storeType}) এর জন্য ShopPOS ডেমো ও নতুন অ্যাকাউন্ট নিতে চাই। আমার মোবাইল: ${validPhone}, পছন্দের প্যাকেজ: ${planLabel}।`
    );

    return res.status(201).json({
      success: true,
      referenceId: created._id.slice(-6).toUpperCase(),
      whatsappUrl: `https://wa.me/${waNumber}?text=${waText}`,
      message: 'আপনার ডেমো রিকোয়েস্ট সফলভাবে জমা হয়েছে।',
    });
  } catch (err) {
    console.error('Demo request error:', err);
    return res.status(500).json({ error: 'অনুরোধ জমা দিতে সমস্যা হয়েছে। অনুগ্রহ করে WhatsApp-এ মেসেজ দিন।' });
  }
});
