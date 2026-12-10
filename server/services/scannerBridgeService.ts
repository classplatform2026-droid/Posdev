import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { ProductsRepo, StoreRepo } from '../db.ts';
import { getJwtSecret } from '../jwtConfig.ts';

const PAIR_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export type PairingStatus = 'waiting' | 'paired' | 'closed';

export interface PairingSession {
  pairId: string;
  pairCode: string;
  storeId: string;
  storeName: string;
  createdByUserId: string;
  deviceLabel: string;
  status: PairingStatus;
  createdAt: string;
  expiresAt: string;
  lastScanAt?: string;
  scanCount: number;
}

export interface ScannerTokenPayload {
  purpose: 'scanner_companion';
  pairId: string;
  storeId: string;
  role: 'Scanner';
}

export interface ScannedProductPreview {
  id: string;
  name: string;
  sku: string;
  barcode: string;
  price: number;
  stock: number;
  unit: string;
}

const sessionsById = new Map<string, PairingSession>();
const pairIdByCode = new Map<string, string>();
const activePairIdByStore = new Map<string, string>();

const joinAttemptsByIp = new Map<string, { count: number; resetAt: number }>();
const scanRateByPairId = new Map<string, { count: number; resetAt: number }>();

function cleanupExpiredSessions() {
  const now = Date.now();
  for (const [pairId, session] of sessionsById.entries()) {
    if (session.status === 'closed' || new Date(session.expiresAt).getTime() <= now) {
      sessionsById.delete(pairId);
      if (pairIdByCode.get(session.pairCode) === pairId) {
        pairIdByCode.delete(session.pairCode);
      }
      if (activePairIdByStore.get(session.storeId) === pairId) {
        activePairIdByStore.delete(session.storeId);
      }
      scanRateByPairId.delete(pairId);
    }
  }

  for (const [ip, rec] of joinAttemptsByIp.entries()) {
    if (now > rec.resetAt) {
      joinAttemptsByIp.delete(ip);
    }
  }
}

setInterval(cleanupExpiredSessions, 5 * 60 * 1000).unref();

function generatePairCode(): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    const bytes = crypto.randomBytes(6);
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += PAIR_CODE_ALPHABET[bytes[i] % PAIR_CODE_ALPHABET.length];
    }
    if (!pairIdByCode.has(code)) {
      return code;
    }
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

export function sanitizeBarcodeInput(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  // Strip control characters and trim whitespace
  const cleaned = raw.replace(/[\x00-\x1F\x7F]/g, '').trim();
  if (!cleaned || cleaned.length > 128) {
    return null;
  }
  return cleaned;
}

export function sanitizeDeviceLabel(raw: unknown): string {
  if (typeof raw !== 'string') return 'Mobile Camera';
  const cleaned = raw.replace(/[\x00-\x1F\x7F]/g, '').trim().slice(0, 48);
  return cleaned || 'Mobile Camera';
}

export function checkJoinIpRateLimit(ip: string): boolean {
  const now = Date.now();
  const key = ip || 'unknown';
  const record = joinAttemptsByIp.get(key);
  if (!record || now > record.resetAt) {
    joinAttemptsByIp.set(key, { count: 1, resetAt: now + 10 * 60 * 1000 });
    return true;
  }
  if (record.count >= 25) {
    return false;
  }
  record.count += 1;
  return true;
}

export function checkScanRateLimit(pairId: string): boolean {
  const now = Date.now();
  const record = scanRateByPairId.get(pairId);
  if (!record || now > record.resetAt) {
    scanRateByPairId.set(pairId, { count: 1, resetAt: now + 60 * 1000 });
    return true;
  }
  if (record.count >= 60) {
    return false;
  }
  record.count += 1;
  return true;
}

export async function createOrGetStorePairing(
  storeId: string,
  userId: string,
  options?: { rotate?: boolean }
): Promise<PairingSession> {
  cleanupExpiredSessions();

  if (!options?.rotate) {
    const existingId = activePairIdByStore.get(storeId);
    if (existingId) {
      const existing = sessionsById.get(existingId);
      if (
        existing &&
        existing.status !== 'closed' &&
        new Date(existing.expiresAt).getTime() > Date.now()
      ) {
        return existing;
      }
    }
  } else {
    const oldId = activePairIdByStore.get(storeId);
    if (oldId) {
      closePairingSession(oldId, storeId);
    }
  }

  const store = await StoreRepo.getStore(storeId).catch(() => null);
  const storeName = store?.name || 'ShopPOS Store';

  const pairId = `pair_${crypto.randomBytes(8).toString('hex')}`;
  const pairCode = generatePairCode();
  const now = Date.now();

  const session: PairingSession = {
    pairId,
    pairCode,
    storeId,
    storeName,
    createdByUserId: userId,
    deviceLabel: 'Mobile Scanner',
    status: 'waiting',
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
    scanCount: 0,
  };

  sessionsById.set(pairId, session);
  pairIdByCode.set(pairCode, pairId);
  activePairIdByStore.set(storeId, pairId);

  return session;
}

