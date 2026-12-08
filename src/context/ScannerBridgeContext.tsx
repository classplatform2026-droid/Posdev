import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from 'react';
import { api } from '../services/api';
import { subscribeToRealtimeEvent } from '../services/socket';
import { usePos } from './PosContext';
import { playSound } from '../utils/sound';

export type ScanSource = 'mobile_bridge' | 'usb_keyboard' | 'local_camera';
export type ScanTargetKind = 'usb_test' | 'product_form' | 'pos_checkout';

export interface ScannerPairingInfo {
  pairId: string;
  pairCode: string;
  storeId: string;
  storeName: string;
  deviceLabel: string;
  status: 'waiting' | 'paired' | 'closed';
  createdAt: string;
  expiresAt: string;
  lastScanAt?: string;
  scanCount: number;
}

export interface IncomingBarcodeEvent {
  id: string;
  barcode: string;
  source: ScanSource;
  deviceLabel: string;
  timestamp: string;
}

type ScanTargetHandler = (event: IncomingBarcodeEvent) => void;

interface ScannerBridgeContextType {
  pairing: ScannerPairingInfo | null;
  isCreatingPairing: boolean;
  pairingError: string | null;
  isPhoneConnected: boolean;
  connectedDeviceLabel: string | null;
  usbWedgeEnabled: boolean;
  setUsbWedgeEnabled: (enabled: boolean) => void;
  customLanHost: string;
  setCustomLanHost: (host: string) => void;
  lastScan: IncomingBarcodeEvent | null;
  pendingNewProductBarcode: string | null;
  setPendingNewProductBarcode: (code: string | null) => void;
  ensurePairing: (rotate?: boolean) => Promise<ScannerPairingInfo | null>;
  refreshPairing: () => Promise<void>;
  disconnectPairing: () => Promise<void>;
  registerTargetHandler: (target: ScanTargetKind, handler: ScanTargetHandler) => () => void;
  emitSimulatedScan: (barcode: string, source?: ScanSource, deviceLabel?: string) => void;
  getPairingUrl: () => string;
  isLocalhostOrigin: boolean;
}

const ScannerBridgeContext = createContext<ScannerBridgeContextType | undefined>(undefined);

const USB_WEDGE_KEY = 'shoppos_usb_wedge_enabled';
const CUSTOM_HOST_KEY = 'shoppos_scanner_custom_host';

