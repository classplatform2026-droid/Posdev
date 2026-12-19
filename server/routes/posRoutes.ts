import { Router, type Response } from 'express';
import {
  ProductsRepo,
  SalesRepo,
  StoreRepo,
  AuditRepo,
  CategoriesRepo,
  PaymentsRepo,
  PlansRepo,
  SupportRepo,
  CustomersRepo,
  NoticesRepo,
  UsersRepo,
  getDbStatus,
} from '../db.ts';
import {
  authenticateToken,
  requirePermission,
  requireRole,
  requireActiveSubscription,
  type AuthRequest,
} from '../auth.ts';
import { cache } from '../cache.ts';
import { emitToAdmin, emitToStore, emitTicketUpdated, emitScannerDeviceDisconnected } from '../socket.ts';
import {
  PLAN_CATALOG,
  assertLimitAvailable,
  checkFeatureAccess,
  validateTimezone,
} from '../services/subscriptionService.ts';
import { initiateStandardUpgradePayment } from '../services/paymentAdapter.ts';
import {
  createOrGetStorePairing,
  getActiveStorePairing,
  closePairingSession,
} from '../services/scannerBridgeService.ts';
import { getSafeAppBaseUrl } from '../corsConfig.ts';
import {
  createShopBackup,
  listBackups,
  getBackupWithSnapshot,
  restoreShopFromSnapshot,
  deleteBackup,
  getBackupSettings,
} from '../services/backupService.ts';

export const posRouter = Router();

posRouter.get('/system/status', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  const storeId = req.impersonatedStoreId || req.storeId || req.user?.storeId;
  const status = getDbStatus(storeId);
  return res.json({
    ...status,
    cache: cache.getStats(),
  });
});

posRouter.post(
  '/system/cache-clear',
  authenticateToken as any,
  requireRole(['SuperAdmin', 'Admin', 'Owner', 'Manager']) as any,
  async (req: AuthRequest, res: Response) => {
    const storeId = req.user?.storeId;
    const isPlatformAdmin = req.user?.role === 'SuperAdmin' || req.user?.role === 'Admin';
    if (storeId) {
      cache.invalidateStores(storeId);
      cache.invalidateProducts(storeId);
      cache.invalidateCategories(storeId);
      cache.invalidateSales(storeId);
      cache.invalidateUsers(storeId);
      cache.invalidateCustomers(storeId);
    } else if (isPlatformAdmin) {
      cache.clear();
    } else {
      return res.status(403).json({ error: 'Store context is required to clear cache.' });
    }
    return res.json({
      success: true,
      message: 'Store cache purged. Fresh data will reload directly from MongoDB.',
      cache: cache.getStats(),
    });
  }
);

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

posRouter.get(
  '/audit-logs',
  authenticateToken as any,
  requireRole(['SuperAdmin', 'Admin', 'Manager']) as any,
  async (req: AuthRequest, res: Response) => {
    const storeId = await resolveStoreId(req);
    if (!storeId) return res.json({ logs: [] });
    const logs = await cache.getOrSet(`audit:${storeId}`, () => AuditRepo.getRecent(storeId, 30), 15000);
    return res.json({ logs });
  }
);

posRouter.get('/store', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  const isPlatformAdmin = req.user?.role === 'SuperAdmin' || req.user?.role === 'Admin';
  const storeId = await resolveStoreId(req);

  if (!storeId) {
    if (isPlatformAdmin) {
      return res.json({
        store: {
          _id: 'platform_console',
          name: 'Platform Admin Console',
          branch: 'HQ Admin',
          tagline: 'Multi-Store Cloud Point of Sale',
          phone: req.user?.phone || '01700000000',
          address: 'Cloud Headquarters',
          currency: '৳',
          taxRate: 0,
          receiptFooter: 'ShopPOS SaaS Cloud',
          printerSize: '80mm',
          storeType: 'general',
          status: 'active',
          subscription: {
            status: 'active',
            plan: 'Standard',
            startDate: new Date().toISOString(),
            expiryDate: new Date(Date.now() + 365 * 86400000).toISOString(),
            billingCycle: 'yearly',
            amount: 0,
            paymentStatus: 'approved',
          },
        },
      });
    }
    return res.status(404).json({ error: 'Store not found.' });
  }

  const store = await cache.getOrSet(`store:${storeId}`, () => StoreRepo.getStore(storeId), 60000);
  if (!store) {
    if (isPlatformAdmin) {
      return res.json({
        store: {
          _id: 'platform_console',
          name: 'Platform Admin Console',
          branch: 'HQ Admin',
          tagline: 'Multi-Store Cloud Point of Sale',
          phone: req.user?.phone || '01700000000',
          address: 'Cloud Headquarters',
          currency: '৳',
          taxRate: 0,
          receiptFooter: 'ShopPOS SaaS Cloud',
          printerSize: '80mm',
          storeType: 'general',
          status: 'active',
          subscription: {
            status: 'active',
            plan: 'Standard',
            startDate: new Date().toISOString(),
            expiryDate: new Date(Date.now() + 365 * 86400000).toISOString(),
            billingCycle: 'yearly',
            amount: 0,
            paymentStatus: 'approved',
          },
        },
      });
    }
    return res.status(404).json({ error: 'Store not found.' });
  }
  return res.json({ store });
});

posRouter.put(
  '/store',
  authenticateToken as any,
  requireRole(['SuperAdmin', 'Admin', 'Owner']) as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) {
        return res.status(400).json({ error: 'No active store found to update.' });
      }

      // Whitelist allowed store settings — NEVER allow client to overwrite subscription, features, status, ownerId, or phone
      const allowedUpdates: Record<string, any> = {};
      const body = req.body || {};
      if (typeof body.name === 'string' && body.name.trim()) allowedUpdates.name = body.name.trim().slice(0, 120);
      if (typeof body.branch === 'string') allowedUpdates.branch = body.branch.trim().slice(0, 120);
      if (typeof body.tagline === 'string') allowedUpdates.tagline = body.tagline.trim().slice(0, 200);
      if (typeof body.address === 'string') allowedUpdates.address = body.address.trim().slice(0, 300);
      if (typeof body.currency === 'string' && body.currency.trim()) allowedUpdates.currency = body.currency.trim().slice(0, 10);
      if (typeof body.timezone === 'string' && body.timezone.trim()) allowedUpdates.timezone = validateTimezone(body.timezone);
      if (body.taxRate !== undefined && !isNaN(Number(body.taxRate))) {
        allowedUpdates.taxRate = Math.max(0, Math.min(100, Number(body.taxRate)));
      }
      if (typeof body.receiptFooter === 'string') allowedUpdates.receiptFooter = body.receiptFooter.slice(0, 300);
      if (body.printerSize === '80mm' || body.printerSize === '58mm' || body.printerSize === 'A4') {
        allowedUpdates.printerSize = body.printerSize;
      }
      if (typeof body.storeType === 'string' && body.storeType.trim()) {
        allowedUpdates.storeType = body.storeType.trim().slice(0, 40);
      }

      const updated = await StoreRepo.updateStore(storeId, allowedUpdates);
      if (!updated) {
        return res.status(404).json({ error: 'Store not found.' });
      }

      cache.invalidateStores(storeId);

      await AuditRepo.log({
        storeId,
        userId: req.user!._id,
        userName: req.user!.name,
        action: 'UPDATE_SETTINGS',
        details: `Updated store configuration for "${updated.name}" (${updated.branch})`,
      });

      return res.json({ success: true, store: updated });
    } catch {
      return res.status(500).json({ error: 'Failed to update store settings.' });
    }
  }
);

posRouter.get(
  '/store/payments',
  authenticateToken as any,
  requireRole(['SuperAdmin', 'Admin', 'Owner', 'Manager']) as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.json({ success: true, payments: [] });
      const payments = await PaymentsRepo.getAll({ storeId });
      return res.json({ success: true, payments });
    } catch {
      return res.status(500).json({ error: 'Failed to retrieve payment history.' });
    }
  }
);

posRouter.post(
  '/store/payments',
  authenticateToken as any,
  requireRole(['SuperAdmin', 'Admin', 'Owner']) as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'No active store found.' });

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
        notes: typeof notes === 'string' ? notes : undefined,
        originUrl,
      });

      return res.status(201).json({
        success: true,
        payment: result.payment,
        mode: result.mode,
        gatewayUrl: result.gatewayUrl,
        transactionReference: result.transactionReference,
        message: result.message,
      });
    } catch (err: any) {
      return res.status(400).json({ error: err.message || 'Failed to submit payment.' });
    }
  }
);

// GET /api/plans - Public/Store view of active plans
posRouter.get('/plans', authenticateToken as any, async (_req: AuthRequest, res: Response) => {
  try {
    const dbPlans = await PlansRepo.getAll();
    const activePlans = (dbPlans || []).filter((p) => p.status === 'active');
    return res.json({
      success: true,
      plans: activePlans.length > 0 ? activePlans : [PLAN_CATALOG.plan_free, PLAN_CATALOG.plan_standard],
      catalog: [PLAN_CATALOG.plan_free, PLAN_CATALOG.plan_standard],
    });
  } catch {
    return res.status(500).json({ error: 'Failed to retrieve plans.' });
  }
});

