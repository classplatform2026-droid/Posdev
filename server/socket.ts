import type { Server as HttpServer } from 'http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import { UsersRepo, StoreRepo, type StoreSubscription } from './db.ts';
import {
  verifyScannerToken,
  markSessionPaired,
  markSessionWaiting,
  getPairingById,
  getActiveStorePairing,
  closeStorePairings,
  checkScanRateLimit,
  recordAndMatchScan,
} from './services/scannerBridgeService.ts';
import { getJwtSecret } from './jwtConfig.ts';
import { isAllowedOrigin } from './corsConfig.ts';

let io: SocketIOServer | null = null;

export function initSocketIO(httpServer: HttpServer): SocketIOServer {
  io = new SocketIOServer(httpServer, {
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      const reqHost = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
      callback(null, isAllowedOrigin(origin, reqHost));
    },
    cors: ((req: any, callback: any) => {
      const origin = req?.headers?.origin;
      const reqHost = (req?.headers?.['x-forwarded-host'] as string | undefined) || req?.headers?.host;
      const allowed = isAllowedOrigin(origin, reqHost);
      callback(null, {
        origin: allowed && origin ? origin : false,
        credentials: true,
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
      });
    }) as any,
    transports: ['websocket', 'polling'],
  });

  // Socket Authentication Middleware
  io.use(async (socket: Socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        (socket.handshake.headers.authorization &&
          socket.handshake.headers.authorization.split(' ')[1]) ||
        socket.handshake.query?.token;

      if (!token || typeof token !== 'string') {
        return next(new Error('Authentication required: No bearer token provided'));
      }

      const decoded = jwt.verify(token, getJwtSecret()) as any;

      // Scoped Mobile Scanner Companion Socket Authentication
      if (decoded?.purpose === 'scanner_companion') {
        const verified = verifyScannerToken(token);
        if (!verified) {
          return next(new Error('Scanner pairing session expired or closed'));
        }
        const scannerStore = await StoreRepo.getStore(verified.session.storeId);
        if (!scannerStore) {
          return next(new Error('STORE_NOT_FOUND: Store account not found'));
        }
        if (scannerStore.status === 'suspended') {
          return next(
            new Error(
              `ACCOUNT_SUSPENDED: ${scannerStore.suspendReason || 'Your store account has been suspended. Please contact support.'}`
            )
          );
        }
        socket.data.isScanner = true;
        socket.data.pairId = verified.session.pairId;
        socket.data.storeId = verified.session.storeId;
        socket.data.deviceLabel = verified.session.deviceLabel || 'Mobile Scanner';
        socket.data.isAdmin = false;
        return next();
      }

      const userId = decoded.id || decoded.userId || decoded.sub;
      if (!userId) {
        return next(new Error('Invalid token: User ID missing'));
      }

      const user = await UsersRepo.findById(userId);
      if (!user) {
        return next(new Error('User account not found'));
      }

      if (user.status === 'suspended' || user.status === 'inactive') {
        return next(
          new Error('USER_SUSPENDED: Your user account has been deactivated or suspended. Please contact administrator.')
        );
      }

      const isPlatformAdmin = user.role === 'SuperAdmin' || user.role === 'Admin';
      let scopedStoreId = user.storeId || 'platform';
      if (isPlatformAdmin && typeof decoded.impersonatedStoreId === 'string' && decoded.impersonatedStoreId.trim()) {
        const targetStore = await StoreRepo.getStore(decoded.impersonatedStoreId.trim());
        if (targetStore) {
          scopedStoreId = targetStore._id;
          socket.data.impersonating = true;
        }
      } else if (!isPlatformAdmin) {
        const store = await StoreRepo.getStore(user.storeId);
        if (!store) {
          return next(new Error('STORE_NOT_FOUND: Store not found'));
        }
        if (store.status === 'suspended') {
          return next(
            new Error(
              `ACCOUNT_SUSPENDED: ${store.suspendReason || 'Your store account has been suspended. Please contact support.'}`
            )
          );
        }
      }

      socket.data.isScanner = false;
      socket.data.user = user;
      socket.data.storeId = scopedStoreId;
      socket.data.isAdmin = isPlatformAdmin;
      next();
    } catch {
      next(new Error('Authentication failed: Invalid token'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const storeId = socket.data.storeId;

    // 1. Mobile Companion Scanner Socket Lifecycle
    if (socket.data.isScanner) {
      const pairId = socket.data.pairId as string;
      const deviceLabel = (socket.data.deviceLabel as string) || 'Mobile Scanner';
      const sessionRoom = `scanner_session_${pairId}`;
      socket.join(sessionRoom);

      const session = markSessionPaired(pairId, deviceLabel);
      const connectedAt = new Date().toISOString();

      socket.emit('CONNECTED_TO_SCANNER', {
        pairId,
        storeId,
        storeName: session?.storeName || 'ShopPOS',
        deviceLabel,
        connectedAt,
      });

      emitScannerDeviceConnected(storeId, {
        pairId,
        deviceLabel,
        connectedAt,
      });

      socket.on('scanner:barcode', async (data: { barcode?: string } | string, ack?: (res: any) => void) => {
        try {
          const activeSession = getPairingById(pairId);
          if (!activeSession || activeSession.status === 'closed') {
            ack?.({ success: false, error: 'পিসি পেয়ারিং সেশন বন্ধ হয়ে গেছে।' });
            return;
          }

          if (!checkScanRateLimit(pairId)) {
            ack?.({ success: false, error: 'খুব দ্রুত অনেক স্ক্যান হয়েছে, একটু অপেক্ষা করুন।' });
            return;
          }

          const rawBarcode = typeof data === 'string' ? data : data?.barcode;
          const result = await recordAndMatchScan(activeSession, rawBarcode);
          if (!result) {
            ack?.({ success: false, error: 'সঠিক বারকোড পাওয়া যায়নি।' });
            return;
          }

          emitScannerBarcodeToStore(storeId, {
            pairId,
            barcode: result.barcode,
            source: 'mobile_bridge',
            deviceLabel: activeSession.deviceLabel,
            matchedProduct: result.matchedProduct,
            timestamp: result.timestamp,
          });

          ack?.({
            success: true,
            barcode: result.barcode,
            matchedProduct: result.matchedProduct,
            timestamp: result.timestamp,
          });
        } catch (err: any) {
          ack?.({ success: false, error: err?.message || 'Scan failed.' });
        }
      });

      socket.on('disconnect', (reason) => {
        console.log(`[Socket.IO] Scanner disconnected: ${socket.id} (${reason})`);
        setTimeout(async () => {
          if (!io) return;
          try {
            const remaining = await io.in(sessionRoom).fetchSockets();
            if (remaining.length === 0) {
              markSessionWaiting(pairId);
              emitToStore(storeId, 'SCANNER_DEVICE_DISCONNECTED', {
                pairId,
                deviceLabel,
                reason: 'disconnected',
              });
            }
          } catch {}
        }, 250);
      });

      return;
    }

    // 2. Authenticated Store / Admin User Socket Lifecycle
    const isPlatformAdmin = socket.data.isAdmin;
    const userId = socket.data.user?._id;

    if (userId) {
      socket.join(`user_${userId}`);
    }

    if (isPlatformAdmin) {
      socket.join('admin_room');
      console.log(
        `[Socket.IO] Admin connected: ${socket.id} (User: ${socket.data.user?.name}) -> Joined admin_room & user_${userId}`
      );
      socket.emit('CONNECTED_TO_ADMIN', {
        adminId: socket.data.user?._id,
        connectedAt: new Date().toISOString(),
      });
    }

    if (storeId && storeId !== 'platform') {
      const room = `store_${storeId}`;
      socket.join(room);
      console.log(
        `[Socket.IO] Client connected: ${socket.id} (User: ${socket.data.user?.name}, Store: ${storeId}) -> Joined ${room} & user_${userId}`
      );
      socket.emit('CONNECTED_TO_STORE', {
        storeId,
        room,
        connectedAt: new Date().toISOString(),
      });

      const activePairing = getActiveStorePairing(storeId);
      if (activePairing && activePairing.status === 'paired') {
        socket.emit('SCANNER_DEVICE_CONNECTED', {
          event: 'SCANNER_DEVICE_CONNECTED',
          storeId,
          pairId: activePairing.pairId,
          deviceLabel: activePairing.deviceLabel,
          connectedAt: activePairing.createdAt,
        });
      }
    }

    socket.on('disconnect', (reason) => {
      console.log(`[Socket.IO] Client disconnected: ${socket.id} (${reason})`);
    });
  });

  return io;
}

export function getIO(): SocketIOServer | null {
  return io;
}

// ---------------- Realtime Emitters (Scoped to Store Room, User Room & Admin Room) ----------------

export function emitToAdmin(event: string, payload?: any) {
  if (!io) return;
  io.to('admin_room').emit(event, {
    event,
    timestamp: new Date().toISOString(),
    ...payload,
  });
}

export function emitToStore(storeId: string, event: string, payload?: any) {
  if (!io) return;
  io.to(`store_${storeId}`).emit(event, {
    event,
    storeId,
    timestamp: new Date().toISOString(),
    ...payload,
  });
}

export function emitToUser(userId: string, event: string, payload?: any) {
  if (!io) return;
  io.to(`user_${userId}`).emit(event, {
    event,
    userId,
    timestamp: new Date().toISOString(),
    ...payload,
  });
}

export function emitAccountSuspended(storeId: string, reason?: string) {
  const suspendMsg = reason || 'Your account has been suspended. Please contact support.';
  console.log(`[Realtime Event] Emitting ACCOUNT_SUSPENDED to store_${storeId}`);

  // Close any active mobile scanner pairings for this store
  const closedPairings = closeStorePairings(storeId);
  for (const pairing of closedPairings) {
    emitScannerDeviceDisconnected(pairing.pairId, storeId, true);
  }

  emitToStore(storeId, 'ACCOUNT_SUSPENDED', {
    message: suspendMsg,
  });
  emitToAdmin('STORE_STATUS_CHANGED', { storeId, status: 'suspended', reason: suspendMsg });

  // Force disconnect sockets belonging to this suspended store after delivering event
  setTimeout(() => {
    if (!io) return;
    io.in(`store_${storeId}`).fetchSockets().then((sockets) => {
      sockets.forEach((s) => {
        if (!s.data?.isAdmin) {
          s.disconnect(true);
        }
      });
    }).catch(() => {});
  }, 300);
}

export function emitAccountActivated(storeId: string) {
  console.log(`[Realtime Event] Emitting ACCOUNT_ACTIVATED to store_${storeId}`);
  emitToStore(storeId, 'ACCOUNT_ACTIVATED', {
    message: 'Your store account has been activated.',
  });
  emitToAdmin('STORE_STATUS_CHANGED', { storeId, status: 'active' });
}

export function emitPaymentApproved(
  storeId: string,
  paymentId: string,
  subscription: StoreSubscription
) {
  console.log(`[Realtime Event] Emitting PAYMENT_APPROVED to store_${storeId}`);
  emitToStore(storeId, 'PAYMENT_APPROVED', {
    paymentId,
    subscription,
    message: 'Subscription payment approved! Your plan has been activated.',
  });
  // Also emit SUBSCRIPTION_ACTIVATED
  emitToStore(storeId, 'SUBSCRIPTION_ACTIVATED', {
    subscription,
  });
  emitToAdmin('PAYMENT_STATUS_CHANGED', { storeId, paymentId, status: 'approved', subscription });
}

export function emitPaymentRejected(
  storeId: string,
  paymentId: string,
  reason?: string
) {
  console.log(`[Realtime Event] Emitting PAYMENT_REJECTED to store_${storeId}`);
  emitToStore(storeId, 'PAYMENT_REJECTED', {
    paymentId,
    reason: reason || 'Payment transaction was rejected by administrator.',
    message: reason || 'Your subscription payment was rejected.',
  });
  emitToAdmin('PAYMENT_STATUS_CHANGED', { storeId, paymentId, status: 'rejected', reason });
}

export function emitSubscriptionActivated(storeId: string, subscription: StoreSubscription) {
  console.log(`[Realtime Event] Emitting SUBSCRIPTION_ACTIVATED to store_${storeId}`);
  emitToStore(storeId, 'SUBSCRIPTION_ACTIVATED', {
    subscription,
    message: 'Your subscription has been activated.',
  });
  emitToAdmin('SUBSCRIPTION_ACTIVATED', { storeId, subscription });
}

export function emitSubscriptionUpdated(storeId: string, subscription: StoreSubscription) {
  console.log(`[Realtime Event] Emitting SUBSCRIPTION_UPDATED to store_${storeId}`);
  emitToStore(storeId, 'SUBSCRIPTION_UPDATED', {
    subscription,
  });
  emitToAdmin('SUBSCRIPTION_UPDATED', { storeId, subscription });
}

export function emitSubscriptionExpired(storeId: string) {
  console.log(`[Realtime Event] Emitting SUBSCRIPTION_EXPIRED to store_${storeId}`);
  emitToStore(storeId, 'SUBSCRIPTION_EXPIRED', {
    message: 'Your subscription has expired. Please renew your plan.',
  });
  emitToAdmin('SUBSCRIPTION_EXPIRED', { storeId });
}

export function emitUserSuspended(userId: string, storeId?: string, reason?: string) {
  console.log(`[Realtime Event] Emitting USER_SUSPENDED for user ${userId}`);
  const payload = {
    userId,
    storeId,
    status: 'suspended',
    message: reason || 'Your user account has been suspended by the administrator.',
  };
  emitToUser(userId, 'USER_SUSPENDED', payload);
  if (storeId && storeId !== 'platform') {
    emitToStore(storeId, 'USER_SUSPENDED', payload);
  }
  emitToAdmin('USER_STATUS_CHANGED', { userId, storeId, status: 'suspended', reason });

  // Force disconnect socket connection for suspended user after brief delivery window
  setTimeout(() => {
    if (!io) return;
    io.in(`user_${userId}`).fetchSockets().then((sockets) => {
      sockets.forEach((s) => {
        s.disconnect(true);
      });
    }).catch(() => {});
  }, 500);
}

export function emitUserActivated(userId: string, storeId?: string) {
  console.log(`[Realtime Event] Emitting USER_ACTIVATED for user ${userId}`);
  const payload = {
    userId,
    storeId,
    status: 'active',
    message: 'Your user account has been activated.',
  };
  emitToUser(userId, 'USER_ACTIVATED', payload);
  if (storeId && storeId !== 'platform') {
    emitToStore(storeId, 'USER_ACTIVATED', payload);
  }
  emitToAdmin('USER_STATUS_CHANGED', { userId, storeId, status: 'active' });
}

export function emitUserUpdated(userId: string, storeId?: string, user?: any) {
  console.log(`[Realtime Event] Emitting USER_UPDATED for user ${userId}`);
  const payload = {
    userId,
    storeId,
    user,
  };
  emitToUser(userId, 'USER_UPDATED', payload);
  if (storeId && storeId !== 'platform') {
    emitToStore(storeId, 'USER_UPDATED', payload);
  }
  emitToAdmin('USER_UPDATED', payload);
}

export function emitTicketUpdated(ticketId: string, ticket: any) {
  console.log(`[Realtime Event] Emitting TICKET_UPDATED for ticket ${ticketId}`);
  if (ticket.storeId) {
    emitToStore(ticket.storeId, 'TICKET_UPDATED', { ticketId, ticket });
  }
  emitToAdmin('TICKET_UPDATED', { ticketId, ticket });
}

export function emitStoreUpdated(storeId: string, store: any) {
  console.log(`[Realtime Event] Emitting STORE_UPDATED for store ${storeId}`);
  emitToStore(storeId, 'STORE_UPDATED', { storeId, store });
  emitToAdmin('STORE_UPDATED', { storeId, store });
}

export function emitFeaturesUpdated(storeId: string, features: Record<string, boolean>) {
  console.log(`[Realtime Event] Emitting FEATURES_UPDATED for store ${storeId}`);
  emitToStore(storeId, 'FEATURES_UPDATED', { storeId, features });
  emitToAdmin('FEATURES_UPDATED', { storeId, features });
}

export function emitAdminNotice(targetStoreId: string, notice: any, targetStoreIds?: string[]) {
  if (!io) return;
  console.log(`[Realtime Event] Emitting ADMIN_NOTICE for target=${targetStoreId}`);
  const safeNotice = notice ? { ...notice, targetStoreIds: undefined } : notice;
  if (targetStoreId === 'all') {
    io.emit('ADMIN_NOTICE', {
      event: 'ADMIN_NOTICE',
      storeId: 'all',
      timestamp: new Date().toISOString(),
      notice: safeNotice,
    });
  } else if (Array.isArray(targetStoreIds) && targetStoreIds.length > 0) {
    targetStoreIds.forEach((sid) => {
      if (sid) emitToStore(sid, 'ADMIN_NOTICE', { notice: safeNotice });
    });
    emitToAdmin('ADMIN_NOTICE', { storeId: targetStoreId, notice: safeNotice });
  } else {
    emitToStore(targetStoreId, 'ADMIN_NOTICE', { notice: safeNotice });
    emitToAdmin('ADMIN_NOTICE', { storeId: targetStoreId, notice: safeNotice });
  }
}

export function emitScannerDeviceConnected(
  storeId: string,
  payload: { pairId: string; deviceLabel: string; connectedAt: string }
) {
  emitToStore(storeId, 'SCANNER_DEVICE_CONNECTED', payload);
}

export function emitScannerBarcodeToStore(
  storeId: string,
  payload: {
    pairId: string;
    barcode: string;
    source: 'mobile_bridge';
    deviceLabel: string;
    matchedProduct: any;
    timestamp: string;
  }
) {
  emitToStore(storeId, 'SCANNER_BARCODE_RECEIVED', payload);
}

export function emitScannerDeviceDisconnected(
  pairId: string,
  storeId: string,
  disconnectSockets = false
) {
  emitToStore(storeId, 'SCANNER_DEVICE_DISCONNECTED', {
    pairId,
    reason: 'closed',
  });
  if (!io) return;
  const sessionRoom = `scanner_session_${pairId}`;
  io.to(sessionRoom).emit('SCANNER_SESSION_CLOSED', {
    pairId,
    message: 'পিসি থেকে স্ক্যানার সেশন বিচ্ছিন্ন করা হয়েছে।',
  });
  if (disconnectSockets) {
    setTimeout(() => {
      if (!io) return;
      io.in(sessionRoom).fetchSockets().then((sockets) => {
        sockets.forEach((s) => s.disconnect(true));
      }).catch(() => {});
    }, 150);
  }
}

export function emitBackupUpdated(storeId: string, payload: any) {
  if (storeId && storeId !== 'unknown') {
    emitToStore(storeId, 'BACKUP_UPDATED', { storeId, ...payload });
  }
  emitToAdmin('BACKUP_UPDATED', { storeId, ...payload });
}

export function emitBackupFailed(storeId: string, payload: any) {
  if (storeId && storeId !== 'unknown') {
    emitToStore(storeId, 'BACKUP_FAILED', { storeId, ...payload });
  }
  emitToAdmin('BACKUP_FAILED', { storeId, ...payload });
}
