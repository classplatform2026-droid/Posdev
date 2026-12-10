import { Router, type Request, type Response } from 'express';
import { PlatformSettingsRepo, PlansRepo, AccountRequestsRepo, LandingVisitorsRepo } from '../db.ts';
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
const visitorTrackByIp: Map<string, { count: number; resetTime: number }> = new Map();

const ALLOWED_VISITOR_ACTIONS = new Set([
  'page_view',
  'engagement',
  'clicked_demo_cta',
  'clicked_login',
  'selected_plan_free',
  'selected_plan_standard',
  'clicked_whatsapp',
  'clicked_call',
  'clicked_email',
  'opened_refund_modal',
  'submitted_demo_request',
  'page_exit',
]);

function checkVisitorRateLimit(ip: string): boolean {
  const now = Date.now();
  if (visitorTrackByIp.size > 5000) {
    for (const [k, v] of visitorTrackByIp.entries()) {
      if (now > v.resetTime) visitorTrackByIp.delete(k);
    }
  }
  const record = visitorTrackByIp.get(ip);
  if (!record || now > record.resetTime) {
    visitorTrackByIp.set(ip, { count: 1, resetTime: now + 5 * 60 * 1000 });
    return true;
  }
  if (record.count >= 90) {
    return false;
  }
  record.count += 1;
  return true;
}

function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  let candidate = '';
  if (typeof forwarded === 'string' && forwarded.trim()) {
    candidate = forwarded.split(',')[0].trim();
  } else if (Array.isArray(forwarded) && forwarded.length > 0) {
    candidate = String(forwarded[0]).split(',')[0].trim();
  } else {
    candidate = req.ip || req.socket.remoteAddress || 'unknown';
  }
  return (
    candidate
      .replace(/^::ffff:/, '')
      .replace(/[^a-zA-Z0-9.:_-]/g, '')
      .slice(0, 64) || 'unknown'
  );
}

function extractGeoFromHeaders(req: Request): { country?: string; city?: string } {
  const pick = (headerName: string) => {
    const val = req.headers[headerName];
    return typeof val === 'string' ? val.trim().slice(0, 60) : '';
  };
  const country = pick('cf-ipcountry') || pick('x-vercel-ip-country') || pick('x-appengine-country');
  const city = pick('cf-ipcity') || pick('x-vercel-ip-city') || pick('x-appengine-city');
  return {
    ...(country && country !== 'XX' && country !== 'ZZ' ? { country } : {}),
    ...(city ? { city: decodeURIComponent(city).slice(0, 60) } : {}),
  };
}

function parseUserAgentSummary(rawUa: string): {
  deviceType: 'mobile' | 'tablet' | 'desktop';
  os: string;
  browser: string;
} {
  const ua = (rawUa || '').toLowerCase();
  const isTablet = /ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(rawUa);
  const isMobile = !isTablet && /mobi|iphone|ipod|android.*mobile|opera mini|iemobile|blackberry/i.test(rawUa);
  const deviceType: 'mobile' | 'tablet' | 'desktop' = isTablet ? 'tablet' : isMobile ? 'mobile' : 'desktop';

  let os = 'Other';
  if (ua.includes('android')) os = 'Android';
  else if (ua.includes('iphone') || ua.includes('ipad') || ua.includes('ipod')) os = 'iOS';
  else if (ua.includes('windows')) os = 'Windows';
  else if (ua.includes('mac os x') || ua.includes('macintosh')) os = 'macOS';
  else if (ua.includes('linux')) os = 'Linux';

  let browser = 'Other';
  if (ua.includes('fban') || ua.includes('fbav')) browser = 'Facebook App';
  else if (ua.includes('instagram')) browser = 'Instagram App';
  else if (ua.includes('edg/') || ua.includes('edga/') || ua.includes('edgios/')) browser = 'Edge';
  else if (ua.includes('opr/') || ua.includes('opera')) browser = 'Opera';
  else if (ua.includes('samsungbrowser')) browser = 'Samsung Internet';
  else if (ua.includes('chrome') || ua.includes('crios')) browser = 'Chrome';
  else if (ua.includes('firefox') || ua.includes('fxios')) browser = 'Firefox';
  else if (ua.includes('safari')) browser = 'Safari';

  return { deviceType, os, browser };
}

function parseReferrerSummary(rawReferrer: string, currentHost?: string): { referrer: string; referrerHost: string } {
  const clean = (rawReferrer || '').replace(/[\r\n\t\0]/g, '').trim().slice(0, 500);
  if (!clean) {
    return { referrer: 'Direct', referrerHost: 'Direct' };
  }
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { referrer: 'Direct', referrerHost: 'Direct' };
    }
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase().slice(0, 120);
    if (!host || (currentHost && host === currentHost.split(':')[0].replace(/^www\./i, '').toLowerCase())) {
      return { referrer: 'Direct', referrerHost: 'Direct' };
    }
    return { referrer: clean, referrerHost: host };
  } catch {
    return { referrer: 'Direct', referrerHost: 'Direct' };
  }
}