posRouter.get('/categories', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  const storeId = await resolveStoreId(req);
  if (!storeId) return res.json({ categories: [] });
  const categories = await cache.getOrSet(`categories:${storeId}`, () => CategoriesRepo.getAll(storeId), 120000);
  return res.json({ categories });
});

posRouter.post(
  '/categories',
  authenticateToken as any,
  requireRole(['SuperAdmin', 'Admin', 'Manager']) as any,
  requireActiveSubscription as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'Store context is required.' });
      const { name } = req.body;
      if (!name || !name.trim()) {
        return res.status(400).json({ error: 'Category name is required.' });
      }

      const created = await CategoriesRepo.create(storeId, name.trim());
      cache.invalidateCategories(storeId);

      await AuditRepo.log({
        storeId,
        userId: req.user!._id,
        userName: req.user!.name,
        action: 'CREATE_CATEGORY',
        details: `Created new category "${created}" in store ${storeId}`,
      });

      return res.status(201).json({ success: true, category: created });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

posRouter.delete(
  '/categories/:name',
  authenticateToken as any,
  requireRole(['SuperAdmin', 'Admin', 'Manager']) as any,
  requireActiveSubscription as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'Store context is required.' });
      const catName = decodeURIComponent(req.params.name).trim();

      await CategoriesRepo.delete(storeId, catName);

      const storeProducts = await ProductsRepo.getAll(storeId);
      for (const p of storeProducts) {
        if (p.category.toLowerCase() === catName.toLowerCase()) {
          await ProductsRepo.update(storeId, p._id, { category: 'Grocery' });
        }
      }

      cache.invalidateCategories(storeId);
      cache.invalidateProducts(storeId);

      await AuditRepo.log({
        storeId,
        userId: req.user!._id,
        userName: req.user!.name,
        action: 'DELETE_CATEGORY',
        details: `Deleted category "${catName}" in store ${storeId}`,
      });

      return res.json({ success: true, message: `Category "${catName}" deleted.` });
    } catch {
      return res.status(500).json({ error: 'Failed to delete category.' });
    }
  }
);

posRouter.get('/products', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  const storeId = await resolveStoreId(req);
  if (!storeId) return res.json({ products: [] });
  const products = await cache.getOrSet(`products:${storeId}`, () => ProductsRepo.getAll(storeId), 60000);
  return res.json({ products });
});

posRouter.get('/products/:id', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  const storeId = await resolveStoreId(req);
  if (!storeId) return res.status(400).json({ error: 'Store context is required.' });
  const targetId = req.params.id;
  const product = await cache.getOrSet(`product:${storeId}:${targetId}`, () => ProductsRepo.findById(storeId, targetId), 60000);
  if (!product) {
    return res.status(404).json({ error: 'Product not found in this store.' });
  }
  return res.json({ product });
});

posRouter.post(
  '/products',
  authenticateToken as any,
  requirePermission('products.create') as any,
  requireActiveSubscription as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'Store context is required.' });

      const limitCheck = await assertLimitAvailable(storeId, 'products');
      if (!limitCheck.allowed) {
        return res.status(403).json({
          error: limitCheck.message,
          code: 'PLAN_LIMIT_REACHED',
          resource: 'products',
          limit: limitCheck.limit,
          current: limitCheck.used,
          remaining: limitCheck.remaining,
          plan: limitCheck.planName,
          upgradeRequired: limitCheck.planId === 'plan_free',
        });
      }

      const {
        name,
        sku,
        barcode,
        category,
        storeType,
        costPrice,
        price,
        stock,
        lowStockThreshold,
        unit,
        iconType,
        color,
      } = req.body;

      if (!name || !String(name).trim() || price === undefined) {
        return res.status(400).json({ error: 'Product name and price are required.' });
      }

      const parsedPrice = Number(price);
      const parsedCost = costPrice === undefined ? 0 : Number(costPrice);
      const parsedStock = stock === undefined ? 0 : Number(stock);
      const parsedLowStock = lowStockThreshold === undefined ? 5 : Number(lowStockThreshold);

      if (
        !Number.isFinite(parsedPrice) ||
        parsedPrice < 0 ||
        !Number.isFinite(parsedCost) ||
        parsedCost < 0 ||
        !Number.isFinite(parsedStock) ||
        parsedStock < 0 ||
        !Number.isFinite(parsedLowStock) ||
        parsedLowStock < 0
      ) {
        return res.status(400).json({ error: 'Price, cost price, stock, and low stock threshold must be valid non-negative numbers.' });
      }

      const newProduct = await ProductsRepo.create({
        storeId,
        name: String(name).trim(),
        sku: sku || `SKU-${Date.now().toString().slice(-4)}`,
        barcode: barcode || Date.now().toString().slice(-8),
        category: category || 'Grocery',
        storeType: storeType || 'grocery',
        costPrice: parsedCost,
        price: parsedPrice,
        stock: parsedStock,
        lowStockThreshold: parsedLowStock,
        unit: unit || 'Pcs',
        iconType: iconType || 'rice',
        color: color || '#3B82F6',
        isArchived: false,
      });

      cache.invalidateProducts(storeId);

      await AuditRepo.log({
        storeId,
        userId: req.user!._id,
        userName: req.user!.name,
        action: 'CREATE_PRODUCT',
        details: `Added new product "${newProduct.name}" (SKU: ${newProduct.sku}) in store ${storeId}`,
      });

      return res.status(201).json({ success: true, product: newProduct });
    } catch (err: any) {
      console.error('Create product error:', err);
      return res.status(400).json({ error: err.message || 'Failed to create product.' });
    }
  }
);

posRouter.put(
  '/products/:id',
  authenticateToken as any,
  requirePermission('products.edit') as any,
  requireActiveSubscription as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'Store context is required.' });
      const targetId = req.params.id;
      const existing = await ProductsRepo.findById(storeId, targetId);
      if (!existing) {
        return res.status(404).json({ error: 'Product not found in this store.' });
      }

      const body = req.body || {};
      const allowedUpdates: Record<string, any> = {};
      if (typeof body.name === 'string' && body.name.trim()) allowedUpdates.name = body.name.trim();
      if (typeof body.sku === 'string') allowedUpdates.sku = body.sku.trim();
      if (typeof body.barcode === 'string') allowedUpdates.barcode = body.barcode.trim();
      if (typeof body.category === 'string' && body.category.trim()) allowedUpdates.category = body.category.trim();
      if (typeof body.storeType === 'string' && body.storeType.trim()) allowedUpdates.storeType = body.storeType.trim();
      if (typeof body.unit === 'string' && body.unit.trim()) allowedUpdates.unit = body.unit.trim();
      if (typeof body.iconType === 'string' && body.iconType.trim()) allowedUpdates.iconType = body.iconType.trim();
      if (typeof body.color === 'string' && body.color.trim()) allowedUpdates.color = body.color.trim();

      for (const numField of ['price', 'costPrice', 'stock', 'lowStockThreshold'] as const) {
        if (body[numField] !== undefined) {
          const n = Number(body[numField]);
          if (!Number.isFinite(n) || n < 0) {
            return res.status(400).json({ error: `${numField} must be a valid non-negative number.` });
          }
          allowedUpdates[numField] = n;
        }
      }

      const updated = await ProductsRepo.update(storeId, targetId, allowedUpdates);
      cache.invalidateProducts(storeId);
      cache.del(`product:${storeId}:${targetId}`);

      await AuditRepo.log({
        storeId,
        userId: req.user!._id,
        userName: req.user!.name,
        action: 'UPDATE_PRODUCT',
        details: `Updated product details for "${existing.name}" in store ${storeId}`,
      });

      return res.json({ success: true, product: updated });
    } catch (err: any) {
      return res.status(400).json({ error: err.message || 'Failed to update product.' });
    }
  }
);

const adjustProductStockHandler = async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'Store context is required.' });
    const targetId = req.params.id;
    const { stock } = req.body || {};

    if (stock === undefined) {
      return res.status(400).json({ error: 'Stock number is required.' });
    }

    const parsedStock = Number(stock);
    if (!Number.isFinite(parsedStock) || parsedStock < 0) {
      return res.status(400).json({ error: 'Stock must be a valid non-negative number.' });
    }

    const existing = await ProductsRepo.findById(storeId, targetId);
    if (!existing) {
      return res.status(404).json({ error: 'Product not found in this store.' });
    }

    const updated = await ProductsRepo.adjustStock(storeId, targetId, parsedStock);
    cache.invalidateProducts(storeId);
    cache.del(`product:${storeId}:${targetId}`);

    await AuditRepo.log({
      storeId,
      userId: req.user!._id,
      userName: req.user!.name,
      action: 'UPDATE_STOCK',
      details: `Adjusted stock for "${existing.name}" from ${existing.stock} to ${parsedStock} in store ${storeId}`,
    });

    return res.json({ success: true, product: updated });
  } catch {
    return res.status(500).json({ error: 'Failed to adjust stock.' });
  }
};

posRouter.patch(
  '/products/:id/stock',
  authenticateToken as any,
  requirePermission('products.stock') as any,
  requireActiveSubscription as any,
  adjustProductStockHandler
);

posRouter.post(
  '/products/:id/stock',
  authenticateToken as any,
  requirePermission('products.stock') as any,
  requireActiveSubscription as any,
  adjustProductStockHandler
);