export function getActiveStorePairing(storeId: string): PairingSession | null {
  cleanupExpiredSessions();
  const pairId = activePairIdByStore.get(storeId);
  if (!pairId) return null;
  const session = sessionsById.get(pairId);
  if (!session || session.status === 'closed') return null;
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    closePairingSession(pairId, storeId);
    return null;
  }
  return session;
}

export function getPairingById(pairId: string): PairingSession | null {
  cleanupExpiredSessions();
  const session = sessionsById.get(pairId);
  if (!session || session.status === 'closed') return null;
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    closePairingSession(pairId, session.storeId);
    return null;
  }
  return session;
}

export function joinPairingByCode(
  rawCode: string,
  rawDeviceLabel?: string
): { session: PairingSession; scannerToken: string } | null {
  cleanupExpiredSessions();
  const normalizedCode = (rawCode || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .trim();

  if (normalizedCode.length < 4 || normalizedCode.length > 12) {
    return null;
  }

  const pairId = pairIdByCode.get(normalizedCode);
  if (!pairId) return null;

  const session = sessionsById.get(pairId);
  if (!session || session.status === 'closed') return null;
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    closePairingSession(pairId, session.storeId);
    return null;
  }

  if (rawDeviceLabel) {
    session.deviceLabel = sanitizeDeviceLabel(rawDeviceLabel);
  }

  const payload: ScannerTokenPayload = {
    purpose: 'scanner_companion',
    pairId: session.pairId,
    storeId: session.storeId,
    role: 'Scanner',
  };

  const scannerToken = jwt.sign(payload, getJwtSecret(), { expiresIn: '12h' });

  return { session, scannerToken };
}

export function verifyScannerToken(token: string): {
  payload: ScannerTokenPayload;
  session: PairingSession;
} | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as Partial<ScannerTokenPayload>;
    if (
      decoded?.purpose !== 'scanner_companion' ||
      decoded?.role !== 'Scanner' ||
      !decoded?.pairId ||
      !decoded?.storeId
    ) {
      return null;
    }

    const session = getPairingById(decoded.pairId);
    if (!session || session.storeId !== decoded.storeId || session.status === 'closed') {
      return null;
    }

    return {
      payload: decoded as ScannerTokenPayload,
      session,
    };
  } catch {
    return null;
  }
}

export function markSessionPaired(pairId: string, deviceLabel?: string): PairingSession | null {
  const session = getPairingById(pairId);
  if (!session) return null;
  session.status = 'paired';
  if (deviceLabel) {
    session.deviceLabel = sanitizeDeviceLabel(deviceLabel);
  }
  return session;
}

export function markSessionWaiting(pairId: string): PairingSession | null {
  const session = getPairingById(pairId);
  if (!session) return null;
  if (session.status !== 'closed') {
    session.status = 'waiting';
  }
  return session;
}

export function closePairingSession(pairId: string, storeId?: string): PairingSession | null {
  const session = sessionsById.get(pairId);
  if (!session) return null;
  if (storeId && session.storeId !== storeId) return null;

  session.status = 'closed';
  sessionsById.delete(pairId);
  if (pairIdByCode.get(session.pairCode) === pairId) {
    pairIdByCode.delete(session.pairCode);
  }
  if (activePairIdByStore.get(session.storeId) === pairId) {
    activePairIdByStore.delete(session.storeId);
  }
  scanRateByPairId.delete(pairId);
  return session;
}

export function closeStorePairings(storeId: string): PairingSession[] {
  const closed: PairingSession[] = [];
  for (const session of Array.from(sessionsById.values())) {
    if (session.storeId === storeId) {
      const done = closePairingSession(session.pairId, storeId);
      if (done) closed.push(done);
    }
  }
  return closed;
}

export async function recordAndMatchScan(
  session: PairingSession,
  rawBarcode: unknown
): Promise<{
  barcode: string;
  matchedProduct: ScannedProductPreview | null;
  timestamp: string;
} | null> {
  const barcode = sanitizeBarcodeInput(rawBarcode);
  if (!barcode) return null;

  session.status = 'paired';
  session.scanCount += 1;
  const timestamp = new Date().toISOString();
  session.lastScanAt = timestamp;

  let matchedProduct: ScannedProductPreview | null = null;
  try {
    const products = await ProductsRepo.getAll(session.storeId);
    const lower = barcode.toLowerCase();
    const match = products.find(
      (p) =>
        (p.barcode && p.barcode.toLowerCase() === lower) ||
        (p.sku && p.sku.toLowerCase() === lower)
    );
    if (match) {
      matchedProduct = {
        id: String(match._id || ''),
        name: match.name,
        sku: match.sku || '',
        barcode: match.barcode || '',
        price: Number(match.price) || 0,
        stock: Number(match.stock) || 0,
        unit: match.unit || 'Pcs',
      };
    }
  } catch (err) {
    console.warn('[ScannerBridge] Product lookup error:', err);
  }

  return {
    barcode,
    matchedProduct,
    timestamp,
  };
}