function sanitizeTrackingToken(raw: unknown, maxLen = 64): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, maxLen);
}

function sanitizePlainText(raw: unknown, maxLen = 100): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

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

const BANGLA_DIGITS_MAP: Record<string, string> = {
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

function toAsciiDigits(raw: string): string {
  return raw.replace(/[০-৯]/g, (ch) => BANGLA_DIGITS_MAP[ch] ?? ch);
}

function normalizeBangladeshPhone(raw: string): string | null {
  const ascii = toAsciiDigits(raw || '');
  const cleaned = ascii.replace(/[\s\-()]/g, '').replace(/^\+?88/, '');
  if (/^01[3-9]\d{8}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^1[3-9]\d{8}$/.test(cleaned)) {
    return `0${cleaned}`;
  }
  return null;
}

function formatBangladeshWhatsappNumber(rawPhone: string): string {
  const normalized = normalizeBangladeshPhone(rawPhone);
  if (normalized) return `88${normalized}`;
  const digits = toAsciiDigits(rawPhone || '').replace(/[^\d]/g, '');
  if (digits.startsWith('880')) return digits;
  if (digits.startsWith('0')) return `88${digits}`;
  return `880${digits}`;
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
    const clientIp = extractClientIp(req);
    if (!checkDemoRateLimit(clientIp)) {
      return res.status(429).json({
        error: 'অনুগ্রহ করে কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করুন।',
      });
    }

    const shopName = typeof req.body?.shopName === 'string' ? req.body.shopName.trim().slice(0, 100) : '';
    const ownerName = typeof req.body?.ownerName === 'string' ? req.body.ownerName.trim().slice(0, 80) : '';
    const rawPhone = typeof req.body?.ownerPhone === 'string' ? req.body.ownerPhone.trim() : '';
    const storeType = typeof req.body?.storeType === 'string' && req.body.storeType.trim()
      ? req.body.storeType.trim().slice(0, 60)
      : 'মুদি ও জেনারেল স্টোর';
    const rawPlan = typeof req.body?.preferredPlan === 'string' ? req.body.preferredPlan.trim().toLowerCase() : '';
    const preferredPlan = rawPlan === 'standard' ? 'standard' : 'free';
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

    const visitorSessionId = sanitizeTrackingToken(req.body?.visitorSessionId, 64);
    const utmSource = sanitizePlainText(req.body?.utmSource, 80);
    const utmCampaign = sanitizePlainText(req.body?.utmCampaign, 80);
    const referrerHost = sanitizePlainText(req.body?.referrerHost, 100);
    const uaSummary = parseUserAgentSummary(String(req.headers['user-agent'] || ''));

    const existingPending = await AccountRequestsRepo.findPendingByPhone(validPhone);
    let requestRecord = existingPending;
    let alreadyPending = false;

    if (existingPending) {
      alreadyPending = true;
      const updated = await AccountRequestsRepo.update(existingPending._id, {
        shopName,
        ownerName: displayOwner,
        storeType,
        preferredPlan,
        ...(note ? { note } : {}),
        ...(visitorSessionId ? { visitorSessionId } : {}),
        ...(referrerHost ? { sourceHost: referrerHost } : {}),
        ...(utmSource ? { utmSource } : {}),
        ...(utmCampaign ? { utmCampaign } : {}),
        deviceType: uaSummary.deviceType,
      });
      if (updated) requestRecord = updated;
      emitToAdmin('ACCOUNT_REQUEST_UPDATED', {
        requestId: requestRecord!._id,
        request: requestRecord,
      });
    } else {
      requestRecord = await AccountRequestsRepo.create({
        shopName,
        ownerName: displayOwner,
        ownerPhone: validPhone,
        storeType,
        preferredPlan,
        note: note || undefined,
        ...(visitorSessionId ? { visitorSessionId } : {}),
        ...(referrerHost ? { sourceHost: referrerHost } : {}),
        ...(utmSource ? { utmSource } : {}),
        ...(utmCampaign ? { utmCampaign } : {}),
        deviceType: uaSummary.deviceType,
      });
      emitToAdmin('ACCOUNT_REQUEST_CREATED', {
        requestId: requestRecord._id,
        request: requestRecord,
      });
    }

    if (visitorSessionId && requestRecord?._id) {
      await LandingVisitorsRepo.linkConversion(visitorSessionId, {
        requestId: requestRecord._id,
        shopName,
        ownerPhone: validPhone,
      }).catch(() => {});
    }

    const settings = await PlatformSettingsRepo.getSettings().catch(() => null);
    const supportPhone = settings?.supportPhone || process.env.SUPPORT_PHONE || '01915647290';
    const waNumber = formatBangladeshWhatsappNumber(supportPhone);
    const waText = encodeURIComponent(
      `আসসালামু আলাইকুম, আমি "${shopName}" (${storeType}) এর জন্য ShopPOS ডেমো ও নতুন অ্যাকাউন্ট নিতে চাই। আমার মোবাইল: ${validPhone}, পছন্দের প্যাকেজ: ${planLabel}।`
    );

    return res.status(alreadyPending ? 200 : 201).json({
      success: true,
      alreadyPending,
      referenceId: requestRecord!._id.slice(-6).toUpperCase(),
      whatsappUrl: `https://wa.me/${waNumber}?text=${waText}`,
      message: alreadyPending
        ? 'আপনার পেন্ডিং রিকোয়েস্টের তথ্য হালনাগাদ করা হয়েছে। আমাদের টিম শীঘ্রই যোগাযোগ করবে।'
        : 'আপনার ডেমো রিকোয়েস্ট সফলভাবে জমা হয়েছে।',
    });
  } catch (err) {
    console.error('Demo request error:', err);
    return res.status(500).json({ error: 'অনুরোধ জমা দিতে সমস্যা হয়েছে। অনুগ্রহ করে WhatsApp-এ মেসেজ দিন।' });
  }
});

