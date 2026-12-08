import crypto from 'crypto';
import { PaymentsRepo, StoreRepo, AuditRepo, type PaymentDoc } from '../db.ts';
import { activateStandardSubscription, PLAN_CATALOG } from './subscriptionService.ts';
import { cache } from '../cache.ts';
import { emitToAdmin, emitToStore } from '../socket.ts';

export interface InitiateUpgradeInput {
  storeId: string;
  actor: { id: string; name: string; phone?: string };
  method: string;
  transactionId?: string;
  senderPhone?: string;
  durationMonths?: number;
  notes?: string;
  originUrl?: string;
}

export interface InitiateUpgradeResult {
  mode: 'gateway_redirect' | 'manual_pending';
  payment: PaymentDoc;
  transactionReference: string;
  gatewayUrl?: string;
  message: string;
}

export const ACTIVE_BKASH_ACCOUNT = '01991725107';
export const LOCKED_PAYMENT_METHODS = ['Nagad', 'Rocket', 'Bank'] as const;
export const STANDARD_DURATION_DISCOUNTS: Record<number, number> = {
  1: 0,
  3: 100,
  6: 300,
  12: 700,
};

export function calculateStandardPlanTotal(monthsInput: number): {
  months: number;
  baseAmount: number;
  discountAmount: number;
  payableAmount: number;
} {
  const months = Math.max(1, Math.min(12, Math.floor(Number(monthsInput) || 1)));
  const baseAmount = PLAN_CATALOG.plan_standard.price * months;
  const discountAmount = STANDARD_DURATION_DISCOUNTS[months] ?? 0;
  const payableAmount = Math.max(0, baseAmount - discountAmount);
  return { months, baseAmount, discountAmount, payableAmount };
}

export function getGatewayCapabilities() {
  const provider = (process.env.PAYMENT_GATEWAY_PROVIDER || '').trim().toLowerCase();
  const hasSslCommerz = Boolean(process.env.SSLCOMMERZ_STORE_ID && process.env.SSLCOMMERZ_STORE_PASSWD);
  const hasWebhookSecret = Boolean(process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET);
  return {
    provider: hasSslCommerz ? 'sslcommerz' : provider || 'manual',
    liveGatewayConfigured: hasSslCommerz,
    sslcommerzEnabled: hasSslCommerz,
    manualPendingEnabled: true,
    webhookConfigured: hasWebhookSecret,
    supportedMethods: hasSslCommerz ? ['SSLCommerz', 'Gateway', 'bKash'] : ['bKash'],
    lockedMethods: [...LOCKED_PAYMENT_METHODS],
    bkashAccountNumber: ACTIVE_BKASH_ACCOUNT,
    durationDiscounts: { ...STANDARD_DURATION_DISCOUNTS },
    standardMonthlyPrice: PLAN_CATALOG.plan_standard.price,
    currency: PLAN_CATALOG.plan_standard.currency,
  };
}