posRouter.delete(
  '/products/:id',
  authenticateToken as any,
  requirePermission('products.delete') as any,
  requireActiveSubscription as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'Store context is required.' });
      const targetId = req.params.id;

      const existing = await ProductsRepo.findById(storeId, targetId);
      if (!existing) {
        return res.status(404).json({ error: 'Product not found in this store.' });
      }

      await ProductsRepo.delete(storeId, targetId);
      cache.invalidateProducts(storeId);
      cache.del(`product:${storeId}:${targetId}`);

      await AuditRepo.log({
        storeId,
        userId: req.user!._id,
        userName: req.user!.name,
        action: 'DELETE_PRODUCT',
        details: `Deleted product "${existing.name}" (SKU: ${existing.sku}) from store ${storeId}`,
      });

      return res.json({ success: true, message: 'Product deleted.' });
    } catch {
      return res.status(500).json({ error: 'Failed to delete product.' });
    }
  }
);

posRouter.get(
  '/sales',
  authenticateToken as any,
  requirePermission('sales.view') as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.json({ sales: [] });
      const sales = await cache.getOrSet(`sales:${storeId}`, () => SalesRepo.getAll(storeId), 30000);
      return res.json({ sales });
    } catch {
      return res.status(500).json({ error: 'Failed to retrieve sales.' });
    }
  }
);

posRouter.get(
  '/sales/:id',
  authenticateToken as any,
  requirePermission('sales.view') as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'Store context is required.' });
      const targetId = req.params.id;
      const sale = await cache.getOrSet(`sale:${storeId}:${targetId}`, () => SalesRepo.findById(storeId, targetId), 60000);
      if (!sale) {
        return res.status(404).json({ error: 'Sale record not found in this store.' });
      }
      return res.json({ sale });
    } catch {
      return res.status(500).json({ error: 'Failed to retrieve sale details.' });
    }
  }
);

posRouter.post(
  '/sales',
  authenticateToken as any,
  requirePermission('pos.checkout') as any,
  requireActiveSubscription as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'Store context is required.' });
      const {
        items,
        subtotal,
        discountType,
        discountValue,
        discountAmount,
        taxAmount,
        total,
        paymentMethod,
        amountReceived,
        changeGiven,
        customerName,
        customerPhone,
      } = req.body || {};

      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'Cart items are required.' });
      }

      for (const it of items) {
        const qty = Number(it?.quantity);
        const unitPrice = Number(it?.unitPrice);
        if (!it?.productId || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0) {
          return res.status(400).json({ error: 'Each cart item must have a valid productId, positive quantity, and non-negative unitPrice.' });
        }
      }

      const parsedSubtotal = Number(subtotal) || 0;
      const parsedDiscountVal = Number(discountValue) || 0;
      const parsedDiscountAmt = Number(discountAmount) || 0;
      const parsedTaxAmt = Number(taxAmount) || 0;
      const parsedTotal = Number(total);

      if (
        !Number.isFinite(parsedTotal) ||
        parsedTotal < 0 ||
        !Number.isFinite(parsedSubtotal) ||
        parsedSubtotal < 0 ||
        !Number.isFinite(parsedDiscountAmt) ||
        parsedDiscountAmt < 0 ||
        !Number.isFinite(parsedTaxAmt) ||
        parsedTaxAmt < 0
      ) {
        return res.status(400).json({ error: 'Sale amounts must be valid non-negative numbers.' });
      }

      const saleStatus = req.body?.status === 'cancelled' ? 'cancelled' : 'completed';

      // Enforce monthly sales limit for completed sales in the store's configured calendar month & timezone
      if (saleStatus === 'completed') {
        const salesLimitCheck = await assertLimitAvailable(storeId, 'monthlySales');
        if (!salesLimitCheck.allowed) {
          return res.status(403).json({
            error: salesLimitCheck.message,
            code: 'PLAN_LIMIT_REACHED',
            resource: 'monthlySales',
            limit: salesLimitCheck.limit,
            current: salesLimitCheck.used,
            remaining: salesLimitCheck.remaining,
            plan: salesLimitCheck.planName,
            upgradeRequired: salesLimitCheck.planId === 'plan_free',
          });
        }

        // If Due sale would create a brand new customer, enforce customer limit BEFORE decrementing stock
        const isDigital = paymentMethod === 'bKash' || paymentMethod === 'Nagad' || paymentMethod === 'Card';
        const dueAmount =
          paymentMethod === 'Due'
            ? parsedTotal
            : isDigital
            ? 0
            : typeof amountReceived === 'number' && Number(amountReceived) < parsedTotal
            ? parsedTotal - Number(amountReceived)
            : 0;
        if (dueAmount > 0 && (customerPhone || customerName)) {
          const cleanPhone = (customerPhone || '').trim();
          const existingCust = cleanPhone ? await CustomersRepo.findByPhone(storeId, cleanPhone) : null;
          if (!existingCust) {
            const custLimitCheck = await assertLimitAvailable(storeId, 'customers');
            if (!custLimitCheck.allowed) {
              return res.status(403).json({
                error: custLimitCheck.message,
                code: 'PLAN_LIMIT_REACHED',
                resource: 'customers',
                limit: custLimitCheck.limit,
                current: custLimitCheck.used,
                remaining: custLimitCheck.remaining,
                plan: custLimitCheck.planName,
                upgradeRequired: custLimitCheck.planId === 'plan_free',
              });
            }
          }
        }
      }

      const invoiceNo = await SalesRepo.generateNextInvoiceNo(storeId);

      const newSale = await SalesRepo.create({
        storeId,
        invoiceNo,
        createdAt: new Date().toISOString(),
        items,
        subtotal: parsedSubtotal,
        discountType: discountType || 'flat',
        discountValue: parsedDiscountVal,
        discountAmount: parsedDiscountAmt,
        taxAmount: parsedTaxAmt,
        total: parsedTotal,
        paymentMethod: paymentMethod || 'Cash',
        amountReceived: amountReceived !== undefined ? Number(amountReceived) : undefined,
        changeGiven: changeGiven !== undefined ? Number(changeGiven) : undefined,
        cashierId: req.user!._id,
        cashierName: req.user!.name,
        customerName,
        customerPhone,
        status: saleStatus,
      });

      cache.invalidateSales(storeId);
      cache.invalidateProducts(storeId);

      await AuditRepo.log({
        storeId,
        userId: req.user!._id,
        userName: req.user!.name,
        action: saleStatus === 'cancelled' ? 'CANCEL_SALE' : 'COMPLETE_SALE',
        details: `${saleStatus === 'cancelled' ? 'Recorded cancelled sale' : 'Completed sale'} invoice #${invoiceNo} for amount ৳ ${parsedTotal} in store ${storeId}`,
      });

      return res.status(201).json({ success: true, sale: newSale });
    } catch (err) {
      console.error('POS Checkout error:', err);
      return res.status(400).json({ error: (err as Error).message });
    }
  }
);

