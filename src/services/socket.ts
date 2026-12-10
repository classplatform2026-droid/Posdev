import { io, Socket } from 'socket.io-client';
import { StoreSubscription } from '../types';
import { getApiBaseUrl } from './api';

let socket: Socket | null = null;
let currentToken: string | null = null;

export type RealtimeEventCallback = (data: any) => void;

const listeners: Map<string, Set<RealtimeEventCallback>> = new Map();

export function getSocket(): Socket | null {
  return socket;
}

export function isSocketConnected(): boolean {
  return !!socket && socket.connected;
}

export function connectSocket(token: string) {
  if (!token) return;

  if (socket && currentToken === token && (socket.connected || socket.active)) {
    return socket;
  }

  if (socket) {
    socket.disconnect();
    socket = null;
  }

  currentToken = token;
  const baseUrl = getApiBaseUrl();
  const url = baseUrl || (typeof window !== 'undefined' ? window.location.origin : '');

  socket = io(url, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    timeout: 10000,
  });

  socket.on('connect', () => {
    notifyListeners('connect', { connected: true, id: socket?.id });
  });

  socket.on('disconnect', (reason) => {
    notifyListeners('disconnect', { reason });
  });

  socket.on('connect_error', (err) => {
    const msg = err?.message || '';
    if (msg.includes('ACCOUNT_SUSPENDED') || msg.includes('USER_SUSPENDED')) {
      const code = msg.includes('USER_SUSPENDED') ? 'USER_SUSPENDED' : 'ACCOUNT_SUSPENDED';
      const cleanMsg = msg.replace(/^(ACCOUNT_SUSPENDED|USER_SUSPENDED):\s*/, '').trim();
      if (socket) {
        socket.disconnect();
        socket = null;
        currentToken = null;
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('shoppos:account_suspended', {
            detail: {
              code,
              message: cleanMsg || 'Your account has been suspended. Please contact support.',
            },
          })
        );
      }
    }
    notifyListeners('connect_error', { error: msg });
  });

  socket.on('ACCOUNT_SUSPENDED', (data) => {
    notifyListeners('ACCOUNT_SUSPENDED', data);
  });

  socket.on('ACCOUNT_ACTIVATED', (data) => {
    notifyListeners('ACCOUNT_ACTIVATED', data);
  });

  socket.on('PAYMENT_APPROVED', (data: { paymentId: string; subscription: StoreSubscription; message?: string }) => {
    notifyListeners('PAYMENT_APPROVED', data);
  });

  socket.on('PAYMENT_REJECTED', (data: { paymentId: string; reason?: string; message?: string }) => {
    notifyListeners('PAYMENT_REJECTED', data);
  });

  socket.on('SUBSCRIPTION_ACTIVATED', (data: { subscription: StoreSubscription }) => {
    notifyListeners('SUBSCRIPTION_ACTIVATED', data);
  });

  socket.on('SUBSCRIPTION_UPDATED', (data: { subscription: StoreSubscription }) => {
    notifyListeners('SUBSCRIPTION_UPDATED', data);
  });

  socket.on('SUBSCRIPTION_EXPIRED', (data) => {
    notifyListeners('SUBSCRIPTION_EXPIRED', data);
  });

  socket.on('USER_SUSPENDED', (data: { userId: string; storeId?: string; message?: string }) => {
    notifyListeners('USER_SUSPENDED', data);
  });

  socket.on('USER_ACTIVATED', (data: { userId: string; storeId?: string; message?: string }) => {
    notifyListeners('USER_ACTIVATED', data);
  });

  socket.on('USER_UPDATED', (data: { userId: string; storeId?: string; user?: any }) => {
    notifyListeners('USER_UPDATED', data);
  });

  socket.on('TICKET_UPDATED', (data: { ticketId: string; ticket?: any }) => {
    notifyListeners('TICKET_UPDATED', data);
  });

  socket.on('ticket:created', (data: any) => {
    notifyListeners('ticket:created', data);
  });

  socket.on('ticket:updated', (data: any) => {
    notifyListeners('ticket:updated', data);
  });

  socket.on('PAYMENT_SUBMITTED', (data: any) => {
    notifyListeners('PAYMENT_SUBMITTED', data);
  });

  socket.on('PAYMENT_STATUS_CHANGED', (data: any) => {
    notifyListeners('PAYMENT_STATUS_CHANGED', data);
  });

  socket.on('STORE_STATUS_CHANGED', (data: any) => {
    notifyListeners('STORE_STATUS_CHANGED', data);
  });

  socket.on('STORE_UPDATED', (data: any) => {
    notifyListeners('STORE_UPDATED', data);
  });

  socket.on('FEATURES_UPDATED', (data: any) => {
    notifyListeners('FEATURES_UPDATED', data);
  });

  socket.on('ADMIN_NOTICE', (data: { storeId?: string; notice?: any }) => {
    notifyListeners('ADMIN_NOTICE', data);
  });

  socket.on('ACCOUNT_REQUEST_CREATED', (data: any) => {
    notifyListeners('ACCOUNT_REQUEST_CREATED', data);
  });

  socket.on('ACCOUNT_REQUEST_UPDATED', (data: any) => {
    notifyListeners('ACCOUNT_REQUEST_UPDATED', data);
  });

  socket.on('SCANNER_BARCODE_RECEIVED', (data: any) => {
    notifyListeners('SCANNER_BARCODE_RECEIVED', data);
  });

  socket.on('SCANNER_DEVICE_CONNECTED', (data: any) => {
    notifyListeners('SCANNER_DEVICE_CONNECTED', data);
  });

  socket.on('SCANNER_DEVICE_DISCONNECTED', (data: any) => {
    notifyListeners('SCANNER_DEVICE_DISCONNECTED', data);
  });

  return socket;
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
    currentToken = null;
  }
}