export async function initiateStandardUpgradePayment(
  input: InitiateUpgradeInput
): Promise<InitiateUpgradeResult> {
  const store = await StoreRepo.getStore(input.storeId);
  if (!store) {
    throw new Error('Store not found.');
  }

  // Server-authoritative pricing with multi-month discounts: never trust client amount
  const {
    months,
    baseAmount,
    discountAmount,
    payableAmount: authoritativeAmount,
  } = calculateStandardPlanTotal(input.durationMonths ?? 1);
  const rawMethod = (input.method || 'bKash').trim();
  const trxRef = `STD-${store._id.slice(-6).toUpperCase()}-${Date.now().toString().slice(-6)}`;
  const cleanTrxId = (input.transactionId || '').trim().toUpperCase();

  const capabilities = getGatewayCapabilities();
  const wantsLiveGateway =
    ['gateway', 'sslcommerz'].includes(rawMethod.toLowerCase()) && capabilities.liveGatewayConfigured;

  if (!wantsLiveGateway && rawMethod.toLowerCase() !== 'bkash') {
    throw new Error(
      `Nagad, Rocket ও Bank অ্যাকাউন্ট আপাতত লক করা আছে। অনুগ্রহ করে শুধুমাত্র bKash (${ACTIVE_BKASH_ACCOUNT}) ব্যবহার করুন।`
    );
  }

  const cleanMethod = wantsLiveGateway ? 'Gateway' : 'bKash';

  if (!wantsLiveGateway && !cleanTrxId) {
    throw new Error('Transaction ID (TrxID) is required for bKash payment verification.');
  }

  if (wantsLiveGateway) {
    const isLive = process.env.SSLCOMMERZ_IS_LIVE === 'true';
    const endpoint = isLive
      ? 'https://securepay.sslcommerz.com/gwprocess/v4/api.php'
      : 'https://sandbox.sslcommerz.com/gwprocess/v4/api.php';

    const params = new URLSearchParams({
      store_id: process.env.SSLCOMMERZ_STORE_ID!,
      store_passwd: process.env.SSLCOMMERZ_STORE_PASSWD!,
      total_amount: String(authoritativeAmount),
      currency: 'BDT',
      tran_id: trxRef,
      success_url: `${input.originUrl || ''}/api/payments/webhook/sslcommerz`,
      fail_url: `${input.originUrl || ''}/api/payments/webhook/sslcommerz`,
      cancel_url: `${input.originUrl || ''}/api/payments/webhook/sslcommerz`,
      ipn_url: `${input.originUrl || ''}/api/payments/webhook/sslcommerz`,
      product_name: `ShopPOS Standard Plan (${months} Month)`,
      product_category: 'SaaS Subscription',
      product_profile: 'non-physical-goods',
      cus_name: input.actor.name || store.name,
      cus_phone: store.phone || input.actor.phone || '01700000000',
      cus_email: 'billing@shoppos.local',
      cus_add1: store.address || 'Dhaka',
      cus_city: 'Dhaka',
      cus_country: 'Bangladesh',
      shipping_method: 'NO',
      value_a: store._id,
      value_b: String(months),
    });

    const gwResp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });
    const gwData: any = await gwResp.json();
    if (!gwData?.GatewayPageURL) {
      throw new Error(gwData?.failedreason || 'Payment gateway session could not be initialized.');
    }

    const payment = await PaymentsRepo.create({
      storeId: store._id,
      storeName: store.name,
      ownerName: input.actor.name || store.name,
      ownerPhone: store.phone || input.actor.phone,
      senderPhone: (input.senderPhone || store.phone || '').trim(),
      planId: 'plan_standard',
      planName: 'Standard',
      plan: 'Standard',
      billingCycle: months >= 12 ? 'yearly' : 'monthly',
      durationMonths: months,
      transactionId: trxRef,
      transactionReference: trxRef,
      gatewayProvider: 'sslcommerz',
      gatewaySessionId: gwData.sessionkey || trxRef,
      verificationStatus: 'unverified',
      amount: authoritativeAmount,
      method: 'Gateway',
      status: 'pending',
      submittedAt: new Date().toISOString(),
      notes: input.notes || `Standard Plan upgrade (${months} month(s)) via payment gateway`,
    });

    await AuditRepo.log({
      storeId: store._id,
      userId: input.actor.id,
      userName: input.actor.name,
      action: 'PAYMENT_SESSION_INITIATED',
      details: `Initiated Standard plan gateway payment (${trxRef}) for ৳${authoritativeAmount}`,
    });

    return {
      mode: 'gateway_redirect',
      payment,
      transactionReference: trxRef,
      gatewayUrl: gwData.GatewayPageURL,
      message: 'Redirecting to payment gateway. Subscription will activate once gateway confirms payment.',
    };
  }

  // Manual / Mobile Banking pending flow (no instant self-activation!)
  const existingPayments = await PaymentsRepo.getAll({ storeId: store._id });
  const duplicatePending = existingPayments.find(
    (p) => p.transactionId.toUpperCase() === cleanTrxId && p.status !== 'rejected'
  );
  if (duplicatePending) {
    throw new Error(`Transaction ID "${cleanTrxId}" has already been submitted.`);
  }

  const payment = await PaymentsRepo.create({
    storeId: store._id,
    storeName: store.name,
    ownerName: input.actor.name || store.name,
    ownerPhone: store.phone || input.actor.phone,
    senderPhone: (input.senderPhone || '').trim(),
    planId: 'plan_standard',
    planName: 'Standard',
    plan: 'Standard',
    billingCycle: months >= 12 ? 'yearly' : 'monthly',
    durationMonths: months,
    transactionId: cleanTrxId,
    transactionReference: trxRef,
    gatewayProvider: 'manual',
    verificationStatus: 'pending_review',
    amount: authoritativeAmount,
    method: cleanMethod,
    status: 'pending',
    submittedAt: new Date().toISOString(),
    notes:
      input.notes ||
      `Standard Plan upgrade (${months} month(s)${discountAmount > 0 ? `, ৳${discountAmount} ছাড় (মূল ৳${baseAmount})` : ''}) — pending verification`,
  });

  if (store.subscription) {
    await StoreRepo.updateStore(store._id, {
      subscription: {
        ...store.subscription,
        lastPaymentId: payment._id,
        transactionReference: cleanTrxId,
        paymentStatus: 'pending',
        updatedAt: new Date().toISOString(),
      },
    });
  }

  await AuditRepo.log({
    storeId: store._id,
    userId: input.actor.id,
    userName: input.actor.name,
    action: 'SUBMIT_PAYMENT',
    targetStoreId: store._id,
    newValue: {
      paymentId: payment._id,
      planId: 'plan_standard',
      durationMonths: months,
      baseAmount,
      discountAmount,
      amount: authoritativeAmount,
      method: cleanMethod,
      transactionId: cleanTrxId,
      transactionReference: trxRef,
      status: 'pending',
    },
    details: `Submitted Standard upgrade payment ৳${authoritativeAmount} (${months}m${discountAmount > 0 ? `, ৳${discountAmount} discount applied` : ''}) via ${cleanMethod} (TrxID: ${cleanTrxId}, Ref: ${trxRef}) — pending verification`,
  });

  cache.invalidateStores(store._id);
  cache.invalidatePayments();

  try {
    emitToAdmin('PAYMENT_SUBMITTED', { storeId: store._id, payment });
    emitToStore(store._id, 'PAYMENT_SUBMITTED', { storeId: store._id, payment });
  } catch {
    // Non-blocking
  }

  return {
    mode: 'manual_pending',
    payment,
    transactionReference: trxRef,
    message:
      'Payment submitted and marked as pending verification. Standard plan features will unlock automatically once verified.',
  };
}

