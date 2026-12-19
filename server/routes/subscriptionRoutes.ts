import { Router, type Request, type Response } from 'express';
import { authenticateToken, requireRole, type AuthRequest } from '../auth.ts';
import { StoreRepo } from '../db.ts';
import { cache } from '../cache.ts';
import {
  PLAN_CATALOG,
  getSubscriptionSnapshot,
  checkFeatureAccess,
} from '../services/subscriptionService.ts';
import { getDashboardAnalytics } from '../services/salesSummaryService.ts';
import { getProfitAnalytics, type ProfitRangePreset } from '../services/profitAnalyticsService.ts';
import { getRetentionLogs } from '../services/retentionService.ts';
import {
  getGatewayCapabilities,
  initiateStandardUpgradePayment,
  verifyPaymentForStore,
  verifyWebhookSignature,
  processVerifiedGatewayWebhook,
} from '../services/paymentAdapter.ts';
import { getSafeAppBaseUrl } from '../corsConfig.ts';

export const subscriptionRouter = Router();

async function resolveStoreId(req: AuthRequest): Promise<string> {
  if (req.impersonatedStoreId && req.impersonatedStoreId.trim()) {
    return req.impersonatedStoreId.trim();
  }
  if (req.user?.storeId && req.user.storeId.trim()) return req.user.storeId.trim();
  const isPlatformAdmin = req.user?.role === 'SuperAdmin' || req.user?.role === 'Admin';
  if (isPlatformAdmin) {
    const all = await StoreRepo.getAllStores();
    if (all.length > 0) return all[0]._id;
  }
  return '';
}

// Public/Store plan catalog
subscriptionRouter.get('/subscription/plans', authenticateToken as any, async (_req: AuthRequest, res: Response) => {
  return res.json({
    success: true,
    plans: [PLAN_CATALOG.plan_free, PLAN_CATALOG.plan_standard],
    gateway: getGatewayCapabilities(),
  });
});

// Centralized shop subscription snapshot (plan, status, expiry, usage, remaining, features)
subscriptionRouter.get('/subscription', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await resolveStoreId(req);
    if (!storeId) {
      return res.status(400).json({ error: 'Store context not found.' });
    }
    const snapshot = await getSubscriptionSnapshot(storeId);
    return res.json({
      success: true,
      subscription: snapshot,
      gateway: getGatewayCapabilities(),
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to retrieve subscription status.' });
  }
});

// Feature access check endpoint (e.g., barcode_printing, profit_analytics, priority_support)
subscriptionRouter.get('/subscription/features/:featureKey', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'Store context not found.' });
    const featureKey = req.params.featureKey as any;
    if (!['pos_register', 'receipt_printing', 'long_term_summary', 'barcode_printing', 'profit_analytics', 'priority_support'].includes(featureKey)) {
      return res.status(400).json({ error: 'Invalid feature key.' });
    }
    const access = await checkFeatureAccess(storeId, featureKey);
    return res.json({ success: true, ...access });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to check feature access.' });
  }
});

// Initiate Standard Plan upgrade payment (৳399/month) - Owner/Admin only
subscriptionRouter.post(
  '/subscription/payments/initiate',
  authenticateToken as any,
  requireRole(['SuperAdmin', 'Admin', 'Owner']) as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) {
        return res.status(400).json({ error: 'Store context is required.' });
      }

      const { method, transactionId, senderPhone, durationMonths, notes } = req.body || {};
      const originUrl = getSafeAppBaseUrl(req);

      const result = await initiateStandardUpgradePayment({
        storeId,
        actor: {
          id: req.user!._id,
          name: req.user!.name,
          phone: req.user!.phone,
        },
        method: typeof method === 'string' ? method : 'bKash',
        transactionId: typeof transactionId === 'string' ? transactionId : undefined,
        senderPhone: typeof senderPhone === 'string' ? senderPhone : undefined,
        durationMonths: Number(durationMonths) || 1,
        notes: typeof notes === 'string' ? notes.slice(0, 300) : undefined,
        originUrl,
      });

      return res.status(201).json({
        success: true,
        ...result,
      });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Failed to initiate upgrade payment.' });
    }
  }
);