export interface CompanionSocketCallbacks {
  onConnect?: () => void;
  onDisconnect?: (reason: string) => void;
  onConnectError?: (message: string) => void;
  onSessionClosed?: (message: string) => void;
}

export function connectCompanionSocket(
  scannerToken: string,
  callbacks: CompanionSocketCallbacks
): Socket {
  const baseUrl = getApiBaseUrl();
  const url = baseUrl || (typeof window !== 'undefined' ? window.location.origin : '');

  const companionSocket = io(url, {
    auth: { token: scannerToken },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 4000,
    timeout: 10000,
  });

  companionSocket.on('connect', () => {
    callbacks.onConnect?.();
  });

  companionSocket.on('disconnect', (reason) => {
    callbacks.onDisconnect?.(reason);
  });

  companionSocket.on('connect_error', (err) => {
    const msg = err?.message || '';
    if (msg.includes('ACCOUNT_SUSPENDED') || msg.includes('USER_SUSPENDED')) {
      const cleanMsg = msg.replace(/^(ACCOUNT_SUSPENDED|USER_SUSPENDED):\s*/, '').trim();
      companionSocket.disconnect();
      callbacks.onSessionClosed?.(cleanMsg || 'দোকানের অ্যাকাউন্টটি স্থগিত করা হয়েছে।');
      return;
    }
    callbacks.onConnectError?.(msg);
  });

  companionSocket.on('SCANNER_SESSION_CLOSED', (data: { message?: string }) => {
    callbacks.onSessionClosed?.(data?.message || 'পিসি থেকে সেশন বন্ধ করা হয়েছে।');
  });

  return companionSocket;
}

export function subscribeToRealtimeEvent(event: string, callback: RealtimeEventCallback): () => void {
  if (!listeners.has(event)) {
    listeners.set(event, new Set());
  }
  listeners.get(event)!.add(callback);

  return () => {
    const eventListeners = listeners.get(event);
    if (eventListeners) {
      eventListeners.delete(callback);
      if (eventListeners.size === 0) {
        listeners.delete(event);
      }
    }
  };
}

function notifyListeners(event: string, data: any) {
  const eventListeners = listeners.get(event);
  if (eventListeners) {
    eventListeners.forEach((cb) => {
      try {
        cb(data);
      } catch (err) {
        console.error(`[Socket Client] Error in listener for "${event}":`, err);
      }
    });
  }
}
