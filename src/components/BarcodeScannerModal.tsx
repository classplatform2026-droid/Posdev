import React, { useState, useEffect, useRef } from 'react';
import {
  Camera,
  CameraOff,
  ScanBarcode,
  X,
  Check,
  AlertCircle,
  Plus,
  Minus,
  RotateCcw,
  Search,
  Zap,
  ZapOff,
  Smartphone,
  Usb,
  Copy,
  RefreshCw,
  CheckCircle2,
  Unplug,
  Globe,
} from 'lucide-react';
import QRCode from 'qrcode';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { usePos } from '../context/PosContext';
import { useScannerBridge } from '../context/ScannerBridgeContext';
import { Product } from '../types';
import { ProductThumb } from './ProductThumb';
import { playSound } from '../utils/sound';

interface BarcodeScannerModalProps {
  onClose: () => void;
  onScanCode?: (code: string) => void;
  title?: string;
  subtitle?: string;
}

type HubTab = 'bridge' | 'camera' | 'usb_guide';

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  onClose,
  onScanCode,
  title,
  subtitle,
}) => {
  const { products, addToCart, storeInfo } = usePos();
  const {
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
    ensurePairing,
    disconnectPairing,
    registerTargetHandler,
    getPairingUrl,
    isLocalhostOrigin,
  } = useScannerBridge();

  const [activeTab, setActiveTab] = useState<HubTab>(() => {
    if (isPhoneConnected) return 'bridge';
    if (typeof window !== 'undefined' && window.innerWidth >= 768) return 'bridge';
    return 'camera';
  });

  // QR Code Data URL state
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);

  // USB Guide live test state
  const [usbTestScan, setUsbTestScan] = useState<{
    barcode: string;
    source: string;
    timestamp: string;
  } | null>(null);

  // Manual entry inside Local Camera tab
  const [showManualInput, setShowManualInput] = useState(false);
  const [manualCode, setManualCode] = useState('');

  // Camera scanning states
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchOn, setTorchOn] = useState(false);

  // Scanned item state (Local Camera tab)
  const [scannedCode, setScannedCode] = useState<string | null>(null);
  const [scannedProduct, setScannedProduct] = useState<Product | null>(null);
  const [scanQuantity, setScanQuantity] = useState<number>(1);
  const [addedSuccess, setAddedSuccess] = useState(false);
  const [notFoundCode, setNotFoundCode] = useState<string | null>(null);
  const [lastScannedTime, setLastScannedTime] = useState<number>(0);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const isComponentMounted = useRef<boolean>(true);
  const pairingUrl = getPairingUrl();

  // Ensure pairing exists when Mobile Bridge tab is opened
  useEffect(() => {
    if (activeTab === 'bridge' && !pairing && !isCreatingPairing) {
      ensurePairing(false);
    }
  }, [activeTab, pairing, isCreatingPairing, ensurePairing]);

  // Generate QR image whenever pairingUrl changes
  useEffect(() => {
    if (!pairingUrl) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(pairingUrl, {
      width: 220,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [pairingUrl]);

  // Register live USB test target while USB Guide tab is open
  useEffect(() => {
    if (activeTab !== 'usb_guide') return;
    return registerTargetHandler('usb_test', (ev) => {
      playSound('beep');
      setUsbTestScan({
        barcode: ev.barcode,
        source: ev.source,
        timestamp: ev.timestamp,
      });
    });
  }, [activeTab, registerTargetHandler]);

  // If modal was opened specifically for a form field (`onScanCode` provided), accept bridge scans directly
  useEffect(() => {
    if (!onScanCode) return;
    return registerTargetHandler('product_form', (ev) => {
      playSound('beep');
      onScanCode(ev.barcode);
      onClose();
    });
  }, [onScanCode, onClose, registerTargetHandler]);

  // Match product by barcode or SKU
  const findProductByCode = (rawCode: string): Product | null => {
    const trimmed = rawCode.trim().toLowerCase();
    if (!trimmed) return null;
    return (
      products.find(
        (p) =>
          (p.barcode && p.barcode.toLowerCase() === trimmed) ||
          (p.sku && p.sku.toLowerCase() === trimmed)
      ) || null
    );
  };

  // Process detected barcode (Local Camera tab)
  const handleBarcodeDetected = (decodedText: string) => {
    const now = Date.now();
    if (decodedText === scannedCode && now - lastScannedTime < 1500) {
      return;
    }

    setLastScannedTime(now);
    setScannedCode(decodedText);
    playSound('beep');

    if (onScanCode) {
      setAddedSuccess(true);
      setTimeout(() => {
        if (isComponentMounted.current) {
          onScanCode(decodedText);
          onClose();
        }
      }, 300);
      return;
    }

    const matched = findProductByCode(decodedText);
    if (matched) {
      setScannedProduct(matched);
      setScanQuantity(1);
      setNotFoundCode(null);
      setAddedSuccess(false);
    } else {
      setScannedProduct(null);
      setNotFoundCode(decodedText);
      setAddedSuccess(false);
    }
  };

  const stopCamera = async () => {
    const scanner = scannerRef.current;
    if (scanner) {
      scannerRef.current = null;
      try {
        if (scanner.isScanning) {
          await scanner.stop().catch(() => {});
        }
        try {
          scanner.clear();
        } catch {}
      } catch {}
    }
    if (isComponentMounted.current) {
      setIsScanning(false);
    }
  };

  const startCamera = async () => {
    const readerElement = document.getElementById('barcode-camera-reader');
    if (!readerElement) return;

    try {
      setCameraError(null);
      await stopCamera();

      const html5QrCode = new Html5Qrcode('barcode-camera-reader', {
        formatsToSupport: [
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
          Html5QrcodeSupportedFormats.QR_CODE,
        ],
        experimentalFeatures: {
          useBarCodeDetectorIfSupported: true,
        },
        verbose: false,
      });

      scannerRef.current = html5QrCode;

      const config = {
        fps: 20,
        qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
          const w = viewfinderWidth && viewfinderWidth > 50 ? viewfinderWidth : 320;
          const h = viewfinderHeight && viewfinderHeight > 50 ? viewfinderHeight : 240;
          const width = Math.max(180, Math.floor(w * 0.9));
          const height = Math.max(120, Math.floor(h * 0.82));
          return { width, height };
        },
      };

      try {
        await html5QrCode.start(
          { facingMode },
          config,
          (decodedText) => {
            if (isComponentMounted.current) {
              handleBarcodeDetected(decodedText);
            }
          },
          () => {}
        );
      } catch (firstErr: any) {
        const cameras = await Html5Qrcode.getCameras().catch(() => []);
        if (cameras && cameras.length > 0) {
          const selectedCam =
            facingMode === 'environment'
              ? cameras.find(
                  (c) =>
                    c.label.toLowerCase().includes('back') ||
                    c.label.toLowerCase().includes('rear') ||
                    c.label.toLowerCase().includes('environment')
                ) || cameras[cameras.length - 1]
              : cameras[0];

          await html5QrCode.start(
            selectedCam.id,
            config,
            (decodedText) => {
              if (isComponentMounted.current) {
                handleBarcodeDetected(decodedText);
              }
            },
            () => {}
          );
        } else {
          throw firstErr;
        }
      }

      if (isComponentMounted.current) {
        setIsScanning(true);
      }
    } catch (err: any) {
      if (isComponentMounted.current) {
        setIsScanning(false);
        const errMsg = err?.message || '';
        if (errMsg.includes('NotAllowedError') || errMsg.includes('Permission')) {
          setCameraError('ক্যামেরা পারমিশন অনুমতি দিন (Browser Settings > Allow Camera)।');
        } else if (errMsg.includes('NotFoundError') || errMsg.includes('no camera')) {
          setCameraError('ডিভাইসে কোনো সক্রিয় ক্যামেরা পাওয়া যায়নি।');
        } else {
          setCameraError('ক্যামেরা চালু করতে সমস্যা হয়েছে। মোবাইল ব্রিজ বা ম্যানুয়াল কোড ব্যবহার করুন।');
        }
      }
    }
  };

  useEffect(() => {
    isComponentMounted.current = true;
    return () => {
      isComponentMounted.current = false;
      stopCamera();
    };
  }, []);

  // Only run local camera while the Local Camera tab is selected
  useEffect(() => {
    if (activeTab !== 'camera') {
      stopCamera();
      return;
    }
    const timer = setTimeout(() => {
      startCamera();
    }, 150);
    return () => {
      clearTimeout(timer);
      stopCamera();
    };
  }, [activeTab, facingMode]);

  const handleToggleCamera = () => {
    setTorchOn(false);
    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
  };

  const handleToggleTorch = async () => {
    const scanner = scannerRef.current;
    if (!scanner) return;
    try {
      const next = !torchOn;
      await scanner.applyVideoConstraints({
        advanced: [{ torch: next } as any],
      });
      setTorchOn(next);
    } catch {}
  };

  const handleAddToCart = () => {
    if (!scannedProduct || scannedProduct.stock <= 0) return;

    addToCart(scannedProduct, scanQuantity);
    playSound('beep');
    setAddedSuccess(true);

    setTimeout(() => {
      if (isComponentMounted.current) {
        setScannedProduct(null);
        setScannedCode(null);
        setAddedSuccess(false);
        setScanQuantity(1);
      }
    }, 1100);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = manualCode.trim();
    if (!code) return;
    if (onScanCode) {
      onScanCode(code);
      onClose();
      return;
    }
    handleBarcodeDetected(code);
    setManualCode('');
  };

  const handleCopyPairingLink = async () => {
    if (!pairingUrl) return;
    try {
      await navigator.clipboard.writeText(pairingUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {}
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden flex flex-col max-h-[92vh] animate-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-4 py-3 bg-white border-b border-slate-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <ScanBarcode className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm text-slate-900 truncate">
                {title || 'বারকোড স্ক্যানার ও মোবাইল ব্রিজ'}
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                {subtitle ||
                  (onScanCode
                    ? 'মোবাইল বা ক্যামেরা দিয়ে স্ক্যান করে বারকোড ইনপুট দিন'
                    : 'ফোন বা USB স্ক্যানার কানেক্ট করে লাইভ বিক্রি করুন')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {activeTab === 'camera' && (
              <>
                <button
                  type="button"
                  onClick={handleToggleTorch}
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                    torchOn
                      ? 'text-amber-500 bg-amber-50 border border-amber-200'
                      : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                  }`}
                  title={torchOn ? 'ফ্ল্যাশলাইট বন্ধ করুন' : 'ফ্ল্যাশলাইট চালু করুন'}
                >
                  {torchOn ? <Zap className="w-4 h-4 fill-amber-500" /> : <ZapOff className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={handleToggleCamera}
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                  title="ক্যামেরা পরিবর্তন করুন"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 3-Tab Switcher */}
        <div className="px-4 pt-3 pb-1 bg-white border-b border-slate-100 shrink-0">
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('bridge')}
              className={`py-1.5 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'bridge'
                  ? 'bg-white text-blue-600 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>ফোন কানেক্ট</span>
              {isPhoneConnected && (
                <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('camera')}
              className={`py-1.5 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'camera'
                  ? 'bg-white text-blue-600 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>লোকাল ক্যামেরা</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('usb_guide')}
              className={`py-1.5 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'usb_guide'
                  ? 'bg-white text-blue-600 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Usb className="w-3.5 h-3.5" />
              <span>USB কেবল গাইড</span>
            </button>
          </div>
        </div>

        {/* Tab Body */}
        <div className="p-4 overflow-y-auto space-y-3.5 flex-1">
          {/* ==================== TAB 1: MOBILE BRIDGE ==================== */}
          {activeTab === 'bridge' && (
            <div className="space-y-3.5">
              {/* Connection Status Banner */}
              <div
                className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                  isPhoneConnected
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      isPhoneConnected
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white border border-slate-200 text-slate-500'
                    }`}
                  >
                    {isPhoneConnected ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <Smartphone className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">
                      {isPhoneConnected
                        ? `মোবাইল সংযুক্ত: ${connectedDeviceLabel || 'Mobile Camera'}`
                        : 'মোবাইল সংযোগের অপেক্ষায়...'}
                    </p>
                    <p className="text-[11px] opacity-80 truncate">
                      {isPhoneConnected
                        ? 'ফোন থেকে স্ক্যান করলেই সরাসরি পিসিতে পপআপ আসবে'
                        : 'নিচের QR কোড ফোন ক্যামেরা দিয়ে স্ক্যান করুন অথবা কোড দিন'}
                    </p>
                  </div>
                </div>

                {isPhoneConnected && pairing && (
                  <button
                    type="button"
                    onClick={disconnectPairing}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-emerald-300 hover:bg-rose-50 hover:border-rose-300 hover:text-rose-700 text-xs font-semibold flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
                  >
                    <Unplug className="w-3.5 h-3.5" />
                    <span>বিচ্ছিন্ন</span>
                  </button>
                )}
              </div>

              {pairingError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{pairingError}</span>
                </div>
              )}

              {/* QR & Pairing Code Card */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row items-center gap-4">
                <div className="w-40 h-40 rounded-xl bg-white border border-slate-200 p-2 flex items-center justify-center shrink-0">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="মোবাইল স্ক্যানার পেয়ারিং QR কোড"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="text-xs text-slate-400 text-center">
                      {isCreatingPairing ? 'QR তৈরি হচ্ছে...' : 'QR পাওয়া যায়নি'}
                    </div>
                  )}
                </div>

                <div className="flex-1 w-full space-y-3 text-center sm:text-left">
                  <div>
                    <span className="text-[11px] font-semibold text-slate-500 block">
                      ৬ অক্ষরের পেয়ারিং কোড
                    </span>
                    <div className="mt-1 flex items-center justify-center sm:justify-start gap-2">
                      <span className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl font-mono tabular-nums text-lg font-bold tracking-[0.2em] text-slate-900">
                        {pairing?.pairCode || '------'}
                      </span>
                      <button
                        type="button"
                        onClick={() => ensurePairing(true)}
                        disabled={isCreatingPairing}
                        title="নতুন কোড তৈরি করুন"
                        className="p-2 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-slate-600 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-4 h-4 ${isCreatingPairing ? 'animate-spin' : ''}`}
                        />
                      </button>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    ফোন ও পিসি এক <strong>USB Tethering</strong> অথবা যেকোনো ইন্টারনেট সংযোগে থাকলে
                    ফোনে <span className="font-mono text-slate-700">/scan</span> ওপেন করে কোড দিলেই যুক্ত হবে।
                  </p>

                  <div className="flex flex-wrap gap-2 justify-center sm:justify-start">
                    <button
                      type="button"
                      onClick={handleCopyPairingLink}
                      disabled={!pairingUrl}
                      className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="text-emerald-700">লিংক কপি হয়েছে</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>স্ক্যানার লিংক কপি</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Localhost IP helper when running locally on PC */}
              {isLocalhostOrigin && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-2">
                  <div className="flex items-start gap-2 text-xs text-amber-900">
                    <Globe className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">পিসি localhost-এ চলছে</p>
                      <p className="text-[11px] text-amber-800 mt-0.5">
                        মোবাইল থেকে <span className="font-mono">localhost</span> খুলবে না। USB Tethering বা
                        Wi-Fi দিয়ে চালালে নিচে আপনার পিসির IPv4 ঠিকানা লিখুন (যেমন{' '}
                        <span className="font-mono">192.168.42.10</span>):
                      </p>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={customLanHost}
                    onChange={(e) => setCustomLanHost(e.target.value)}
                    placeholder="উদাহরণ: 192.168.42.10 বা 192.168.0.105"
                    className="w-full px-3 py-1.5 bg-white border border-amber-300 rounded-lg text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>
              )}

              {/* Latest received scan preview */}
              {lastScan && (
                <div className="p-2.5 bg-blue-50/70 border border-blue-200 rounded-xl flex items-center justify-between text-xs">
                  <span className="text-blue-900 font-medium truncate">
                    সর্বশেষ প্রাপ্ত স্ক্যান ({lastScan.deviceLabel})
                  </span>
                  <span className="font-mono font-bold text-blue-700 shrink-0">
                    {lastScan.barcode}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* ==================== TAB 2: LOCAL CAMERA ==================== */}
          {activeTab === 'camera' && (
            <div className="space-y-3">
              <div className="relative rounded-2xl overflow-hidden bg-slate-950 min-h-[240px] sm:min-h-[270px] flex items-center justify-center border border-slate-200">
                <div id="barcode-camera-reader" className="w-full h-full object-cover" />

                {isScanning && !cameraError && (
                  <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center p-3">
                    <div className="w-[88%] max-w-sm h-36 sm:h-40 border-2 border-blue-400/90 rounded-2xl relative shadow-lg shadow-blue-500/10">
                      <div className="w-full h-0.5 bg-red-500/80 absolute top-1/2 -translate-y-1/2 animate-pulse shadow-sm shadow-red-500" />
                    </div>
                    <span className="mt-2.5 text-[10px] text-white/90 bg-black/60 px-3 py-1 rounded-full font-medium backdrop-blur-xs">
                      বারকোড ফ্রেমের ভেতরে ধরুন
                    </span>
                  </div>
                )}

                {cameraError && (
                  <div className="absolute inset-0 bg-slate-900/90 flex flex-col items-center justify-center p-4 text-center text-white space-y-2.5">
                    <CameraOff className="w-8 h-8 text-rose-400" />
                    <p className="text-xs text-slate-300 max-w-xs">{cameraError}</p>
                    <div className="flex flex-wrap gap-2 justify-center">
                      <button
                        type="button"
                        onClick={startCamera}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                      >
                        আবার চেষ্টা করুন
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('bridge')}
                        className="px-3 py-1.5 bg-white text-slate-900 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                      >
                        মোবাইল কানেক্ট করুন
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Manual Entry toggle */}
              <div className="pt-1">
                {!showManualInput ? (
                  <button
                    type="button"
                    onClick={() => setShowManualInput(true)}
                    className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Search className="w-3 h-3" />
                    <span>ম্যানুয়ালি বারকোড বা SKU লিখুন</span>
                  </button>
                ) : (
                  <form onSubmit={handleManualSubmit} className="flex gap-2">
                    <input
                      type="text"
                      autoFocus
                      value={manualCode}
                      onChange={(e) => setManualCode(e.target.value)}
                      placeholder="বারকোড বা SKU নম্বর লিখুন..."
                      className="flex-1 px-3 py-2 bg-slate-50 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono"
                    />
                    <button
                      type="submit"
                      className="px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                    >
                      খুঁজুন
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowManualInput(false)}
                      className="p-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </form>
                )}
              </div>

              {notFoundCode && !scannedProduct && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
                  <span>
                    বারকোড <strong className="font-mono">{notFoundCode}</strong> দিয়ে কোনো পণ্য পাওয়া যায়নি।
                  </span>
                </div>
              )}

              {scannedProduct && (
                <div className="p-3.5 bg-blue-50/50 border border-blue-200 rounded-xl space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ProductThumb
                        iconType={scannedProduct.iconType}
                        name={scannedProduct.name}
                        category={scannedProduct.category}
                        color={scannedProduct.color}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <h4 className="font-bold text-slate-900 text-xs sm:text-sm truncate">
                          {scannedProduct.name}
                        </h4>
                        <p className="text-[11px] text-slate-500 font-mono">
                          {scannedProduct.barcode || scannedProduct.sku}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="font-bold text-slate-900 text-sm font-mono tabular-nums">
                        {storeInfo.currency} {scannedProduct.price}
                      </span>
                      <p className="text-[10px] text-slate-500">
                        স্টক: {scannedProduct.stock} {scannedProduct.unit || 'টি'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1 border-t border-blue-100">
                    <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setScanQuantity((q) => Math.max(1, q - 1))}
                        className="w-7 h-7 rounded text-slate-600 hover:bg-slate-100 flex items-center justify-center font-bold text-xs cursor-pointer"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-7 text-center font-bold text-xs text-slate-800 font-mono">
                        {scanQuantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => setScanQuantity((q) => Math.min(scannedProduct.stock, q + 1))}
                        className="w-7 h-7 rounded text-slate-600 hover:bg-slate-100 flex items-center justify-center font-bold text-xs cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={scannedProduct.stock <= 0 || addedSuccess}
                      onClick={handleAddToCart}
                      className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        addedSuccess
                          ? 'bg-emerald-600 text-white'
                          : 'bg-blue-600 hover:bg-blue-700 text-white shadow-xs'
                      }`}
                    >
                      {addedSuccess ? (
                        <>
                          <Check className="w-4 h-4" />
                          <span>কার্টে যোগ হয়েছে!</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-4 h-4" />
                          <span>
                            কার্টে যোগ করুন ({storeInfo.currency} {scannedProduct.price * scanQuantity})
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ==================== TAB 3: USB CABLE GUIDE ==================== */}
          {activeTab === 'usb_guide' && (
            <div className="space-y-3.5">
              {/* Global USB Keyboard-Wedge Toggle */}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">
                    USB Keyboard-Wedge অটো-লিসেনার
                  </p>
                  <p className="text-[11px] text-slate-500">
                    হার্ডওয়্যার USB স্ক্যানার বা মোবাইল USB Keyboard অ্যাপ থেকে স্ক্যান স্বয়ংক্রিয়ভাবে ধরবে
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setUsbWedgeEnabled(!usbWedgeEnabled)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors shrink-0 cursor-pointer ${
                    usbWedgeEnabled
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-slate-600 border-slate-300'
                  }`}
                >
                  {usbWedgeEnabled ? 'চালু আছে' : 'বন্ধ আছে'}
                </button>
              </div>

              {/* Method 1: USB Tethering */}
              <div className="p-3.5 bg-white border border-slate-200 rounded-xl space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-slate-900">
                    পদ্ধতি ১: USB কেবল + ফোনের ক্যামেরা (কোনো থার্ড-পার্টি অ্যাপ ছাড়া)
                  </h4>
                  <button
                    type="button"
                    onClick={() => setActiveTab('bridge')}
                    className="text-[11px] font-bold text-blue-600 hover:underline shrink-0 cursor-pointer"
                  >
                    QR দেখুন →
                  </button>
                </div>
                <ol className="text-xs text-slate-600 space-y-1 list-decimal list-inside leading-relaxed">
                  <li>USB ডাটা কেবল দিয়ে মোবাইল ও পিসি সংযুক্ত করুন।</li>
                  <li>
                    মোবাইলের <strong>Settings &gt; Hotspot &amp; Tethering &gt; USB Tethering</strong> চালু করুন।
                  </li>
                  <li>
                    <strong>ফোন কানেক্ট</strong> ট্যাবের QR কোড মোবাইল ক্যামেরায় স্ক্যান করুন — ফোনই পিসির লাইভ স্ক্যানার হয়ে যাবে!
                  </li>
                </ol>
              </div>

              {/* Method 2: USB Keyboard-Wedge App / Hardware USB */}
              <div className="p-3.5 bg-white border border-slate-200 rounded-xl space-y-2">
                <h4 className="text-xs font-bold text-slate-900">
                  পদ্ধতি ২: USB Keyboard-Wedge অ্যাপ বা আসল USB স্ক্যানার
                </h4>
                <ol className="text-xs text-slate-600 space-y-1 list-decimal list-inside leading-relaxed">
                  <li>
                    পিসিতে USB বারকোড স্ক্যানার লাগান অথবা মোবাইলে USB HID/Keyboard-Wedge স্ক্যানার অ্যাপ কানেক্ট করুন।
                  </li>
                  <li>
                    যেকোনো বারকোড স্ক্যান করলেই <span className="font-mono">POS Checkout</span> ও{' '}
                    <span className="font-mono">পণ্য যোগ/সম্পাদনা</span> ফর্মে স্বয়ংক্রিয়ভাবে পপআপ আসবে।
                  </li>
                </ol>
              </div>

              {/* Live Test Box */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">USB / মোবাইল লাইভ টেস্ট বক্স</span>
                  <span className="text-[11px] text-slate-500">এখনই একটি বারকোড স্ক্যান করে দেখুন</span>
                </div>
                {usbTestScan ? (
                  <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between text-xs text-emerald-900">
                    <span className="flex items-center gap-1.5 font-semibold">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      স্ক্যান পাওয়া গেছে ({usbTestScan.source === 'mobile_bridge' ? 'মোবাইল' : 'USB'})
                    </span>
                    <span className="font-mono font-bold">{usbTestScan.barcode}</span>
                  </div>
                ) : (
                  <div className="p-3 bg-white border border-dashed border-slate-300 rounded-lg text-center text-xs text-slate-400">
                    কোনো স্ক্যানের জন্য অপেক্ষা করছে...
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
          <span>
            {activeTab === 'bridge'
              ? 'কানেক্ট থাকলে এই উইন্ডো বন্ধ করলেও লাইভ স্ক্যান চালু থাকবে'
              : activeTab === 'usb_guide'
              ? 'USB স্ক্যানার ও মোবাইল ব্রিজ একসাথে কাজ করে'
              : onScanCode
              ? 'বারকোড রিড হলে স্বয়ংক্রিয়ভাবে ফর্মে সেট হবে'
              : 'পণ্য স্ক্যান হলে বিস্তারিত দেখে কার্টে যোগ করুন'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-700 hover:text-slate-900 font-semibold cursor-pointer"
          >
            বন্ধ করুন
          </button>
        </div>
      </div>
    </div>
  );
};