// POST /api/sales/sync-offline - Bulk sync offline queued sales (idempotent by offlineId)
posRouter.post(
  '/sales/sync-offline',
  authenticateToken as any,
  requirePermission('pos.checkout') as any,
  requireActiveSubscription as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'Store context is required.' });
      const { sales } = req.body;

      if (!Array.isArray(sales) || sales.length === 0) {
        return res.json({ success: true, syncedIds: [], count: 0, blocked: [] });
      }

      const syncedIds: string[] = [];
      const blockedErrors: Array<{ offlineId?: string; invoiceNo?: string; error: string; code?: string }> = [];

      for (const item of sales) {
        try {
          if (item.storeId && item.storeId !== storeId) {
            blockedErrors.push({
              offlineId: item.offlineId,
              invoiceNo: item.invoiceNo,
              code: 'STORE_MISMATCH',
              error: 'এই অফলাইন বিক্রয়টি ভিন্ন দোকানের অ্যাকাউন্টের সাথে যুক্ত।',
            });
            continue;
          }

          // Idempotency check: prevent duplicate sales/stock/due if sync is retried after partial network failure
          const alreadySynced = await SalesRepo.findByOfflineId(storeId, item.offlineId, item.invoiceNo);
          if (alreadySynced) {
            if (item.offlineId) {
              syncedIds.push(item.offlineId);
            }
            continue;
          }

          if (!Array.isArray(item.items) || item.items.length === 0) {
            blockedErrors.push({
              offlineId: item.offlineId,
              invoiceNo: item.invoiceNo,
              code: 'INVALID_PAYLOAD',
              error: 'অফলাইন বিক্রয়ে কোনো পণ্যের তালিকা নেই।',
            });
            continue;
          }

          const saleDate = item.createdAt || new Date().toISOString();
          const salesLimitCheck = await assertLimitAvailable(storeId, 'monthlySales', saleDate);
          if (!salesLimitCheck.allowed) {
            blockedErrors.push({
              offlineId: item.offlineId,
              invoiceNo: item.invoiceNo,
              code: 'PLAN_LIMIT_REACHED',
              error: salesLimitCheck.message || 'Monthly sales limit reached.',
            });
            continue;
          }

          // If Due sale would create a brand new customer, enforce customer limit
          const isDigital = item.paymentMethod === 'bKash' || item.paymentMethod === 'Nagad' || item.paymentMethod === 'Card';
          const totalNum = Number(item.total) || 0;
          const dueAmount =
            item.paymentMethod === 'Due'
              ? totalNum
              : isDigital
              ? 0
              : item.amountReceived !== undefined && Number(item.amountReceived) < totalNum
              ? totalNum - Number(item.amountReceived)
              : 0;

          if (dueAmount > 0 && (item.customerPhone || item.customerName)) {
            const cleanPhone = (item.customerPhone || '').trim();
            const existingCust = cleanPhone ? await CustomersRepo.findByPhone(storeId, cleanPhone) : null;
            if (!existingCust) {
              const custLimitCheck = await assertLimitAvailable(storeId, 'customers');
              if (!custLimitCheck.allowed) {
                blockedErrors.push({
                  offlineId: item.offlineId,
                  invoiceNo: item.invoiceNo,
                  code: 'PLAN_LIMIT_REACHED',
                  error: custLimitCheck.message || 'Customer limit reached.',
                });
                continue;
              }
            }
          }

          const invoiceNo = item.invoiceNo || (await SalesRepo.generateNextInvoiceNo(storeId));

          await SalesRepo.create({
            storeId,
            offlineId: item.offlineId,
            invoiceNo,
            createdAt: saleDate,
            items: item.items || [],
            subtotal: Number(item.subtotal) || 0,
            discountType: item.discountType || 'flat',
            discountValue: Number(item.discountValue) || 0,
            discountAmount: Number(item.discountAmount) || 0,
            taxAmount: Number(item.taxAmount) || 0,
            total: totalNum,
            paymentMethod: item.paymentMethod || 'Cash',
            amountReceived: item.amountReceived !== undefined ? Number(item.amountReceived) : undefined,
            changeGiven: item.changeGiven !== undefined ? Number(item.changeGiven) : undefined,
            cashierId: item.cashierId || req.user!._id,
            cashierName: item.cashierName || req.user!.name,
            customerName: item.customerName,
            customerPhone: item.customerPhone,
            status: 'completed',
          });

          if (item.offlineId) {
            syncedIds.push(item.offlineId);
          }
        } catch (itemErr: any) {
          console.error('[OfflineSync] Error processing item:', itemErr);
          blockedErrors.push({
            offlineId: item.offlineId,
            invoiceNo: item.invoiceNo,
            code: itemErr?.message?.toLowerCase().includes('stock') ? 'INSUFFICIENT_STOCK' : 'SYNC_ERROR',
            error: itemErr?.message || 'Sync error',
          });
        }
      }

      if (syncedIds.length > 0) {
        cache.invalidateSales(storeId);
        cache.invalidateProducts(storeId);
        cache.invalidateCustomers(storeId);

        await AuditRepo.log({
          storeId,
          userId: req.user!._id,
          userName: req.user!.name,
          action: 'OFFLINE_SALES_SYNCED',
          details: `Synchronized ${syncedIds.length} offline sale(s) to cloud database for store ${storeId}`,
        });

        try {
          emitToStore(storeId, 'SALES_SYNCED', { count: syncedIds.length, storeId });
        } catch {}
      }

      return res.json({
        success: true,
        syncedIds,
        count: syncedIds.length,
        blocked: blockedErrors,
      });
    } catch (err: any) {
      console.error('[OfflineSync] Error:', err);
      return res.status(500).json({ error: err.message || 'Failed to sync offline sales.' });
    }
  }
);

