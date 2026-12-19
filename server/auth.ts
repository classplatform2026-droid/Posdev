import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { type UserDoc, UsersRepo, type StoreDoc, StoreRepo } from './db.ts';
import { getJwtSecret } from './jwtConfig.ts';

export interface AuthRequest extends Request {
  user?: UserDoc;
  storeId?: string;
  store?: StoreDoc;
  impersonatedStoreId?: string;
}

export function generateToken(user: UserDoc, options?: { impersonatedStoreId?: string }): string {
  const uid = user._id ? user._id.toString() : (user.id || '');
  const sId = user.storeId ? user.storeId.toString() : '';
  const payload: Record<string, any> = {
    id: uid,
    userId: uid,
    sub: uid,
    storeId: sId,
    email: user.email,
    name: user.name,
    role: user.role,
    permissions: user.permissions || [],
  };

  if (
    options?.impersonatedStoreId &&
    (user.role === 'SuperAdmin' || user.role === 'Admin')
  ) {
    payload.impersonatedStoreId = options.impersonatedStoreId.toString();
  }

  return jwt.sign(payload, getJwtSecret(), { expiresIn: '7d' });
}

export async function authenticateToken(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;

  if (!token) {
    return res.status(401).json({ error: 'Authentication required. No bearer token provided.' });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret()) as any;
    const userId = decoded.id || decoded.userId || decoded.sub;
    if (!userId) {
      return res.status(401).json({ error: 'Invalid token: User ID missing.' });
    }

    let user = await UsersRepo.findById(userId);
    if (!user && decoded.email) {
      user = await UsersRepo.findByEmail(decoded.email);
    }
    if (!user && (decoded.phone || decoded.number)) {
      user = await UsersRepo.findByIdentifier(decoded.phone || decoded.number);
    }

    if (!user) {
      return res.status(401).json({ error: 'User account no longer exists.', code: 'USER_NOT_FOUND' });
    }

    if (user.status === 'suspended' || user.status === 'inactive') {
      return res.status(403).json({
        error: 'Your account has been deactivated or suspended. Please contact administrator.',
        code: 'USER_SUSPENDED',
      });
    }

    const isPlatformAdmin = user.role === 'SuperAdmin' || user.role === 'Admin';
    const rawImpersonatedStoreId =
      isPlatformAdmin && typeof decoded.impersonatedStoreId === 'string'
        ? decoded.impersonatedStoreId.trim()
        : '';

    let store: StoreDoc | null = null;
    if (rawImpersonatedStoreId) {
      store = await StoreRepo.getStore(rawImpersonatedStoreId);
      if (store) {
        req.impersonatedStoreId = store._id;
      }
    }

    if (!store) {
      store = user.storeId ? await StoreRepo.getStore(user.storeId) : null;
    }
    if (!store && isPlatformAdmin) {
      const all = await StoreRepo.getAllStores();
      if (all.length > 0) store = all[0];
    }

    if (!isPlatformAdmin) {
      if (!store) {
        return res.status(401).json({ error: 'Store not found or no longer active.', code: 'STORE_NOT_FOUND' });
      }

      if (store.status === 'suspended') {
        return res.status(403).json({
          error: store.suspendReason || 'Your store account has been suspended. Please contact support.',
          code: 'ACCOUNT_SUSPENDED',
        });
      }
    }

    req.user = user;
    req.storeId = req.impersonatedStoreId || user.storeId || (store ? store._id : '');
    if (store) req.store = store;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication token.', code: 'UNAUTHORIZED' });
  }
}

export function requireAdmin(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  if (!req.user) {
    return res.status(401).json({ error: 'Unauthorized. Authentication required.', code: 'UNAUTHORIZED' });
  }

  const role = (req.user.role || '').toLowerCase();
  if (role !== 'superadmin' && role !== 'admin') {
    return res.status(403).json({
      error: 'Forbidden. Administrator or SuperAdmin privileges required.',
      code: 'ADMIN_REQUIRED',
    });
  }

  next();
}

export async function requireActiveSubscription(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  const isPlatformAdmin = req.user?.role === 'SuperAdmin' || req.user?.role === 'Admin';
  if (isPlatformAdmin) {
    return next();
  }

  if (!req.store) {
    return res.status(401).json({ error: 'Store context required.', code: 'STORE_REQUIRED' });
  }

  if (req.store.status === 'suspended' || req.store.subscription?.status === 'suspended') {
    return res.status(403).json({
      error: req.store.suspendReason || 'Your store account has been suspended. Please contact support.',
      code: 'ACCOUNT_SUSPENDED',
    });
  }

  try {
    const { resolveAndSyncStoreSubscription } = await import('./services/subscriptionService.ts');
    const resolved = await resolveAndSyncStoreSubscription(req.store, { persistDowngrade: true });
    req.store = resolved.store;
  } catch (err) {
    console.warn('[Auth] Failed to resolve subscription status:', err);
  }

  next();
}

export function requireRole(allowedRoles: Array<'SuperAdmin' | 'Admin' | 'Manager' | 'Cashier' | 'Owner' | string>) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized.' });
    }

    const currentRole = (req.user.role || '').toLowerCase();
    if (currentRole === 'superadmin' || currentRole === 'owner') {
      return next();
    }

    const normalizedAllowed = allowedRoles.map((r) => r.toLowerCase());
    if (!normalizedAllowed.includes(currentRole)) {
      return res.status(403).json({
        error: `Access denied. Requires one of: [${allowedRoles.join(', ')}]. Current role: ${req.user.role}`,
      });
    }

    next();
  };
}

export function requirePermission(permission: string) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized.' });
    }

    const currentRole = (req.user.role || '').toLowerCase();
    if (currentRole === 'superadmin' || currentRole === 'owner' || currentRole === 'admin') {
      return next();
    }

    if (!req.user.permissions || !req.user.permissions.includes(permission)) {
      return res.status(403).json({
        error: `Permission denied. Missing required permission: "${permission}".`,
      });
    }

    next();
  };
}