export async function verifyPaymentForStore(storeId: string, paymentId: string) {
  const payment = await PaymentsRepo.getById(paymentId);
  if (!payment || payment.storeId !== storeId) {
    throw new Error('Payment record not found for this store.');
  }

  if (payment.status === 'approved') {
    const store = await StoreRepo.getStore(storeId);
    return {
      verified: true,
      status: 'approved' as const,
      payment,
      store,
      message: 'Payment is verified and Standard plan is active.',
    };
  }

  if (payment.status === 'rejected') {
    return {
      verified: false,
      status: 'rejected' as const,
      payment,
      message: payment.notes || 'Payment verification was rejected.',
    };
  }

  // Never simulate verification when no live gateway confirmed it!
  return {
    verified: false,
    status: 'pending' as const,
    payment,
    message:
      'Payment is still pending verification. Instant activation requires confirmed payment gateway callback or administrator approval.',
  };
}

export function verifyWebhookSignature(rawPayload: string, signatureHeader?: string): boolean {
  const secret = (process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET || '').trim();
  if (!secret || !signatureHeader) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawPayload).digest('hex');
  const provided = signatureHeader.trim().replace(/^sha256=/i, '');
  if (expected.length !== provided.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(provided, 'utf8'));
}

export async function processVerifiedGatewayWebhook(params: {
  provider: string;
  transactionReference: string;
  gatewayTransactionId?: string;
  amount: number;
  status: 'VALID' | 'VALIDATED' | 'PAID' | 'FAILED' | 'CANCELLED' | string;
}) {
  const allPayments = await PaymentsRepo.getAll();
  const payment = allPayments.find(
    (p) =>
      p.transactionReference === params.transactionReference ||
      p.transactionId === params.transactionReference
  );

  if (!payment) {
    throw new Error(`Payment session "${params.transactionReference}" not found.`);
  }

  // Idempotent guard: already approved
  if (payment.status === 'approved') {
    const store = await StoreRepo.getStore(payment.storeId);
    return { idempotent: true, payment, store };
  }

  const normalizedStatus = (params.status || '').toUpperCase();
  if (!['VALID', 'VALIDATED', 'PAID', 'SUCCESS'].includes(normalizedStatus)) {
    const rejected = await PaymentsRepo.reject(
      payment._id,
      `Gateway payment status: ${normalizedStatus}`,
      { id: `webhook_${params.provider}`, name: `Gateway (${params.provider})` }
    );
    return { idempotent: false, verified: false, payment: rejected };
  }

  // Verify authoritative amount matches
  if (Number(params.amount) < Number(payment.amount)) {
    throw new Error(`Paid amount (${params.amount}) is less than required plan amount (${payment.amount}).`);
  }

  const result = await PaymentsRepo.approve(
    payment._id,
    {
      id: `webhook_${params.provider}`,
      name: `Payment Gateway (${params.provider})`,
    },
    { skipStoreActivation: true }
  );

  let activatedStore = result.store;
  if (payment.storeId) {
    activatedStore =
      (await activateStandardSubscription(payment.storeId, {
        months: Number(payment.durationMonths) || 1,
        paymentId: payment._id,
        transactionReference: params.gatewayTransactionId || payment.transactionReference || payment.transactionId,
        actor: { id: `webhook_${params.provider}`, name: `Payment Gateway (${params.provider})` },
      })) || result.store;
  }

  return { idempotent: false, verified: true, payment: result.payment, store: activatedStore };
}