// POST /api/offline/sync-operations - Sync queued offline inventory, category, customer, payment, due, stock, store, and profile mutations
posRouter.post(
  '/offline/sync-operations',
  authenticateToken as any,
  requireActiveSubscription as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) {
        return res.status(400).json({ error: 'Store context is required.' });
      }
      const { operations } = req.body;
      if (!Array.isArray(operations) || operations.length === 0) {
        return res.json({ success: true, syncedIds: [], count: 0, idMappings: {}, blocked: [] });
      }

      const syncedIds: string[] = [];
      const blocked: Array<{ opId?: string; type?: string; error: string; code?: string }> = [];
      const idMappings: Record<string, string> = {};

      const role = req.user!.role;
      const perms = req.user!.permissions || [];
      const isElevated = role === 'SuperAdmin' || role === 'Admin' || role === 'Owner';
      const hasStockPerm = isElevated || perms.includes('products.stock');
      const hasProductCreatePerm = isElevated || perms.includes('products.create');
      const hasProductEditPerm = isElevated || perms.includes('products.edit');
      const hasProductDeletePerm = isElevated || perms.includes('products.delete');
      const hasCategoryPerm = isElevated || role === 'Manager';
      const canEditStore = isElevated;

      for (const op of operations) {
        const opId = op?.opId;
        const type = op?.type;
        const payload = op?.payload || {};

        try {
          if (op?.storeId && op.storeId !== storeId) {
            blocked.push({
              opId,
              type,
              code: 'STORE_MISMATCH',
              error: 'অন্য দোকানের অফলাইন অপারেশন এই দোকানে সিঙ্ক করা যাবে না।',
            });
            continue;
          }

          if (type === 'category_create') {
            if (!hasCategoryPerm) {
              blocked.push({
                opId,
                type,
                code: 'FORBIDDEN',
                error: 'ক্যাটাগরি তৈরি করার অনুমতি নেই।',
              });
              continue;
            }
            const catName = String(payload.name || '').trim();
            if (catName) {
              await CategoriesRepo.create(storeId, catName);
              cache.invalidateCategories(storeId);
            }
            if (opId) syncedIds.push(opId);
          } else if (type === 'category_delete') {
            if (!hasCategoryPerm) {
              blocked.push({
                opId,
                type,
                code: 'FORBIDDEN',
                error: 'ক্যাটাগরি ডিলিট করার অনুমতি নেই।',
              });
              continue;
            }
            const catName = String(payload.name || '').trim();
            if (catName) {
              await CategoriesRepo.delete(storeId, catName);
              const storeProducts = await ProductsRepo.getAll(storeId);
              for (const p of storeProducts) {
                if (p.category.toLowerCase() === catName.toLowerCase()) {
                  await ProductsRepo.update(storeId, p._id, { category: 'Grocery' });
                }
              }
              cache.invalidateCategories(storeId);
              cache.invalidateProducts(storeId);
            }
            if (opId) syncedIds.push(opId);
          } else if (type === 'product_create') {
            if (!hasProductCreatePerm) {
              blocked.push({
                opId,
                type,
                code: 'FORBIDDEN',
                error: 'নতুন পণ্য যোগ করার অনুমতি নেই।',
              });
              continue;
            }
            const prodData = payload.product || payload;
            const cleanName = String(prodData.name || '').trim();
            const parsedPrice = Number(prodData.price);
            if (!cleanName || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
              blocked.push({
                opId,
                type,
                code: 'INVALID_PAYLOAD',
                error: 'পণ্যের নাম ও বিক্রয় মূল্য সঠিক নয়।',
              });
              continue;
            }

            const skuStr = String(prodData.sku || '').trim();
            const barcodeStr = String(prodData.barcode || '').trim();
            const existingAll = await ProductsRepo.getAll(storeId);
            const idempotentMatch = existingAll.find(
              (p) =>
                (barcodeStr && p.barcode && p.barcode.trim().toLowerCase() === barcodeStr.toLowerCase()) ||
                (skuStr && p.sku && p.sku.trim().toLowerCase() === skuStr.toLowerCase())
            );
            if (idempotentMatch) {
              if (payload.tempProductId && String(payload.tempProductId) !== idempotentMatch._id) {
                idMappings[String(payload.tempProductId)] = idempotentMatch._id;
              }
              if (opId) syncedIds.push(opId);
              continue;
            }

            const limitCheck = await assertLimitAvailable(storeId, 'products');
            if (!limitCheck.allowed) {
              blocked.push({
                opId,
                type,
                code: 'PLAN_LIMIT_REACHED',
                error: limitCheck.message || 'Product limit reached.',
              });
              continue;
            }

            const parsedCost = Math.max(0, Number(prodData.costPrice) || 0);
            const parsedStock = Math.max(0, Number(prodData.stock) || 0);
            const parsedLow = Math.max(0, Number(prodData.lowStockThreshold ?? 5) || 5);

            const rawStoreType = String(prodData.storeType || 'grocery').trim();
            const safeStoreType: 'all' | 'electronics' | 'fashion' | 'grocery' =
              rawStoreType === 'electronics' || rawStoreType === 'fashion' || rawStoreType === 'grocery' || rawStoreType === 'all'
                ? rawStoreType
                : 'grocery';

            const created = await ProductsRepo.create({
              storeId,
              name: cleanName,
              sku: skuStr || `SKU-${Date.now().toString().slice(-4)}`,
              barcode: barcodeStr || Date.now().toString().slice(-8),
              category: String(prodData.category || 'Grocery').trim() || 'Grocery',
              storeType: safeStoreType,
              costPrice: parsedCost,
              price: parsedPrice,
              stock: parsedStock,
              lowStockThreshold: parsedLow,
              unit: String(prodData.unit || 'Pcs'),
              iconType: String(prodData.iconType || 'box'),
              color: String(prodData.color || '#3B82F6'),
              isArchived: false,
            });
            if (payload.tempProductId) {
              idMappings[String(payload.tempProductId)] = created._id;
            }
            cache.invalidateProducts(storeId);
            if (opId) syncedIds.push(opId);
          } else if (type === 'product_update') {
            if (!hasProductEditPerm) {
              blocked.push({
                opId,
                type,
                code: 'FORBIDDEN',
                error: 'পণ্য সম্পাদনার অনুমতি নেই।',
              });
              continue;
            }
            const rawId = String(payload.productId || '');
            const targetId = idMappings[rawId] || rawId;
            const existing = await ProductsRepo.findById(storeId, targetId);
            if (!existing) {
              blocked.push({
                opId,
                type,
                code: 'PRODUCT_NOT_FOUND',
                error: 'আপডেটের জন্য পণ্যটি সার্ভারে পাওয়া যায়নি।',
              });
              continue;
            }
            const upd = payload.updates || {};
            const allowedUpdates: Record<string, any> = {};
            if (typeof upd.name === 'string' && upd.name.trim()) allowedUpdates.name = upd.name.trim();
            if (typeof upd.sku === 'string') allowedUpdates.sku = upd.sku.trim();
            if (typeof upd.barcode === 'string') allowedUpdates.barcode = upd.barcode.trim();
            if (typeof upd.category === 'string' && upd.category.trim()) allowedUpdates.category = upd.category.trim();
            if (
              upd.storeType === 'all' ||
              upd.storeType === 'electronics' ||
              upd.storeType === 'fashion' ||
              upd.storeType === 'grocery'
            ) {
              allowedUpdates.storeType = upd.storeType;
            }
            if (typeof upd.unit === 'string' && upd.unit.trim()) allowedUpdates.unit = upd.unit.trim();
            if (typeof upd.iconType === 'string' && upd.iconType.trim()) allowedUpdates.iconType = upd.iconType.trim();
            if (typeof upd.color === 'string' && upd.color.trim()) allowedUpdates.color = upd.color.trim();
            for (const numField of ['price', 'costPrice', 'stock', 'lowStockThreshold'] as const) {
              if (upd[numField] !== undefined) {
                const n = Number(upd[numField]);
                if (Number.isFinite(n) && n >= 0) allowedUpdates[numField] = n;
              }
            }
            if (Object.keys(allowedUpdates).length > 0) {
              await ProductsRepo.update(storeId, targetId, allowedUpdates);
              cache.invalidateProducts(storeId);
              cache.del(`product:${storeId}:${targetId}`);
            }
            if (opId) syncedIds.push(opId);
          } else if (type === 'product_delete') {
            if (!hasProductDeletePerm) {
              blocked.push({
                opId,
                type,
                code: 'FORBIDDEN',
                error: 'পণ্য ডিলিট করার অনুমতি নেই।',
              });
              continue;
            }
            const rawId = String(payload.productId || '');
            const targetId = idMappings[rawId] || rawId;
            await ProductsRepo.delete(storeId, targetId);
            cache.invalidateProducts(storeId);
            if (opId) syncedIds.push(opId);
          } else if (type === 'customer_create') {
            const cleanPhone = String(payload.phone || '').trim();
            const cleanName = String(payload.name || '').trim();
            if (!cleanName) {
              blocked.push({
                opId,
                type,
                code: 'INVALID_PAYLOAD',
                error: 'কাস্টমারের নাম খালি থাকায় সিঙ্ক করা যায়নি।',
              });
              continue;
            }
            const alreadyApplied = opId ? await CustomersRepo.hasOfflineOp(storeId, opId) : false;
            const existing = cleanPhone ? await CustomersRepo.findByPhone(storeId, cleanPhone) : null;
            if (!existing && !alreadyApplied) {
              const limitCheck = await assertLimitAvailable(storeId, 'customers');
              if (!limitCheck.allowed) {
                blocked.push({
                  opId,
                  type,
                  code: 'PLAN_LIMIT_REACHED',
                  error: limitCheck.message || 'Customer limit reached.',
                });
                continue;
              }
            }
            let savedCust = existing;
            if (alreadyApplied && !savedCust) {
              const allCusts = await CustomersRepo.getAll(storeId);
              savedCust =
                allCusts.find((c) => c.offlineOpId === opId || (c.transactions || []).some((t) => t.offlineOpId === opId)) ||
                null;
            }
            if (!alreadyApplied) {
              savedCust = await CustomersRepo.createOrUpdate(storeId, {
                name: cleanName,
                phone: cleanPhone,
                address: payload.address ? String(payload.address).trim() : undefined,
                initialDue: existing ? 0 : Math.max(0, Number(payload.initialDue) || 0),
                offlineOpId: opId,
              });
            }
            if (savedCust && payload.tempCustomerId) {
              idMappings[String(payload.tempCustomerId)] = savedCust._id;
            }
            if (opId) syncedIds.push(opId);
          } else if (type === 'customer_payment') {
            const alreadyApplied = opId ? await CustomersRepo.hasOfflineOp(storeId, opId) : false;
            if (alreadyApplied) {
              if (opId) syncedIds.push(opId);
              continue;
            }
            const payAmount = Number(payload.amount);
            if (!Number.isFinite(payAmount) || payAmount <= 0) {
              blocked.push({
                opId,
                type,
                code: 'INVALID_PAYLOAD',
                error: 'পেমেন্টের পরিমাণ সঠিক নয়।',
              });
              continue;
            }
            const rawCustId = payload.customerId ? String(payload.customerId) : '';
            const mappedCustId = idMappings[rawCustId] || rawCustId;
            let targetCustomer =
              mappedCustId && !mappedCustId.startsWith('cust_off_')
                ? await CustomersRepo.findById(storeId, mappedCustId)
                : null;
            if (!targetCustomer && payload.customerPhone) {
              targetCustomer = await CustomersRepo.findByPhone(storeId, String(payload.customerPhone));
            }
            if (!targetCustomer && payload.customerName) {
              const allCusts = await CustomersRepo.getAll(storeId);
              targetCustomer =
                allCusts.find((c) => c.name.toLowerCase() === String(payload.customerName).trim().toLowerCase()) || null;
            }
            if (!targetCustomer) {
              blocked.push({
                opId,
                type,
                code: 'CUSTOMER_NOT_FOUND',
                error: `কাস্টমার "${payload.customerName || payload.customerPhone || ''}" খুঁজে পাওয়া যায়নি।`,
              });
              continue;
            }
            await CustomersRepo.addPaymentTransaction(storeId, targetCustomer._id, {
              amount: payAmount,
              paymentMethod: payload.paymentMethod || 'Cash',
              note: payload.note,
              receivedBy: payload.receivedBy || req.user?.name || 'Staff',
              offlineOpId: opId,
            });
            if (opId) syncedIds.push(opId);
          } else if (type === 'customer_due') {
            const alreadyApplied = opId ? await CustomersRepo.hasOfflineOp(storeId, opId) : false;
            if (alreadyApplied) {
              if (opId) syncedIds.push(opId);
              continue;
            }
            const dueAmount = Number(payload.amount);
            if (!Number.isFinite(dueAmount) || dueAmount <= 0) {
              blocked.push({
                opId,
                type,
                code: 'INVALID_PAYLOAD',
                error: 'বকেয়ার পরিমাণ সঠিক নয়।',
              });
              continue;
            }
            const rawCustId = payload.customerId ? String(payload.customerId) : '';
            const mappedCustId = idMappings[rawCustId] || rawCustId;
            let targetCustomer =
              mappedCustId && !mappedCustId.startsWith('cust_off_')
                ? await CustomersRepo.findById(storeId, mappedCustId)
                : null;
            if (!targetCustomer && payload.customerPhone) {
              targetCustomer = await CustomersRepo.findByPhone(storeId, String(payload.customerPhone));
            }
            if (!targetCustomer && !payload.customerName) {
              blocked.push({
                opId,
                type,
                code: 'CUSTOMER_NOT_FOUND',
                error: 'বাকি যোগ করার জন্য কাস্টমার পাওয়া যায়নি।',
              });
              continue;
            }
            if (!targetCustomer && rawCustId.startsWith('cust_off_') && !idMappings[rawCustId] && !payload.customerPhone) {
              blocked.push({
                opId,
                type,
                code: 'CUSTOMER_NOT_FOUND',
                error: 'নতুন অফলাইন কাস্টমারটি আগে সিঙ্ক হয়নি।',
              });
              continue;
            }
            await CustomersRepo.addDueTransaction(storeId, {
              customerName: targetCustomer?.name || String(payload.customerName || 'Customer'),
              customerPhone: targetCustomer?.phone || String(payload.customerPhone || ''),
              amount: dueAmount,
              note: payload.note || 'ম্যানুয়াল বকেয়া যোগ (অফলাইন)',
              date: op?.createdAt,
              offlineOpId: opId,
            });
            if (opId) syncedIds.push(opId);
          } else if (type === 'customer_delete') {
            const rawCustId = payload.customerId ? String(payload.customerId) : '';
            const mappedCustId = idMappings[rawCustId] || rawCustId;
            let targetCustomer =
              mappedCustId && !mappedCustId.startsWith('cust_off_')
                ? await CustomersRepo.findById(storeId, mappedCustId)
                : null;
            if (!targetCustomer && payload.customerPhone) {
              targetCustomer = await CustomersRepo.findByPhone(storeId, String(payload.customerPhone));
            }
            if (targetCustomer) {
              await CustomersRepo.delete(storeId, targetCustomer._id);
            }
            if (opId) syncedIds.push(opId);
          } else if (type === 'stock_adjust') {
            if (!hasStockPerm) {
              blocked.push({
                opId,
                type,
                code: 'FORBIDDEN',
                error: 'স্টক পরিবর্তনের অনুমতি নেই।',
              });
              continue;
            }
            const nextStock = Number(payload.stock);
            if (!Number.isFinite(nextStock) || nextStock < 0) {
              blocked.push({
                opId,
                type,
                code: 'INVALID_PAYLOAD',
                error: 'স্টকের পরিমাণ সঠিক নয়।',
              });
              continue;
            }
            const rawProdId = String(payload.productId || '');
            const targetProdId = idMappings[rawProdId] || rawProdId;
            const updated = await ProductsRepo.adjustStock(storeId, targetProdId, nextStock);
            if (!updated) {
              blocked.push({
                opId,
                type,
                code: 'PRODUCT_NOT_FOUND',
                error: 'স্টক আপডেটের জন্য পণ্যটি সার্ভারে পাওয়া যায়নি।',
              });
              continue;
            }
            cache.invalidateProducts(storeId);
            if (opId) syncedIds.push(opId);
          } else if (type === 'store_update') {
            if (!canEditStore) {
              blocked.push({
                opId,
                type,
                code: 'FORBIDDEN',
                error: 'দোকানের সেটিংস পরিবর্তনের অনুমতি নেই।',
              });
              continue;
            }
            const allowedUpdates: Record<string, any> = {};
            const upd = payload.updates || {};
            if (typeof upd.name === 'string' && upd.name.trim()) allowedUpdates.name = upd.name.trim().slice(0, 120);
            if (typeof upd.branch === 'string') allowedUpdates.branch = upd.branch.trim().slice(0, 120);
            if (typeof upd.tagline === 'string') allowedUpdates.tagline = upd.tagline.trim().slice(0, 200);
            if (typeof upd.address === 'string') allowedUpdates.address = upd.address.trim().slice(0, 300);
            if (typeof upd.currency === 'string' && upd.currency.trim()) allowedUpdates.currency = upd.currency.trim().slice(0, 10);
            if (typeof upd.timezone === 'string' && upd.timezone.trim()) allowedUpdates.timezone = validateTimezone(upd.timezone);
            if (upd.taxRate !== undefined && !isNaN(Number(upd.taxRate))) {
              allowedUpdates.taxRate = Math.max(0, Math.min(100, Number(upd.taxRate)));
            }
            if (typeof upd.receiptFooter === 'string') allowedUpdates.receiptFooter = upd.receiptFooter.slice(0, 300);
            if (upd.printerSize === '80mm' || upd.printerSize === '58mm' || upd.printerSize === 'A4') {
              allowedUpdates.printerSize = upd.printerSize;
            }
            if (typeof upd.storeType === 'string' && upd.storeType.trim()) {
              allowedUpdates.storeType = upd.storeType.trim().slice(0, 40);
            }
            if (Object.keys(allowedUpdates).length > 0) {
              await StoreRepo.updateStore(storeId, allowedUpdates);
              cache.invalidateStores(storeId);
            }
            if (opId) syncedIds.push(opId);
          } else if (type === 'profile_update') {
            const upd = payload.updates || {};
            const existingUser = await UsersRepo.findById(req.user!._id);
            if (existingUser) {
              const userUpdates: Record<string, any> = {};
              if (typeof upd.name === 'string' && upd.name.trim()) userUpdates.name = upd.name.trim();
              if (typeof upd.email === 'string') userUpdates.email = upd.email.trim().toLowerCase();
              if (upd.altPhone !== undefined) userUpdates.altPhone = String(upd.altPhone).trim();
              if (upd.nid !== undefined) userUpdates.nid = String(upd.nid).trim();
              if (upd.address !== undefined) userUpdates.address = String(upd.address).trim();
              if (upd.extraInfo !== undefined) userUpdates.extraInfo = String(upd.extraInfo).trim();
              if (Object.keys(userUpdates).length > 0) {
                await UsersRepo.update(existingUser.storeId || storeId, existingUser._id, userUpdates);
              }
            }
            if (opId) syncedIds.push(opId);
          } else {
            blocked.push({
              opId,
              type,
              code: 'UNKNOWN_OPERATION',
              error: `অজানা অফলাইন অপারেশন (${String(type || 'unknown')})।`,
            });
          }
        } catch (opErr: any) {
          console.error('[OfflineOpsSync] Error processing op:', opErr);
          blocked.push({
            opId,
            type,
            code: 'SYNC_ERROR',
            error: opErr?.message || 'Operation sync failed.',
          });
        }
      }

      if (syncedIds.length > 0) {
        cache.invalidateCustomers(storeId);
        cache.invalidateProducts(storeId);
        cache.invalidateCategories(storeId);
        cache.invalidateStores(storeId);
        cache.invalidateUsers(storeId);
      }

      return res.json({
        success: true,
        syncedIds,
        count: syncedIds.length,
        idMappings,
        blocked,
      });
    } catch (err: any) {
      console.error('[OfflineOpsSync] Error:', err);
      return res.status(500).json({ error: err.message || 'Failed to sync offline operations.' });
    }
  }
);

