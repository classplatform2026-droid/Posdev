import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ScanBarcode,
  Wifi,
  WifiOff,
  Zap,
  ZapOff,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Send,
  LogOut,
  Smartphone,
  Package,
  Pause,
  Play,
  Usb,
} from 'lucide-react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Socket } from 'socket.io-client';
import { api } from '../services/api';
import { connectCompanionSocket } from '../services/socket';
import { playSound } from '../utils/sound';

interface MobileScannerScreenProps {
  initialCode?: string | null;
}

interface PairedSessionState {
  scannerToken: string;
  pairId: string;
  pairCode: string;
  storeId: string;
  storeName: string;
  deviceLabel: string;
}

interface SentScanItem {
  id: string;
  barcode: string;
  timestamp: string;
  matchedProduct: {
    id: string;
    name: string;
    sku: string;
    barcode: string;
    price: number;
    stock: number;
    unit: string;
  } | null;
}

const COMPANION_STORAGE_KEY = 'shoppos_companion_session';

function getDefaultDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Mobile Camera';
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'Android Camera';
  if (/iPhone|iPad|iOS/i.test(ua)) return 'iPhone Camera';
  return 'Mobile Camera';
}

export const MobileScannerScreen: React.FC<MobileScannerScreenProps> = ({ initialCode }) => {
  const [pairCodeInput, setPairCodeInput] = useState(() => (initialCode || '').toUpperCase());
  const [deviceLabelInput, setDeviceLabelInput] = useState(getDefaultDeviceLabel);
  const [session, setSession] = useState<PairedSessionState | null>(() => {
    try {
      const saved = sessionStorage.getItem(COMPANION_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.scannerToken && (!initialCode || parsed.pairCode === initialCode)) {
          return parsed;
        }
      }
    } catch {}
    return null;
  });

  const [isJoining, setIsJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [socketLive, setSocketLive] = useState(false);
  const [isNetworkOnline, setIsNetworkOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsNetworkOnline(true);
    const onOffline = () => setIsNetworkOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Camera state
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchOn, setTorchOn] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [continuousMode, setContinuousMode] = useState(true);
  const [isPaused, setIsPaused] = useState(false);

  // Scan feedback
  const [manualCode, setManualCode] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [recentScans, setRecentScans] = useState<SentScanItem[]>([]);

  const socketRef = useRef<Socket | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const mountedRef = useRef(true);
  const lastScanRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const isPausedRef = useRef(false);
  const continuousRef = useRef(true);
  const autoAttemptedRef = useRef(false);

  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);

  useEffect(() => {
    continuousRef.current = continuousMode;
  }, [continuousMode]);

  const handleJoin = useCallback(
    async (codeToJoin: string, labelToUse?: string) => {
      const cleaned = codeToJoin.toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
      if (cleaned.length < 4) {
        setJoinError('পিসি থেকে পাওয়া ৬ অক্ষরের পেয়ারিং কোড লিখুন।');
        return;
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setJoinError('ইন্টারনেট বা Wi-Fi সংযোগ নেই। ফোনের সংযোগ চালু করে পিসির সাথে যুক্ত হন।');
        return;
      }

      setIsJoining(true);
      setJoinError(null);
      try {
        const res = await api.joinCompanionScanner(cleaned, labelToUse || deviceLabelInput);
        const nextSession: PairedSessionState = {
          scannerToken: res.scannerToken,
          pairId: res.pairId,
          pairCode: res.pairCode,
          storeId: res.storeId,
          storeName: res.storeName,
          deviceLabel: res.deviceLabel,
        };
        setSession(nextSession);
        try {
          sessionStorage.setItem(COMPANION_STORAGE_KEY, JSON.stringify(nextSession));
        } catch {}
        playSound('beep');
      } catch (err: any) {
        setJoinError(err?.message || 'পিসির সাথে কানেক্ট করা যায়নি। কোডটি আবার চেক করুন।');
      } finally {
        if (mountedRef.current) setIsJoining(false);
      }
    },
    [deviceLabelInput]
  );

  // Auto-join when opened directly from PC QR code (?code=XXXXXX)
  useEffect(() => {
    if (initialCode && !session && !autoAttemptedRef.current) {
      autoAttemptedRef.current = true;
      handleJoin(initialCode, deviceLabelInput);
    }
  }, [initialCode, session, deviceLabelInput, handleJoin]);

  // Connect companion Socket.IO once paired
  useEffect(() => {
    if (!session) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      setSocketLive(false);
      return;
    }

    const sock = connectCompanionSocket(session.scannerToken, {
      onConnect: () => {
        if (mountedRef.current) setSocketLive(true);
      },
      onDisconnect: () => {
        if (mountedRef.current) setSocketLive(false);
      },
      onConnectError: () => {
        if (mountedRef.current) setSocketLive(false);
      },
      onSessionClosed: (message) => {
        if (!mountedRef.current) return;
        setSession(null);
        try {
          sessionStorage.removeItem(COMPANION_STORAGE_KEY);
        } catch {}
        setJoinError(message);
      },
    });

    socketRef.current = sock;
    return () => {
      sock.disconnect();
      socketRef.current = null;
      setSocketLive(false);
    };
  }, [session]);

  const sendBarcodeToPc = useCallback(
    async (rawCode: string) => {
      if (!session) return;
      const barcode = rawCode.trim();
      if (!barcode) return;

      const now = Date.now();
      if (lastScanRef.current.code === barcode && now - lastScanRef.current.time < 1350) {
        return;
      }
      lastScanRef.current = { code: barcode, time: now };

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setScanError('অফলাইন সংযোগ: পিসিতে স্ক্যান পাঠাতে Wi-Fi বা মোবাইল ডাটা চালু করুন।');
        return;
      }

      setScanError(null);
      setIsSending(true);
      playSound('beep');
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(60);
        }
      } catch {}

      if (!continuousRef.current) {
        setIsPaused(true);
      }

      const deliverViaHttp = async () => {
        return api.sendCompanionScan(session.scannerToken, barcode);
      };

      try {
        let ackResult: any = null;
        const activeSocket = socketRef.current;

        if (activeSocket && activeSocket.connected) {
          ackResult = await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error('SOCKET_TIMEOUT')), 2500);
            activeSocket.emit('scanner:barcode', { barcode }, (res: any) => {
              clearTimeout(timeout);
              if (res?.success) {
                resolve(res);
              } else {
                reject(new Error(res?.error || 'Scan rejected'));
              }
            });
          }).catch(async (err) => {
            if (err?.message === 'SOCKET_TIMEOUT') {
              return deliverViaHttp();
            }
            throw err;
          });
        } else {
          ackResult = await deliverViaHttp();
        }

        if (mountedRef.current && ackResult) {
          setRecentScans((prev) => [
            {
              id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              barcode: ackResult.barcode || barcode,
              timestamp: ackResult.timestamp || new Date().toISOString(),
              matchedProduct: ackResult.matchedProduct || null,
            },
            ...prev.slice(0, 7),
          ]);
        }
      } catch (err: any) {
        if (mountedRef.current) {
          const rawMsg = String(err?.message || '');
          const isNetErr =
            (typeof navigator !== 'undefined' && !navigator.onLine) ||
            /failed to fetch|network|timeout|abort/i.test(rawMsg);
          const msg = isNetErr
            ? 'নেটওয়ার্ক সংযোগ বিচ্ছিন্ন। সংযোগ ফিরলে আবার স্ক্যান করুন।'
            : rawMsg || 'পিসিতে পাঠাতে সমস্যা হয়েছে।';
          setScanError(msg);
          if (msg.includes('মেয়াদ শেষ') || msg.includes('বন্ধ')) {
            setSession(null);
            try {
              sessionStorage.removeItem(COMPANION_STORAGE_KEY);
            } catch {}
            setJoinError(msg);
          }
        }
      } finally {
        if (mountedRef.current) setIsSending(false);
      }
    },
    [session]
  );

  // Camera lifecycle when paired
  const stopCamera = useCallback(async () => {
    const scanner = scannerRef.current;
    if (scanner) {
      scannerRef.current = null;
      try {
        if (scanner.isScanning) {
          await scanner.stop().catch(() => {});
        }
        scanner.clear();
      } catch {}
    }
    if (mountedRef.current) setIsCameraActive(false);
  }, []);

  const startCamera = useCallback(async () => {
    if (!session) return;
    const el = document.getElementById('mobile-companion-reader');
    if (!el) return;

    try {
      setCameraError(null);
      await stopCamera();

      const html5Qr = new Html5Qrcode('mobile-companion-reader', {
        formatsToSupport: [
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
          Html5QrcodeSupportedFormats.QR_CODE,
        ],
        experimentalFeatures: { useBarCodeDetectorIfSupported: true },
        verbose: false,
      });

      scannerRef.current = html5Qr;

      const config = {
        fps: 20,
        qrbox: (vw: number, vh: number) => {
          const w = vw > 50 ? vw : 300;
          const h = vh > 50 ? vh : 220;
          return {
            width: Math.max(180, Math.floor(w * 0.88)),
            height: Math.max(115, Math.floor(h * 0.72)),
          };
        },
      };

      const onDecoded = (decodedText: string) => {
        if (!mountedRef.current || isPausedRef.current) return;
        sendBarcodeToPc(decodedText);
      };

      try {
        await html5Qr.start({ facingMode }, config, onDecoded, () => {});
      } catch (firstErr) {
        const cams = await Html5Qrcode.getCameras().catch(() => []);
        if (cams.length > 0) {
          const cam =
            facingMode === 'environment'
              ? cams.find((c) => /back|rear|environment/i.test(c.label)) || cams[cams.length - 1]
              : cams[0];
          await html5Qr.start(cam.id, config, onDecoded, () => {});
        } else {
          throw firstErr;
        }
      }

      if (mountedRef.current) setIsCameraActive(true);
    } catch (err: any) {
      if (!mountedRef.current) return;
      setIsCameraActive(false);
      const msg = String(err?.message || '');
      if (msg.includes('NotAllowed') || msg.includes('Permission')) {
        setCameraError('ক্যামেরা পারমিশন দিন (Browser Settings > Allow Camera)।');
      } else if (msg.includes('secure') || msg.includes('https')) {
        setCameraError(
          'ব্রাউজার নিরাপত্তার কারণে HTTP IP-তে ক্যামেরা ব্লক থাকলে নিচের ম্যানুয়াল/USB ইনপুট অথবা HTTPS লিংক ব্যবহার করুন।'
        );
      } else {
        setCameraError('ক্যামেরা চালু করা যায়নি। নিচে ম্যানুয়ালি কোড দিয়েও পিসিতে পাঠাতে পারবেন।');
      }
    }
  }, [session, facingMode, stopCamera, sendBarcodeToPc]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (!session) {
      stopCamera();
      return;
    }
    const timer = setTimeout(() => {
      startCamera();
    }, 200);
    return () => {
      clearTimeout(timer);
      stopCamera();
    };
  }, [session, facingMode, startCamera, stopCamera]);

  const handleToggleTorch = async () => {
    const scanner = scannerRef.current;
    if (!scanner) return;
    try {
      const next = !torchOn;
      await scanner.applyVideoConstraints({ advanced: [{ torch: next } as any] });
      setTorchOn(next);
    } catch {}
  };

  const handleDisconnect = async () => {
    if (session) {
      await api.disconnectCompanionScanner(session.scannerToken);
    }
    setSession(null);
    setRecentScans([]);
    try {
      sessionStorage.removeItem(COMPANION_STORAGE_KEY);
    } catch {}
  };

  const handleManualSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    sendBarcodeToPc(manualCode);
    setManualCode('');
  };

  const latestScan = recentScans[0] || null;

  // ==================== PAIRING SCREEN (NOT YET CONNECTED) ====================
  if (!session) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col justify-between p-4 sm:p-6 font-sans text-slate-900">
        <div className="max-w-md w-full mx-auto space-y-5 pt-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <ScanBarcode className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900 leading-tight">
                ShopPOS মোবাইল স্ক্যানার
              </h1>
              <p className="text-xs text-slate-500">
                পিসির সাথে ফোন কানেক্ট করে লাইভ বারকোড রিডার হিসেবে ব্যবহার করুন
              </p>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-slate-900">পিসি পেয়ারিং কোড দিন</h2>
              <p className="text-xs text-slate-500">
                পিসি স্ক্রিনের স্ক্যানার অপশন থেকে ৬ অক্ষরের কোড দেখুন অথবা QR কোড স্ক্যান করুন।
              </p>
            </div>

            {!isNetworkOnline && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2">
                <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span>অফলাইন মোড: পিসির সাথে লাইভ বারকোড ব্রিজ ব্যবহার করতে Wi-Fi বা USB Tethering সংযোগ চালু করুন।</span>
              </div>
            )}

            {joinError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                <span>{joinError}</span>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleJoin(pairCodeInput, deviceLabelInput);
              }}
              className="space-y-3.5"
            >
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  পেয়ারিং কোড (Pairing Code)
                </label>
                <input
                  type="text"
                  maxLength={10}
                  value={pairCodeInput}
                  onChange={(e) =>
                    setPairCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                  }
                  placeholder="যেমন: AB4K9M"
                  className="w-full px-4 py-3 bg-slate-50 focus:bg-white border border-slate-200 rounded-xl text-center text-xl font-mono font-bold tracking-[0.28em] text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  ফোনের নাম (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={deviceLabelInput}
                  onChange={(e) => setDeviceLabelInput(e.target.value)}
                  placeholder="Counter Phone"
                  className="w-full px-3.5 py-2.5 bg-slate-50 focus:bg-white border border-slate-200 rounded-xl text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <button
                type="submit"
                disabled={isJoining || pairCodeInput.trim().length < 4}
                className="w-full min-h-[46px] bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-sm font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <Smartphone className="w-4 h-4" />
                <span>{isJoining ? 'সংযোগ করা হচ্ছে...' : 'পিসির সাথে কানেক্ট করুন'}</span>
              </button>
            </form>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2 text-xs text-slate-600">
            <div className="flex items-center gap-2 font-bold text-slate-800">
              <Usb className="w-4 h-4 text-blue-600" />
              <span>USB কেবল দিয়ে কানেক্ট করার সহজ নিয়ম</span>
            </div>
            <p className="leading-relaxed">
              ১. USB কেবল দিয়ে ফোন পিসিতে লাগিয়ে ফোনের <strong>USB Tethering</strong> চালু করুন (অথবা একই Wi-Fi/ইন্টারনেটে থাকুন)।
              <br />
              ২. পিসির QR কোড স্ক্যান করলেই সরাসরি এই স্ক্যানার ওপেন হবে — আলাদা লগইন লাগবে না।
            </p>
          </div>
        </div>

        <div className="text-center text-[11px] text-slate-400 pt-6">
          ShopPOS Companion Barcode Bridge
        </div>
      </div>
    );
  }

  // ==================== ACTIVE MOBILE CAMERA BRIDGE ====================
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-900">
      {/* Top Connected Header */}
      <header className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-3 sticky top-0 z-20">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                socketLive ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            <h1 className="text-sm font-bold text-slate-900 truncate">
              {session.storeName}
            </h1>
          </div>
          <p className="text-[11px] text-slate-500 truncate">
            {socketLive ? 'লাইভ সংযুক্ত' : 'HTTP ব্যাকআপ সংযোগ'} · কোড{' '}
            <span className="font-mono font-semibold text-slate-700">{session.pairCode}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={handleDisconnect}
          className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-xs font-semibold text-slate-700 flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>বিচ্ছিন্ন</span>
        </button>
      </header>

      <main className="flex-1 max-w-md w-full mx-auto p-3.5 space-y-3.5">
        {!isNetworkOnline && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2">
            <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <span>নেটওয়ার্ক সংযোগ বিচ্ছিন্ন। সংযোগ ফিরলে পিসিতে স্ক্যান পাঠানো আবার চালু হবে।</span>
          </div>
        )}
        {/* Camera Box */}
        <div className="relative rounded-2xl overflow-hidden bg-slate-950 min-h-[250px] border border-slate-200 flex items-center justify-center">
          <div id="mobile-companion-reader" className="w-full h-full object-cover" />

          {isCameraActive && !cameraError && !isPaused && (
            <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center p-3">
              <div className="w-[88%] h-36 border-2 border-blue-400/90 rounded-2xl relative">
                <div className="w-full h-0.5 bg-red-500/80 absolute top-1/2 -translate-y-1/2 animate-pulse" />
              </div>
              <span className="mt-2.5 text-[11px] text-white/95 bg-black/65 px-3 py-1 rounded-full font-medium">
                বারকোড ক্যামেরার সামনে ধরুন
              </span>
            </div>
          )}

          {isPaused && (
            <div className="absolute inset-0 bg-slate-900/75 flex flex-col items-center justify-center p-4 text-center text-white space-y-3">
              <CheckCircle2 className="w-9 h-9 text-emerald-400" />
              <p className="text-xs font-semibold">স্ক্যান পিসিতে পাঠানো হয়েছে</p>
              <button
                type="button"
                onClick={() => setIsPaused(false)}
                className="min-h-[42px] px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>পরবর্তী বারকোড স্ক্যান করুন</span>
              </button>
            </div>
          )}

          {cameraError && (
            <div className="absolute inset-0 bg-slate-900/95 flex flex-col items-center justify-center p-5 text-center text-white space-y-3">
              <AlertCircle className="w-8 h-8 text-amber-400" />
              <p className="text-xs text-slate-200 leading-relaxed">{cameraError}</p>
              <button
                type="button"
                onClick={startCamera}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                ক্যামেরা পুনরায় চালু করুন
              </button>
            </div>
          )}
        </div>

        {/* Camera Controls */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={handleToggleTorch}
            className={`min-h-[42px] px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              torchOn
                ? 'bg-amber-50 border-amber-300 text-amber-800'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {torchOn ? <Zap className="w-4 h-4 text-amber-600" /> : <ZapOff className="w-4 h-4" />}
            <span>ফ্ল্যাশ</span>
          </button>

          <button
            type="button"
            onClick={() => setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))}
            className="min-h-[42px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>ক্যামেরা</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !continuousMode;
              setContinuousMode(next);
              if (next) setIsPaused(false);
            }}
            className={`min-h-[42px] px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              continuousMode
                ? 'bg-blue-50 border-blue-200 text-blue-700'
                : 'bg-white border-slate-200 text-slate-700'
            }`}
          >
            {continuousMode ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            <span>{continuousMode ? 'একটানা স্ক্যান' : 'একটি স্ক্যান'}</span>
          </button>
        </div>

        {/* Manual Code Input Fallback */}
        <form onSubmit={handleManualSend} className="flex gap-2">
          <input
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="ম্যানুয়াল বারকোড লিখে পিসিতে পাঠান..."
            className="flex-1 min-h-[44px] px-3.5 bg-white border border-slate-200 rounded-xl text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={isSending || !manualCode.trim()}
            className="min-h-[44px] px-4 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>পাঠান</span>
          </button>
        </form>

        {scanError && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{scanError}</span>
          </div>
        )}

        {/* Latest Scan Feedback */}
        {latestScan && (
          <div className="bg-white border border-emerald-200 rounded-2xl p-3.5 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-emerald-700 font-semibold">
              <span className="flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                পিসিতে পাঠানো হয়েছে
              </span>
              <span className="font-mono text-slate-400">
                {new Date(latestScan.timestamp).toLocaleTimeString()}
              </span>
            </div>

            {latestScan.matchedProduct ? (
              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate">
                    {latestScan.matchedProduct.name}
                  </p>
                  <p className="text-xs font-mono text-slate-500">
                    {latestScan.barcode} · স্টক: {latestScan.matchedProduct.stock}{' '}
                    {latestScan.matchedProduct.unit}
                  </p>
                </div>
                <div className="text-right shrink-0 font-mono tabular-nums font-bold text-sm text-blue-600">
                  ৳{latestScan.matchedProduct.price.toLocaleString()}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 pt-1 text-xs text-slate-600">
                <Package className="w-4 h-4 text-slate-400 shrink-0" />
                <span>
                  বারকোড <strong className="font-mono text-slate-900">{latestScan.barcode}</strong>{' '}
                  পিসিতে পাঠানো হয়েছে (নতুন/অজানা পণ্য)
                </span>
              </div>
            )}
          </div>
        )}

        {/* Recent History */}
        {recentScans.length > 1 && (
          <div className="bg-white border border-slate-200 rounded-2xl p-3 space-y-2">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
              সাম্প্রতিক স্ক্যান ({recentScans.length})
            </p>
            <div className="divide-y divide-slate-100">
              {recentScans.slice(1, 5).map((item) => (
                <div key={item.id} className="py-1.5 flex items-center justify-between text-xs gap-2">
                  <span className="font-medium text-slate-700 truncate">
                    {item.matchedProduct ? item.matchedProduct.name : 'অজানা বারকোড'}
                  </span>
                  <span className="font-mono text-slate-500 shrink-0">{item.barcode}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Network hint */}
        <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400 pt-1">
          {socketLive ? (
            <>
              <Wifi className="w-3.5 h-3.5 text-emerald-500" />
              <span>রিয়েল-টাইম সংযোগ সক্রিয়</span>
            </>
          ) : (
            <>
              <WifiOff className="w-3.5 h-3.5 text-amber-500" />
              <span>রিয়েল-টাইম পুনঃসংযোগ চেষ্টা চলছে</span>
            </>
          )}
        </div>
      </main>
    </div>
  );
};