publicRouter.post('/visitor-track', async (req: Request, res: Response) => {
  try {
    const ipAddress = extractClientIp(req);
    if (!checkVisitorRateLimit(ipAddress)) {
      return res.status(429).json({ success: false, error: 'Too many tracking events.' });
    }

    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        body = {};
      }
    }
    if (!body || typeof body !== 'object') body = {};

    const sessionId = sanitizeTrackingToken(body.sessionId, 64);
    const visitorId = sanitizeTrackingToken(body.visitorId, 64) || sessionId;
    if (!sessionId || sessionId.length < 6) {
      return res.status(400).json({ success: false, error: 'Valid sessionId required.' });
    }

    const rawUa = String(req.headers['user-agent'] || '');
    const { deviceType, os, browser } = parseUserAgentSummary(rawUa);
    const reqHost = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
    const { referrer, referrerHost } = parseReferrerSummary(
      typeof body.referrer === 'string' ? body.referrer : '',
      reqHost
    );
    const geo = extractGeoFromHeaders(req);

    const rawAction = typeof body.actionType === 'string' ? body.actionType.trim() : 'page_view';
    const actionType = ALLOWED_VISITOR_ACTIONS.has(rawAction) ? rawAction : 'engagement';
    const actionLabel = sanitizePlainText(body.actionLabel, 120) || undefined;

    const rawPlan = typeof body.selectedPlanInterest === 'string' ? body.selectedPlanInterest.trim().toLowerCase() : '';
    const selectedPlanInterest: 'free' | 'standard' | undefined =
      rawPlan === 'free' ? 'free' : rawPlan === 'standard' ? 'standard' : undefined;

    const landingPath = sanitizePlainText(body.landingPath, 200) || '/';
    const screenResolution = sanitizePlainText(body.screenResolution, 32) || undefined;
    const language = sanitizePlainText(body.language, 32) || undefined;
    const timezone = sanitizePlainText(body.timezone, 64) || undefined;
    const utmSource = sanitizePlainText(body.utmSource, 80) || undefined;
    const utmMedium = sanitizePlainText(body.utmMedium, 80) || undefined;
    const utmCampaign = sanitizePlainText(body.utmCampaign, 80) || undefined;
    const utmContent = sanitizePlainText(body.utmContent, 80) || undefined;

    const result = await LandingVisitorsRepo.upsertSession({
      visitorId,
      sessionId,
      landingPath,
      referrer,
      referrerHost,
      utmSource,
      utmMedium,
      utmCampaign,
      utmContent,
      deviceType,
      os,
      browser,
      userAgent: rawUa.slice(0, 240),
      screenResolution,
      language,
      timezone,
      ipAddress,
      country: geo.country,
      city: geo.city,
      scrollPercent: Number(body.scrollPercent) || 0,
      durationSeconds: Number(body.durationSeconds) || 0,
      selectedPlanInterest,
      actionType,
      actionLabel,
    });

    if (result.isNewSession || actionType === 'clicked_whatsapp' || actionType === 'submitted_demo_request') {
      emitToAdmin('LANDING_VISITOR_UPDATED', {
        visitorId: result.doc._id,
        isNewSession: result.isNewSession,
      });
    }

    return res.status(200).json({
      success: true,
      id: result.doc._id,
      isReturning: result.doc.isReturning,
    });
  } catch (err) {
    console.warn('Visitor track warning:', err);
    return res.status(200).json({ success: false });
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