posRouter.post(
  '/sales/:id/refund',
  authenticateToken as any,
  requirePermission('sales.refund') as any,
  requireActiveSubscription as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'Store context is required.' });
      const targetId = req.params.id;
      const sale = await SalesRepo.findById(storeId, targetId);
      if (!sale) {
        return res.status(404).json({ error: 'Sale record not found in this store.' });
      }
      if (sale.status === 'refunded') {
        return res.status(400).json({ error: 'This sale has already been refunded.' });
      }
      if (sale.status === 'cancelled') {
        return res.status(400).json({ error: 'Cancelled sales cannot be refunded.' });
      }

      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : undefined;
      const refunded = await SalesRepo.refund(storeId, targetId, {
        cashierName: req.user!.name,
        note,
      });
      cache.invalidateSales(storeId);
      cache.invalidateProducts(storeId);
      cache.invalidateCustomers(storeId);
      cache.del(`analytics:summary:${storeId}`);

      await AuditRepo.log({
        storeId,
        userId: req.user!._id,
        userName: req.user!.name,
        action: 'REFUND_SALE',
        details: `Processed full refund for invoice #${sale.invoiceNo} (Amount ৳ ${sale.total}) in store ${storeId}`,
      });

      return res.json({ success: true, sale: refunded });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to process refund.' });
    }
  }
);

posRouter.post(
  '/sales/:id/partial-refund',
  authenticateToken as any,
  requirePermission('sales.refund') as any,
  requireActiveSubscription as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'Store context is required.' });
      const targetId = req.params.id;
      const sale = await SalesRepo.findById(storeId, targetId);
      if (!sale) {
        return res.status(404).json({ error: 'Sale record not found in this store.' });
      }
      if (sale.status === 'refunded' || sale.status === 'cancelled') {
        return res.status(400).json({ error: 'This sale is already refunded or cancelled.' });
      }

      const rawItems = Array.isArray(req.body?.returnedItems) ? req.body.returnedItems : [];
      const returnedItems = rawItems
        .map((it: any) => ({
          productId: String(it?.productId || '').trim(),
          quantity: Number(it?.quantity),
        }))
        .filter((it: { productId: string; quantity: number }) => it.productId && Number.isInteger(it.quantity) && it.quantity > 0);

      if (returnedItems.length === 0) {
        return res.status(400).json({ error: 'Please select at least 1 valid item quantity to refund.' });
      }

      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : undefined;
      const result = await SalesRepo.partialRefund(storeId, targetId, {
        returnedItems,
        cashierName: req.user!.name,
        note,
      });

      cache.invalidateSales(storeId);
      cache.invalidateProducts(storeId);
      cache.invalidateCustomers(storeId);
      cache.del(`analytics:summary:${storeId}`);

      await AuditRepo.log({
        storeId,
        userId: req.user!._id,
        userName: req.user!.name,
        action: 'PARTIAL_REFUND_SALE',
        details: `Processed partial refund for invoice #${sale.invoiceNo} (Refunded ৳ ${result.record.returnAmount}) in store ${storeId}`,
      });

      return res.json({ success: true, sale: result.sale, record: result.record });
    } catch (err: any) {
      const msg = err?.message || 'Failed to process partial refund.';
      const status = msg.includes('not found') ? 404 : msg.includes('exceeds') || msg.includes('Select') || msg.includes('already') ? 400 : 500;
      return res.status(status).json({ error: msg });
    }
  }
);

