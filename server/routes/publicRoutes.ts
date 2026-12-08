import { Router, type Request, type Response } from 'express';
import { PlatformSettingsRepo, PlansRepo, AccountRequestsRepo } from '../db.ts';
import { PLAN_CATALOG } from '../services/subscriptionService.ts';
import { cache } from '../cache.ts';
import {
  emitToAdmin,
  emitScannerBarcodeToStore,
  emitScannerDeviceConnected,
  emitToStore,
} from '../socket.ts';
import {
  checkJoinIpRateLimit,
  checkScanRateLimit,
  joinPairingByCode,
  verifyScannerToken,
  recordAndMatchScan,
  markSessionWaiting,
} from '../services/scannerBridgeService.ts';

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

    const created = await AccountRequestsRepo.create({
      shopName,
      ownerName: displayOwner,
      ownerPhone: validPhone,
      storeType,
      preferredPlan,
      note: note || undefined,
    });

    emitToAdmin('ACCOUNT_REQUEST_CREATED', {
      requestId: created._id,
      request: created,
    });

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

// ==================== COMPANION MOBILE SCANNER ENDPOINTS ====================

publicRouter.post('/scanner/join', async (req: Request, res: Response) => {
  try {
    const clientIp = req.ip || req.socket.remoteAddress || '127.0.0.1';
    if (!checkJoinIpRateLimit(clientIp)) {
      return res.status(429).json({
        error: 'অনেকবার চেষ্টা করা হয়েছে। অনুগ্রহ করে কয়েক মিনিট পর আবার চেষ্টা করুন।',
      });
    }

    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const deviceLabel = typeof req.body?.deviceLabel === 'string' ? req.body.deviceLabel.trim() : undefined;

    if (!code) {
      return res.status(400).json({ error: '৬ অক্ষরের পেয়ারিং কোড দিন।' });
    }

    const joined = joinPairingByCode(code, deviceLabel);
    if (!joined) {
      return res.status(404).json({
        error: 'পেয়ারিং কোডটি সঠিক নয় অথবা মেয়াদ শেষ হয়ে গেছে। পিসি থেকে নতুন QR/কোড নিন।',
      });
    }

    const { session, scannerToken } = joined;
    emitScannerDeviceConnected(session.storeId, {
      pairId: session.pairId,
      deviceLabel: session.deviceLabel,
      connectedAt: new Date().toISOString(),
    });

    return res.json({
      success: true,
      scannerToken,
      pairId: session.pairId,
      pairCode: session.pairCode,
      storeId: session.storeId,
      storeName: session.storeName,
      deviceLabel: session.deviceLabel,
      expiresAt: session.expiresAt,
    });
  } catch {
    return res.status(500).json({ error: 'পিসির সাথে সংযোগ করতে সমস্যা হয়েছে।' });
  }
});

publicRouter.post('/scanner/scan', async (req: Request, res: Response) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
    if (!token) {
      return res.status(401).json({ error: 'Scanner token missing.' });
    }

    const verified = verifyScannerToken(token);
    if (!verified) {
      return res.status(401).json({ error: 'পেয়ারিং সেশনের মেয়াদ শেষ হয়েছে। আবার QR স্ক্যান করুন।' });
    }

    if (!checkScanRateLimit(verified.session.pairId)) {
      return res.status(429).json({ error: 'খুব দ্রুত অনেক স্ক্যান হয়েছে, একটু অপেক্ষা করুন।' });
    }

    const result = await recordAndMatchScan(verified.session, req.body?.barcode);
    if (!result) {
      return res.status(400).json({ error: 'সঠিক বারকোড পাঠান।' });
    }

    emitScannerBarcodeToStore(verified.session.storeId, {
      pairId: verified.session.pairId,
      barcode: result.barcode,
      source: 'mobile_bridge',
      deviceLabel: verified.session.deviceLabel,
      matchedProduct: result.matchedProduct,
      timestamp: result.timestamp,
    });

    return res.json({
      success: true,
      barcode: result.barcode,
      matchedProduct: result.matchedProduct,
      timestamp: result.timestamp,
    });
  } catch {
    return res.status(500).json({ error: 'বারকোড পাঠাতে সমস্যা হয়েছে।' });
  }
});

publicRouter.post('/scanner/disconnect', async (req: Request, res: Response) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
    if (!token) return res.json({ success: true });

    const verified = verifyScannerToken(token);
    if (!verified) return res.json({ success: true });

    markSessionWaiting(verified.session.pairId);
    emitToStore(verified.session.storeId, 'SCANNER_DEVICE_DISCONNECTED', {
      pairId: verified.session.pairId,
      deviceLabel: verified.session.deviceLabel,
      reason: 'mobile_left',
    });

    return res.json({ success: true });
  } catch {
    return res.json({ success: true });
  }
});