export const ScannerBridgeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, isOnline, socketConnected } = usePos();

  const [pairing, setPairing] = useState<ScannerPairingInfo | null>(null);
  const [isCreatingPairing, setIsCreatingPairing] = useState(false);
  const [pairingError, setPairingError] = useState<string | null>(null);
  const [isPhoneConnected, setIsPhoneConnected] = useState(false);
  const [connectedDeviceLabel, setConnectedDeviceLabel] = useState<string | null>(null);
  const [lastScan, setLastScan] = useState<IncomingBarcodeEvent | null>(null);
  const [pendingNewProductBarcode, setPendingNewProductBarcode] = useState<string | null>(null);

  const [usbWedgeEnabled, setUsbWedgeEnabledState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(USB_WEDGE_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  const [customLanHost, setCustomLanHostState] = useState<string>(() => {
    try {
      return localStorage.getItem(CUSTOM_HOST_KEY) || '';
    } catch {
      return '';
    }
  });

  const targetHandlersRef = useRef<{
    usb_test: Set<ScanTargetHandler>;
    product_form: Set<ScanTargetHandler>;
    pos_checkout: Set<ScanTargetHandler>;
  }>({
    usb_test: new Set(),
    product_form: new Set(),
    pos_checkout: new Set(),
  });

  const lastDispatchedRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });

  const setUsbWedgeEnabled = useCallback((enabled: boolean) => {
    setUsbWedgeEnabledState(enabled);
    try {
      localStorage.setItem(USB_WEDGE_KEY, enabled ? 'true' : 'false');
    } catch {}
  }, []);

  const setCustomLanHost = useCallback((host: string) => {
    const cleaned = host.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    setCustomLanHostState(cleaned);
    try {
      if (cleaned) {
        localStorage.setItem(CUSTOM_HOST_KEY, cleaned);
      } else {
        localStorage.removeItem(CUSTOM_HOST_KEY);
      }
    } catch {}
  }, []);

  const dispatchScanEvent = useCallback((event: IncomingBarcodeEvent) => {
    const now = Date.now();
    // Prevent duplicate bursts within 350ms for the exact same code
    if (
      lastDispatchedRef.current.code === event.barcode &&
      now - lastDispatchedRef.current.time < 350
    ) {
      return;
    }
    lastDispatchedRef.current = { code: event.barcode, time: now };
    setLastScan(event);

    const handlers = targetHandlersRef.current;
    // Priority: 1. USB Guide live tester -> 2. Add/Edit Product Modal -> 3. POS Checkout popup
    if (handlers.usb_test.size > 0) {
      handlers.usb_test.forEach((cb) => cb(event));
      return;
    }
    if (handlers.product_form.size > 0) {
      handlers.product_form.forEach((cb) => cb(event));
      return;
    }
    if (handlers.pos_checkout.size > 0) {
      handlers.pos_checkout.forEach((cb) => cb(event));
    }
  }, []);

  const registerTargetHandler = useCallback(
    (target: ScanTargetKind, handler: ScanTargetHandler) => {
      targetHandlersRef.current[target].add(handler);
      return () => {
        targetHandlersRef.current[target].delete(handler);
      };
    },
    []
  );

  const refreshPairing = useCallback(async () => {
    if (!currentUser || !isOnline) return;
    try {
      const res = await api.getScannerPairing();
      if (res.pairing) {
        setPairing(res.pairing);
        setIsPhoneConnected(res.pairing.status === 'paired');
        setConnectedDeviceLabel(res.pairing.status === 'paired' ? res.pairing.deviceLabel : null);
      } else {
        setPairing(null);
        setIsPhoneConnected(false);
        setConnectedDeviceLabel(null);
      }
    } catch {
      // Non-blocking
    }
  }, [currentUser, isOnline]);

  const ensurePairing = useCallback(
    async (rotate = false): Promise<ScannerPairingInfo | null> => {
      if (!currentUser) return null;
      setIsCreatingPairing(true);
      setPairingError(null);
      try {
        const res = await api.createScannerPairing(rotate);
        setPairing(res.pairing);
        setIsPhoneConnected(res.pairing.status === 'paired');
        setConnectedDeviceLabel(res.pairing.status === 'paired' ? res.pairing.deviceLabel : null);
        return res.pairing;
      } catch (err: any) {
        setPairingError(err?.message || 'পেয়ারিং কোড তৈরি করতে সমস্যা হয়েছে।');
        return null;
      } finally {
        setIsCreatingPairing(false);
      }
    },
    [currentUser]
  );

  const disconnectPairing = useCallback(async () => {
    if (!pairing) return;
    try {
      await api.disconnectScannerPairing(pairing.pairId);
    } catch {}
    setPairing(null);
    setIsPhoneConnected(false);
    setConnectedDeviceLabel(null);
  }, [pairing]);

  // Initial pairing state sync when authenticated
  useEffect(() => {
    if (currentUser) {
      refreshPairing();
    } else {
      setPairing(null);
      setIsPhoneConnected(false);
      setConnectedDeviceLabel(null);
    }
  }, [currentUser, socketConnected, refreshPairing]);

  // Listen to real-time Socket.IO scanner bridge events from connected phone
  useEffect(() => {
    if (!currentUser) return;

    const unsubConnected = subscribeToRealtimeEvent('SCANNER_DEVICE_CONNECTED', (data) => {
      setIsPhoneConnected(true);
      setConnectedDeviceLabel(data?.deviceLabel || 'Mobile Camera');
      setPairing((prev) =>
        prev
          ? {
              ...prev,
              status: 'paired',
              deviceLabel: data?.deviceLabel || prev.deviceLabel,
            }
          : prev
      );
      playSound('beep');
    });

    const unsubDisconnected = subscribeToRealtimeEvent('SCANNER_DEVICE_DISCONNECTED', (data) => {
      setIsPhoneConnected(false);
      setConnectedDeviceLabel(null);
      if (data?.reason === 'closed') {
        setPairing(null);
      } else {
        setPairing((prev) => (prev ? { ...prev, status: 'waiting' } : prev));
      }
    });

    const unsubBarcode = subscribeToRealtimeEvent('SCANNER_BARCODE_RECEIVED', (data) => {
      const code = typeof data?.barcode === 'string' ? data.barcode.trim() : '';
      if (!code) return;
      setIsPhoneConnected(true);
      if (data?.deviceLabel) setConnectedDeviceLabel(data.deviceLabel);
      setPairing((prev) =>
        prev
          ? {
              ...prev,
              status: 'paired',
              lastScanAt: data.timestamp || new Date().toISOString(),
              scanCount: (prev.scanCount || 0) + 1,
            }
          : prev
      );

      dispatchScanEvent({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        barcode: code,
        source: 'mobile_bridge',
        deviceLabel: data?.deviceLabel || 'Mobile Camera',
        timestamp: data?.timestamp || new Date().toISOString(),
      });
    });

    return () => {
      unsubConnected();
      unsubDisconnected();
      unsubBarcode();
    };
  }, [currentUser, dispatchScanEvent]);

  // Global USB Keyboard-Wedge / Hardware Scanner Listener
  useEffect(() => {
    if (!currentUser || !usbWedgeEnabled) return;

    let buffer = '';
    let lastKeyTime = 0;
    let firstKeyTime = 0;
    let resetTimer: ReturnType<typeof setTimeout> | null = null;

    const clearBuffer = () => {
      buffer = '';
      lastKeyTime = 0;
      firstKeyTime = 0;
      if (resetTimer) {
        clearTimeout(resetTimer);
        resetTimer = null;
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      // Never capture keyboard shortcuts or password fields
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl &&
        activeEl.tagName === 'INPUT' &&
        (activeEl as HTMLInputElement).type?.toLowerCase() === 'password'
      ) {
        clearBuffer();
        return;
      }

      const now = performance.now();

      // Terminator key (Enter or Tab) following rapid burst
      if (e.key === 'Enter' || e.key === 'Tab') {
        const gapSinceLast = now - lastKeyTime;
        const avgGap = buffer.length > 1 ? (lastKeyTime - firstKeyTime) / (buffer.length - 1) : 999;

        if (buffer.length >= 4 && gapSinceLast <= 90 && avgGap <= 60) {
          // Stop Enter from accidentally submitting product/search forms
          e.preventDefault();
          e.stopPropagation();

          // Clean leaked scanner burst characters if an arbitrary input was focused
          if (
            activeEl &&
            (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')
          ) {
            const inputEl = activeEl as HTMLInputElement | HTMLTextAreaElement;
            const currentVal = inputEl.value || '';
            if (currentVal.endsWith(buffer)) {
              const cleaned = currentVal.slice(0, currentVal.length - buffer.length);
              const nativeSetter = Object.getOwnPropertyDescriptor(
                Object.getPrototypeOf(inputEl),
                'value'
              )?.set;
              if (nativeSetter) {
                nativeSetter.call(inputEl, cleaned);
                inputEl.dispatchEvent(new Event('input', { bubbles: true }));
              } else {
                inputEl.value = cleaned;
              }
            }
          }

          const scanned = buffer.trim();
          clearBuffer();

          if (scanned) {
            dispatchScanEvent({
              id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              barcode: scanned,
              source: 'usb_keyboard',
              deviceLabel: 'USB Scanner',
              timestamp: new Date().toISOString(),
            });
          }
          return;
        }

        clearBuffer();
        return;
      }

      // Ignore modifier / navigation keys without breaking rapid sequence
      if (e.key.length !== 1) {
        return;
      }

      // Printable character: check inter-keystroke gap
      if (!lastKeyTime || now - lastKeyTime > 85) {
        buffer = e.key;
        firstKeyTime = now;
        lastKeyTime = now;
      } else {
        buffer += e.key;
        lastKeyTime = now;
      }

      if (resetTimer) clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        clearBuffer();
      }, 220);
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      clearBuffer();
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [currentUser, usbWedgeEnabled, dispatchScanEvent]);

  const emitSimulatedScan = useCallback(
    (barcode: string, source: ScanSource = 'local_camera', deviceLabel = 'Scanner') => {
      const cleaned = barcode.trim();
      if (!cleaned) return;
      dispatchScanEvent({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        barcode: cleaned,
        source,
        deviceLabel,
        timestamp: new Date().toISOString(),
      });
    },
    [dispatchScanEvent]
  );

  const isLocalhostOrigin =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname === '::1');

  const getPairingUrl = useCallback(() => {
    if (typeof window === 'undefined' || !pairing) return '';
    const protocol = window.location.protocol || 'http:';
    const port = window.location.port ? `:${window.location.port}` : '';
    const hostToUse =
      isLocalhostOrigin && customLanHost
        ? customLanHost.includes(':')
          ? customLanHost
          : `${customLanHost}${port}`
        : window.location.host;
    return `${protocol}//${hostToUse}/scan?code=${encodeURIComponent(pairing.pairCode)}`;
  }, [pairing, isLocalhostOrigin, customLanHost]);

  return (
    <ScannerBridgeContext.Provider
      value={{
        pairing,
        isCreatingPairing,
        pairingError,
        isPhoneConnected,
        connectedDeviceLabel,
        usbWedgeEnabled,
        setUsbWedgeEnabled,
        customLanHost,
        setCustomLanHost,
        lastScan,
        pendingNewProductBarcode,
        setPendingNewProductBarcode,
        ensurePairing,
        refreshPairing,
        disconnectPairing,
        registerTargetHandler,
        emitSimulatedScan,
        getPairingUrl,
        isLocalhostOrigin,
      }}
    >
      {children}
    </ScannerBridgeContext.Provider>
  );
};

export const useScannerBridge = () => {
  const ctx = useContext(ScannerBridgeContext);
  if (!ctx) {
    throw new Error('useScannerBridge must be used within a ScannerBridgeProvider');
  }
  return ctx;
};