posRouter.post(
  '/sales/:id/exchange',
  authenticateToken as any,
  requirePermission('sales.refund') as any,
  requireActiveSubscription as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'Store context is required.' });
      const targetId = req.params.id;
      const sale = await SalesRepo.findById(storeId, targetId);
      if (!sale) {
        return res.status(404).json({ error: 'Sale record not found in this store.' });
      }
      if (sale.status === 'refunded' || sale.status === 'cancelled') {
        return res.status(400).json({ error: 'This sale is already refunded or cancelled.' });
      }

      const rawReturned = Array.isArray(req.body?.returnedItems) ? req.body.returnedItems : [];
      const returnedItems = rawReturned
        .map((it: any) => ({
          productId: String(it?.productId || '').trim(),
          quantity: Number(it?.quantity),
        }))
        .filter((it: { productId: string; quantity: number }) => it.productId && Number.isInteger(it.quantity) && it.quantity > 0);

      const rawExchange = Array.isArray(req.body?.exchangeItems) ? req.body.exchangeItems : [];
      const exchangeItems = rawExchange
        .map((it: any) => ({
          productId: String(it?.productId || '').trim(),
          quantity: Number(it?.quantity),
        }))
        .filter((it: { productId: string; quantity: number }) => it.productId && Number.isInteger(it.quantity) && it.quantity > 0);

      if (returnedItems.length === 0) {
        return res.status(400).json({ error: 'Please select at least 1 returned item for exchange.' });
      }
      if (exchangeItems.length === 0) {
        return res.status(400).json({ error: 'Please select at least 1 replacement product for exchange.' });
      }

      const allowedMethods = ['Cash', 'bKash', 'Nagad', 'Card', 'Due'] as const;
      const requestedMethod = String(req.body?.settlementMethod || '').trim();
      const settlementMethod = (allowedMethods as readonly string[]).includes(requestedMethod)
        ? (requestedMethod as 'Cash' | 'bKash' | 'Nagad' | 'Card' | 'Due')
        : undefined;

      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : undefined;
      const result = await SalesRepo.exchange(storeId, targetId, {
        returnedItems,
        exchangeItems,
        settlementMethod,
        cashierId: req.user!._id,
        cashierName: req.user!.name,
        note,
      });

      cache.invalidateSales(storeId);
      cache.invalidateProducts(storeId);
      cache.invalidateCustomers(storeId);
      cache.del(`analytics:summary:${storeId}`);

      await AuditRepo.log({
        storeId,
        userId: req.user!._id,
        userName: req.user!.name,
        action: 'EXCHANGE_SALE',
        details: `Processed product exchange from invoice #${sale.invoiceNo} to #${result.exchangeSale.invoiceNo} (Return ৳ ${result.record.returnAmount}, New ৳ ${result.exchangeSale.total}) in store ${storeId}`,
      });

      return res.json({
        success: true,
        originalSale: result.originalSale,
        exchangeSale: result.exchangeSale,
        record: result.record,
      });
    } catch (err: any) {
      const msg = err?.message || 'Failed to process product exchange.';
      const status =
        msg.includes('not found')
          ? 404
          : msg.includes('Insufficient stock') || msg.includes('exceeds') || msg.includes('Select') || msg.includes('already')
          ? 400
          : 500;
      return res.status(status).json({ error: msg });
    }
  }
);

posRouter.post(
  '/sales/:id/cancel',
  authenticateToken as any,
  requirePermission('sales.refund') as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'Store context is required.' });
      const targetId = req.params.id;
      const sale = await SalesRepo.findById(storeId, targetId);
      if (!sale) {
        return res.status(404).json({ error: 'Sale record not found in this store.' });
      }
      if (sale.status === 'cancelled') {
        return res.status(400).json({ error: 'This sale is already cancelled.' });
      }
      if (sale.status === 'refunded') {
        return res.status(400).json({ error: 'Fully refunded sales cannot be cancelled.' });
      }

      const cancelled = await SalesRepo.cancel(storeId, targetId);
      if (!cancelled) {
        return res.status(400).json({ error: 'Failed to cancel sale.' });
      }

      cache.invalidateSales(storeId);
      cache.invalidateProducts(storeId);
      cache.invalidateCustomers(storeId);
      cache.del(`analytics:summary:${storeId}`);

      await AuditRepo.log({
        storeId,
        userId: req.user!._id,
        userName: req.user!.name,
        action: 'CANCEL_SALE',
        details: `Cancelled sale invoice #${sale.invoiceNo} (Amount ৳ ${sale.total}) in store ${storeId}`,
      });

      return res.json({ success: true, sale: cancelled });
    } catch {
      return res.status(500).json({ error: 'Failed to cancel sale.' });
    }
  }
);

// Support Ticket Routes for Store Owner
posRouter.get(
  '/support',
  authenticateToken as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) {
        return res.json({ success: true, tickets: [], prioritySupport: false });
      }
      const [tickets, featureAccess] = await Promise.all([
        SupportRepo.getAll({ storeId }),
        checkFeatureAccess(storeId, 'priority_support'),
      ]);
      return res.json({
        success: true,
        tickets,
        prioritySupport: featureAccess.allowed,
        planName: featureAccess.planName,
      });
    } catch {
      return res.status(500).json({ error: 'Failed to retrieve support tickets.' });
    }
  }
);

posRouter.post(
  '/support',
  authenticateToken as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) {
        return res.status(400).json({ error: 'Store context is required.' });
      }
      const { subject, message, category, priority, phone } = req.body;
      if (!subject || !message) {
        return res.status(400).json({ error: 'Subject and message are required.' });
      }

      const [store, priorityAccess] = await Promise.all([
        StoreRepo.getStore(storeId),
        checkFeatureAccess(storeId, 'priority_support'),
      ]);
      const ownerName = req.user!.name || store?.name || 'Store Owner';
      const ownerEmail = req.user!.email || (phone ? `${phone}@client.pos` : 'owner@store.pos');

      const effectivePriority: 'high' | 'medium' | 'low' = priorityAccess.allowed
        ? 'high'
        : priority === 'medium'
        ? 'medium'
        : 'low';

      const created = await SupportRepo.create(
        {
          storeId,
          storeName: store?.name || 'My Store',
          ownerName,
          ownerEmail,
          subject: `${priorityAccess.allowed ? '[PRIORITY] ' : ''}${category ? `[${category}] ` : ''}${subject}`,
          priority: effectivePriority,
          status: 'open',
        },
        phone ? `${message}\n\n(Contact Phone: ${phone})` : message
      );

      cache.invalidateSupport();
      emitTicketUpdated(created._id, created);
      emitToAdmin('ticket:created', created);

      return res.status(201).json({
        success: true,
        ticket: created,
        prioritySupport: priorityAccess.allowed,
      });
    } catch {
      return res.status(500).json({ error: 'Failed to create support ticket.' });
    }
  }
);

posRouter.post(
  '/support/:ticketId/reply',
  authenticateToken as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      const { ticketId } = req.params;
      const { text } = req.body;
      if (!text?.trim()) {
        return res.status(400).json({ error: 'Reply text cannot be empty.' });
      }

      const ticket = await SupportRepo.getById(ticketId);
      if (!ticket || ticket.storeId !== storeId) {
        return res.status(404).json({ error: 'Ticket not found.' });
      }

      const updated = await SupportRepo.addReply(ticketId, {
        sender: req.user!.name || 'Store Owner',
        senderRole: 'Owner',
        text: text.trim(),
      });

      cache.invalidateSupport();
      if (updated) {
        emitTicketUpdated(ticketId, updated);
        emitToAdmin('ticket:updated', updated);
      }

      return res.json({ success: true, ticket: updated });
    } catch {
      return res.status(500).json({ error: 'Failed to reply to support ticket.' });
    }
  }
);

// ----------------------------------------------------
// CUSTOMER & DUE BOOK (বাকি খাতা) ROUTES
// ----------------------------------------------------

// GET /api/customers - List all customers with due
posRouter.get('/customers', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'Store not found.' });
    const customers = await CustomersRepo.getAll(storeId);
    return res.json({ customers });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to fetch customers.' });
  }
});

// GET /api/customers/:id - Single customer with ledger
posRouter.get('/customers/:id', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await resolveStoreId(req);
    const customer = await CustomersRepo.findById(storeId, req.params.id);
    if (!customer) return res.status(404).json({ error: 'Customer not found.' });
    return res.json({ customer });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to fetch customer.' });
  }
});

// POST /api/customers - Create or update customer (enforces plan customer limit on new customer creation)
posRouter.post('/customers', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'Store not found.' });
    const { name, phone, address, initialDue } = req.body;
    if (!name?.trim()) return res.status(400).json({ error: 'Customer name is required.' });
    if (!phone?.trim()) return res.status(400).json({ error: 'Customer phone number is required.' });

    const existing = await CustomersRepo.findByPhone(storeId, phone.trim());
    if (!existing) {
      const limitCheck = await assertLimitAvailable(storeId, 'customers');
      if (!limitCheck.allowed) {
        return res.status(403).json({
          error: limitCheck.message,
          code: 'PLAN_LIMIT_REACHED',
          resource: 'customers',
          limit: limitCheck.limit,
          current: limitCheck.used,
          remaining: limitCheck.remaining,
          plan: limitCheck.planName,
          upgradeRequired: limitCheck.planId === 'plan_free',
        });
      }
    }

    const customer = await CustomersRepo.createOrUpdate(storeId, {
      name: name.trim(),
      phone: phone.trim(),
      address: address?.trim(),
      initialDue: Number(initialDue) || 0,
    });
    return res.status(201).json({ customer });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to create customer.' });
  }
});

// POST /api/customers/:id/payment - Collect payment towards due
posRouter.post('/customers/:id/payment', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await resolveStoreId(req);
    const { amount, paymentMethod, note } = req.body;
    const paymentAmount = Number(amount);
    if (!paymentAmount || paymentAmount <= 0) {
      return res.status(400).json({ error: 'Valid payment amount is required.' });
    }
    const result = await CustomersRepo.addPaymentTransaction(storeId, req.params.id, {
      amount: paymentAmount,
      paymentMethod: paymentMethod || 'Cash',
      note: note?.trim(),
      receivedBy: req.user?.name || 'Staff',
    });
    return res.json({ success: true, customer: result.customer, transaction: result.transaction });
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Failed to record payment.' });
  }
});