// Check/verify status of a payment session - never allows client self-activation
subscriptionRouter.post(
  '/subscription/payments/verify',
  authenticateToken as any,
  requireRole(['SuperAdmin', 'Admin', 'Owner']) as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'Store context is required.' });
      const { paymentId } = req.body || {};
      if (!paymentId || typeof paymentId !== 'string') {
        return res.status(400).json({ error: 'paymentId is required.' });
      }
      const result = await verifyPaymentForStore(storeId, paymentId.trim());
      return res.json({ success: true, ...result });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Failed to verify payment.' });
    }
  }
);

// Payment gateway webhook endpoint (HMAC-SHA256 verified)
subscriptionRouter.post('/payments/webhook/:provider', async (req: Request, res: Response) => {
  try {
    const secretConfigured = Boolean((process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET || '').trim());
    if (!secretConfigured) {
      return res.status(503).json({
        error: 'Payment webhook secret is not configured on this server.',
        code: 'WEBHOOK_NOT_CONFIGURED',
      });
    }

    const signature = (req.headers['x-webhook-signature'] || req.headers['x-signature'] || '') as string;
    const rawBody = typeof (req as any).rawBody === 'string' ? (req as any).rawBody : JSON.stringify(req.body || {});
    if (!verifyWebhookSignature(rawBody, signature)) {
      return res.status(401).json({ error: 'Invalid webhook signature.', code: 'INVALID_SIGNATURE' });
    }

    const { provider } = req.params;
    const { tran_id, transactionReference, val_id, bank_tran_id, amount, total_amount, status } = req.body || {};
    const ref = (transactionReference || tran_id || '').toString().trim();
    if (!ref) {
      return res.status(400).json({ error: 'Transaction reference is required.' });
    }

    const result = await processVerifiedGatewayWebhook({
      provider,
      transactionReference: ref,
      gatewayTransactionId: (val_id || bank_tran_id || ref).toString(),
      amount: Number(amount ?? total_amount ?? 0),
      status: (status || '').toString(),
    });

    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Webhook processing failed.' });
  }
});

// Long-term sales summary analytics endpoint (combines daily/monthly/yearly permanent summaries + detailed cutoff metadata)
subscriptionRouter.get('/analytics/summary', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'Store context not found.' });
    const summary = await getDashboardAnalytics(storeId);
    return res.json({ success: true, ...summary });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to compute sales summary analytics.' });
  }
});

// Dedicated Profit Analytics endpoint (Standard Plan only — strictly gated server-side)
subscriptionRouter.get('/analytics/profit', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'Store context not found.' });

    const access = await checkFeatureAccess(storeId, 'profit_analytics');
    if (!access.allowed) {
      return res.status(403).json({
        success: false,
        locked: true,
        code: 'FEATURE_LOCKED',
        feature: 'profit_analytics',
        planRequired: access.requiredPlan,
        planId: access.planId,
        planName: access.planName,
        upgradeRequired: true,
        error: access.message || 'Profit Analytics is a Standard Plan feature (৳399/month).',
      });
    }

    const rawPreset = typeof req.query.preset === 'string' ? req.query.preset.trim() : '30d';
    const validPresets: ProfitRangePreset[] = ['today', '7d', '30d', 'month', 'year', 'all', 'custom'];
    const preset: ProfitRangePreset = (validPresets as string[]).includes(rawPreset)
      ? (rawPreset as ProfitRangePreset)
      : '30d';

    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;

    const profitCacheKey = `profit:${storeId}:${preset}:${startDate || ''}:${endDate || ''}`;
    const report = await cache.getOrSet(
      profitCacheKey,
      () => getProfitAnalytics(storeId, { preset, startDate, endDate }),
      45000
    );
    return res.json({ success: true, ...report });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to compute profit analytics.' });
  }
});

// Retention logs visibility for the store owner
subscriptionRouter.get(
  '/subscription/retention-logs',
  authenticateToken as any,
  requireRole(['SuperAdmin', 'Admin', 'Owner', 'Manager']) as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.json({ success: true, logs: [] });
      const logs = await getRetentionLogs(storeId, 30);
      return res.json({ success: true, logs });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to retrieve retention logs.' });
    }
  }
);