// POST /api/customers/:id/due - Manual due add
posRouter.post('/customers/:id/due', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await resolveStoreId(req);
    const customer = await CustomersRepo.findById(storeId, req.params.id);
    if (!customer) return res.status(404).json({ error: 'Customer not found.' });
    const { amount, note } = req.body;
    const dueAmount = Number(amount);
    if (!dueAmount || dueAmount <= 0) {
      return res.status(400).json({ error: 'Valid due amount is required.' });
    }
    const updated = await CustomersRepo.addDueTransaction(storeId, {
      customerName: customer.name,
      customerPhone: customer.phone,
      amount: dueAmount,
      note: note?.trim() || 'ম্যানুয়াল বকেয়া যোগ',
    });
    return res.json({ success: true, customer: updated });
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Failed to add due.' });
  }
});

// DELETE /api/customers/:id - Delete customer
posRouter.delete('/customers/:id', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await resolveStoreId(req);
    await CustomersRepo.delete(storeId, req.params.id);
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Failed to delete customer.' });
  }
});

// GET /api/notices - Fetch admin notices directed to this store or all stores
posRouter.get('/notices', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await resolveStoreId(req);
    if (!storeId) return res.json({ notices: [] });
    const notices = await NoticesRepo.getForStore(storeId);
    return res.json({ success: true, notices });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to fetch notices.' });
  }
});

// POST /api/notices/read-all - Mark all store notices as read
posRouter.post('/notices/read-all', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await resolveStoreId(req);
    if (!storeId || storeId.includes('.') || storeId.includes('$')) {
      return res.status(400).json({ error: 'Valid store context is required.' });
    }
    const updatedCount = await NoticesRepo.markAllAsRead(storeId);
    return res.json({ success: true, updatedCount });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to mark notices as read.' });
  }
});

// POST /api/notices/:noticeId/read - Mark a specific admin notice as read by this store
posRouter.post('/notices/:noticeId/read', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await resolveStoreId(req);
    const noticeId = typeof req.params.noticeId === 'string' ? req.params.noticeId.trim() : '';
    if (!storeId || storeId.includes('.') || storeId.includes('$')) {
      return res.status(400).json({ error: 'Valid store context is required.' });
    }
    if (!noticeId || noticeId.startsWith('$') || noticeId.includes('.')) {
      return res.status(400).json({ error: 'Valid notice ID is required.' });
    }
    const notice = await NoticesRepo.markAsRead(noticeId, storeId);
    if (!notice) {
      return res.status(404).json({ error: 'Notice not found for this store.' });
    }
    return res.json({ success: true, notice });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to mark notice as read.' });
  }
});

// ==================== MOBILE COMPANION SCANNER PAIRING ROUTES ====================

// GET /api/scanner/pairing - Fetch active store scanner pairing session (if any)
posRouter.get('/scanner/pairing', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'Valid store context is required.' });
    const pairing = getActiveStorePairing(storeId);
    return res.json({ success: true, pairing });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to fetch scanner pairing.' });
  }
});

// POST /api/scanner/pairing - Create or rotate a pairing session for this store
posRouter.post('/scanner/pairing', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'Valid store context is required.' });
    const rotate = Boolean(req.body?.rotate);
    const old = rotate ? getActiveStorePairing(storeId) : null;
    const pairing = await createOrGetStorePairing(storeId, req.user?._id || 'staff', { rotate });
    if (old && old.pairId !== pairing.pairId) {
      emitScannerDeviceDisconnected(old.pairId, storeId, true);
    }
    return res.status(201).json({ success: true, pairing });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to create scanner pairing.' });
  }
});

// DELETE /api/scanner/pairing/:pairId - Close pairing session and disconnect mobile companion
posRouter.delete('/scanner/pairing/:pairId', authenticateToken as any, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'Valid store context is required.' });
    const pairId = typeof req.params.pairId === 'string' ? req.params.pairId.trim() : '';
    if (!pairId || pairId.includes('$') || pairId.includes('.')) {
      return res.status(400).json({ error: 'Invalid pairing ID.' });
    }
    const closed = closePairingSession(pairId, storeId);
    if (!closed) {
      return res.status(404).json({ error: 'Active pairing session not found.' });
    }
    emitScannerDeviceDisconnected(pairId, storeId, true);
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to disconnect scanner pairing.' });
  }
});

function sanitizeDownloadFilename(name: string): string {
  const cleaned = String(name || 'backup.json')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 80);
  return cleaned.endsWith('.json') ? cleaned : `${cleaned}.json`;
}

// GET /api/backups - List store owner's backup history
posRouter.get(
  '/backups',
  authenticateToken as any,
  requireRole(['SuperAdmin', 'Admin', 'Owner', 'Manager']) as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'Valid store context is required.' });
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
      const [backups, settings] = await Promise.all([
        listBackups({ storeId, limit }),
        getBackupSettings(),
      ]);
      const autoBackupEnabled =
        settings.globalAutoBackupEnabled && !(settings.disabledStoreIds || []).includes(storeId);
      return res.json({
        success: true,
        autoBackupEnabled,
        backups,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to load backups.' });
    }
  }
);

// POST /api/backups - Create a manual server snapshot for caller's store
posRouter.post(
  '/backups',
  authenticateToken as any,
  requireRole(['SuperAdmin', 'Admin', 'Owner', 'Manager']) as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'Valid store context is required.' });
      const isPlatformAdmin = req.user?.role === 'SuperAdmin' || req.user?.role === 'Admin';
      const result = await createShopBackup(storeId, {
        trigger: 'manual',
        source: isPlatformAdmin ? 'admin' : 'owner',
        createdById: req.user?._id || 'owner',
        createdByName: req.user?.name || 'Owner',
      });
      if (!result.ok) {
        return res.status(500).json({ success: false, error: result.error || 'Backup failed.', backup: result.backup });
      }
      return res.status(201).json({ success: true, backup: result.backup });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to create backup.' });
    }
  }
);

// GET /api/backups/:backupId/download - Download caller's own backup JSON
posRouter.get(
  '/backups/:backupId/download',
  authenticateToken as any,
  requireRole(['SuperAdmin', 'Admin', 'Owner', 'Manager']) as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'Valid store context is required.' });
      const backupId = typeof req.params.backupId === 'string' ? req.params.backupId.trim() : '';
      if (!backupId || backupId.includes('$')) {
        return res.status(400).json({ error: 'Invalid backup ID.' });
      }
      const doc = await getBackupWithSnapshot(backupId, storeId);
      if (!doc || !doc.snapshot) {
        return res.status(404).json({ error: 'Backup not found.' });
      }
      const safeName = sanitizeDownloadFilename(doc.fileName);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      return res.send(JSON.stringify(doc.snapshot, null, 2));
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to download backup.' });
    }
  }
);

// POST /api/backups/:backupId/restore - Restore caller's store from saved snapshot
posRouter.post(
  '/backups/:backupId/restore',
  authenticateToken as any,
  requireRole(['SuperAdmin', 'Admin', 'Owner']) as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'Valid store context is required.' });
      const backupId = typeof req.params.backupId === 'string' ? req.params.backupId.trim() : '';
      if (!backupId || backupId.includes('$')) {
        return res.status(400).json({ error: 'Invalid backup ID.' });
      }
      const doc = await getBackupWithSnapshot(backupId, storeId);
      if (!doc || !doc.snapshot) {
        return res.status(404).json({ error: 'Backup not found.' });
      }
      const result = await restoreShopFromSnapshot(storeId, doc.snapshot, {
        userId: req.user?._id || 'owner',
        userName: req.user?.name || 'Owner',
        role: req.user?.role || 'Owner',
      });
      return res.json(result);
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Failed to restore backup.' });
    }
  }
);

// POST /api/backups/restore-file - Restore caller's store from uploaded JSON snapshot
posRouter.post(
  '/backups/restore-file',
  authenticateToken as any,
  requireRole(['SuperAdmin', 'Admin', 'Owner']) as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'Valid store context is required.' });
      const snapshotPayload = req.body?.snapshot ?? req.body;
      const result = await restoreShopFromSnapshot(storeId, snapshotPayload, {
        userId: req.user?._id || 'owner',
        userName: req.user?.name || 'Owner',
        role: req.user?.role || 'Owner',
      });
      return res.json(result);
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Failed to restore backup file.' });
    }
  }
);

// DELETE /api/backups/:backupId - Delete caller's own backup entry
posRouter.delete(
  '/backups/:backupId',
  authenticateToken as any,
  requireRole(['SuperAdmin', 'Admin', 'Owner']) as any,
  async (req: AuthRequest, res: Response) => {
    try {
      const storeId = await resolveStoreId(req);
      if (!storeId) return res.status(400).json({ error: 'Valid store context is required.' });
      const backupId = typeof req.params.backupId === 'string' ? req.params.backupId.trim() : '';
      if (!backupId || backupId.includes('$')) {
        return res.status(400).json({ error: 'Invalid backup ID.' });
      }
      const deleted = await deleteBackup(backupId, storeId);
      if (!deleted) return res.status(404).json({ error: 'Backup not found.' });
      return res.json({ success: true });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to delete backup.' });
    }
  }
);

