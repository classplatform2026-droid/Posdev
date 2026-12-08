import React, { useState, useEffect, useRef } from 'react';
import {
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
  Copy,
  RefreshCw,
  CheckCircle2,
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

  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [showHostInput, setShowHostInput] = useState(false);

  const [usbTestScan, setUsbTestScan] = useState<{
    barcode: string;
    source: string;
  } | null>(null);

  const [showManualInput, setShowManualInput] = useState(false);
  const [manualCode, setManualCode] = useState('');

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchOn, setTorchOn] = useState(false);

  const [scannedCode, setScannedCode] = useState<string | null>(null);
  const [scannedProduct, setScannedProduct] = useState<Product | null>(null);
  const [scanQuantity, setScanQuantity] = useState<number>(1);
  const [addedSuccess, setAddedSuccess] = useState(false);
  const [notFoundCode, setNotFoundCode] = useState<string | null>(null);
  const [lastScannedTime, setLastScannedTime] = useState<number>(0);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const isComponentMounted = useRef<boolean>(true);
  const pairingUrl = getPairingUrl();

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onClose]);

  useEffect(() => {
    if (activeTab === 'bridge' && !pairing && !isCreatingPairing) {
      ensurePairing(false);
    }
  }, [activeTab, pairing, isCreatingPairing, ensurePairing]);

  useEffect(() => {
    if (!pairingUrl) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(pairingUrl, {
      width: 200,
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

  useEffect(() => {
    if (activeTab !== 'usb_guide') return;
    return registerTargetHandler('usb_test', (ev) => {
      playSound('beep');
      setUsbTestScan({
        barcode: ev.barcode,
        source: ev.source,
      });
    });
  }, [activeTab, registerTargetHandler]);

  useEffect(() => {
    if (!onScanCode) return;
    return registerTargetHandler('product_form', (ev) => {
      playSound('beep');
      onScanCode(ev.barcode);
      onClose();
    });
  }, [onScanCode, onClose, registerTargetHandler]);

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
      }, 280);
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
          return {
            width: Math.max(180, Math.floor(w * 0.9)),
            height: Math.max(120, Math.floor(h * 0.82)),
          };
        },
      };

      try {
        await html5QrCode.start(
          { facingMode },
          config,
          (decodedText) => {
            if (isComponentMounted.current) handleBarcodeDetected(decodedText);
          },
          () => {}
        );
      } catch (firstErr: any) {
        const cameras = await Html5Qrcode.getCameras().catch(() => []);
        if (cameras && cameras.length > 0) {
          const selectedCam =
            facingMode === 'environment'
              ? cameras.find((c) => /back|rear|environment/i.test(c.label)) ||
                cameras[cameras.length - 1]
              : cameras[0];

          await html5QrCode.start(
            selectedCam.id,
            config,
            (decodedText) => {
              if (isComponentMounted.current) handleBarcodeDetected(decodedText);
            },
            () => {}
          );
        } else {
          throw firstErr;
        }
      }

      if (isComponentMounted.current) setIsScanning(true);
    } catch (err: any) {
      if (isComponentMounted.current) {
        setIsScanning(false);
        const errMsg = err?.message || '';
        if (errMsg.includes('NotAllowedError') || errMsg.includes('Permission')) {
          setCameraError('ক্যামেরা পারমিশন দিন (Browser Settings > Allow Camera)।');
        } else if (errMsg.includes('NotFoundError') || errMsg.includes('no camera')) {
          setCameraError('কোনো ক্যামেরা পাওয়া যায়নি। মোবাইল ট্যাব ব্যবহার করুন।');
        } else {
          setCameraError('ক্যামেরা চালু হয়নি। মোবাইল ট্যাব বা ম্যানুয়াল কোড ব্যবহার করুন।');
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

  const handleToggleTorch = async () => {
    const scanner = scannerRef.current;
    if (!scanner) return;
    try {
      const next = !torchOn;
      await scanner.applyVideoConstraints({ advanced: [{ torch: next } as any] });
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
    }, 1000);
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
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {}
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <div className="bg-white rounded-2xl shadow-lg border border-slate-200 w-full max-w-md overflow-hidden flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-150">
        {/* Minimal Header */}
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <ScanBarcode className="w-4 h-4 text-blue-600 shrink-0" />
            <h3 className="font-semibold text-sm text-slate-900 truncate">
              {title || 'বারকোড স্ক্যানার'}
            </h3>
            {isPhoneConnected && (
              <span className="text-xs text-emerald-700 font-medium truncate">
                · মোবাইল যুক্ত
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {activeTab === 'camera' && (
              <>
                <button
                  type="button"
                  onClick={handleToggleTorch}
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                    torchOn ? 'text-amber-600 bg-amber-50' : 'text-slate-400 hover:text-slate-700'
                  }`}
                  title={torchOn ? 'ফ্ল্যাশ বন্ধ' : 'ফ্ল্যাশ চালু'}
                >
                  {torchOn ? <Zap className="w-4 h-4" /> : <ZapOff className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTorchOn(false);
                    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
                  }}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg transition-colors cursor-pointer"
                  title="ক্যামেরা পরিবর্তন"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="বন্ধ করুন"
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Minimal Underline Tabs */}
        <div className="px-4 border-b border-slate-200 flex items-center gap-6 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('bridge')}
            className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'bridge'
                ? 'border-blue-600 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            মোবাইল ব্রিজ
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('camera')}
            className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'camera'
                ? 'border-blue-600 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            ক্যামেরা
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('usb_guide')}
            className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'usb_guide'
                ? 'border-blue-600 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            USB গাইড
          </button>
        </div>

        {/* Content */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1">
          {/* TAB 1: MOBILE BRIDGE */}
          {activeTab === 'bridge' && (
            <div className="space-y-4">
              {/* Quiet Status Line */}
              <div className="flex items-center justify-between gap-2 text-xs">
                <span
                  className={`flex items-center gap-1.5 font-medium truncate ${
                    isPhoneConnected ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  {isPhoneConnected ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="truncate">
                        সংযুক্ত: {connectedDeviceLabel || 'Mobile'}
                      </span>
                    </>
                  ) : (
                    <span>ফোন দিয়ে QR স্ক্যান করুন অথবা নিচের কোড দিন</span>
                  )}
                </span>

                {isPhoneConnected && pairing && (
                  <button
                    type="button"
                    onClick={disconnectPairing}
                    className="text-xs font-semibold text-rose-600 hover:text-rose-700 shrink-0 cursor-pointer"
                  >
                    বিচ্ছিন্ন করুন
                  </button>
                )}
              </div>

              {pairingError && (
                <p className="text-xs text-rose-600 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{pairingError}</span>
                </p>
              )}

              {/* Clean QR + Code Split */}
              <div className="flex flex-col sm:flex-row items-center gap-5 py-1">
                <div className="w-36 h-36 rounded-xl border border-slate-200 p-2 bg-white flex items-center justify-center shrink-0">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="মোবাইল পেয়ারিং QR কোড"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-slate-400">
                      {isCreatingPairing ? 'তৈরি হচ্ছে...' : 'QR নেই'}
                    </span>
                  )}
                </div>

                <div className="flex-1 w-full space-y-3 text-center sm:text-left">
                  <div>
                    <span className="text-[11px] text-slate-500 block">পেয়ারিং কোড</span>
                    <div className="mt-1 flex items-center justify-center sm:justify-start gap-2">
                      <span className="font-mono tabular-nums text-2xl font-bold tracking-[0.18em] text-slate-900">
                        {pairing?.pairCode || '------'}
                      </span>
                      <button
                        type="button"
                        onClick={() => ensurePairing(true)}
                        disabled={isCreatingPairing}
                        title="নতুন কোড"
                        className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-4 h-4 ${isCreatingPairing ? 'animate-spin' : ''}`}
                        />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-center sm:justify-start gap-4 text-xs">
                    <button
                      type="button"
                      onClick={handleCopyPairingLink}
                      disabled={!pairingUrl}
                      className="font-medium text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="text-emerald-700">কপি হয়েছে</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>লিংক কপি</span>
                        </>
                      )}
                    </button>

                    {isLocalhostOrigin && (
                      <button
                        type="button"
                        onClick={() => setShowHostInput((v) => !v)}
                        className="font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        {customLanHost ? `IP: ${customLanHost}` : 'পিসির IP দিন'}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {isLocalhostOrigin && (showHostInput || !customLanHost) && (
                <div className="pt-2 border-t border-slate-100 space-y-1.5">
                  <label className="text-[11px] text-slate-500 block">
                    পিসি localhost-এ চললে মোবাইল থেকে যুক্ত হতে পিসির IPv4 দিন (যেমন 192.168.42.10):
                  </label>
                  <input
                    type="text"
                    value={customLanHost}
                    onChange={(e) => setCustomLanHost(e.target.value)}
                    placeholder="192.168.42.10"
                    className="w-full px-3 py-1.5 bg-slate-50 focus:bg-white border border-slate-200 rounded-lg text-xs font-mono text-slate-800 focus:outline-none focus:border-blue-500"
                  />
                </div>
              )}

              {lastScan && (
                <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                  <span>সর্বশেষ স্ক্যান</span>
                  <span className="font-mono font-semibold text-slate-900">{lastScan.barcode}</span>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: LOCAL CAMERA */}
          {activeTab === 'camera' && (
            <div className="space-y-3">
              <div className="relative rounded-xl overflow-hidden bg-slate-950 min-h-[230px] flex items-center justify-center border border-slate-200">
                <div id="barcode-camera-reader" className="w-full h-full object-cover" />

                {isScanning && !cameraError && (
                  <div className="absolute inset-0 pointer-events-none flex items-center justify-center p-4">
                    <div className="w-[86%] h-36 border border-white/70 rounded-xl" />
                  </div>
                )}

                {cameraError && (
                  <div className="absolute inset-0 bg-slate-900/90 flex flex-col items-center justify-center p-4 text-center text-white space-y-2.5">
                    <CameraOff className="w-7 h-7 text-slate-400" />
                    <p className="text-xs text-slate-300 max-w-xs">{cameraError}</p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={startCamera}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-medium cursor-pointer"
                      >
                        পুনরায় চেষ্টা
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('bridge')}
                        className="px-3 py-1.5 bg-white text-slate-900 rounded-lg text-xs font-medium cursor-pointer"
                      >
                        মোবাইল ব্রিজ
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {!showManualInput ? (
                <button
                  type="button"
                  onClick={() => setShowManualInput(true)}
                  className="text-xs font-medium text-blue-600 hover:text-blue-700 flex items-center gap-1.5 cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>ম্যানুয়ালি কোড লিখুন</span>
                </button>
              ) : (
                <form onSubmit={handleManualSubmit} className="flex gap-2">
                  <input
                    type="text"
                    autoFocus
                    value={manualCode}
                    onChange={(e) => setManualCode(e.target.value)}
                    placeholder="বারকোড বা SKU..."
                    className="flex-1 px-3 py-1.5 bg-slate-50 text-xs rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 font-mono"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-medium cursor-pointer"
                  >
                    খুঁজুন
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowManualInput(false)}
                    className="p-1.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </form>
              )}

              {notFoundCode && !scannedProduct && (
                <p className="text-xs text-rose-600 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    <strong className="font-mono">{notFoundCode}</strong> দিয়ে পণ্য পাওয়া যায়নি
                  </span>
                </p>
              )}

              {scannedProduct && (
                <div className="pt-3 border-t border-slate-200 space-y-2.5">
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
                        <h4 className="font-semibold text-slate-900 text-xs truncate">
                          {scannedProduct.name}
                        </h4>
                        <p className="text-[11px] text-slate-500 font-mono">
                          {scannedProduct.barcode || scannedProduct.sku} · স্টক {scannedProduct.stock}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono tabular-nums font-bold text-sm text-slate-900 shrink-0">
                      {storeInfo.currency} {scannedProduct.price}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex items-center border border-slate-200 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setScanQuantity((q) => Math.max(1, q - 1))}
                        className="w-7 h-7 text-slate-600 hover:bg-slate-50 flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-7 text-center font-mono text-xs font-semibold">
                        {scanQuantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => setScanQuantity((q) => Math.min(scannedProduct.stock, q + 1))}
                        className="w-7 h-7 text-slate-600 hover:bg-slate-50 flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={scannedProduct.stock <= 0 || addedSuccess}
                      onClick={handleAddToCart}
                      className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                        addedSuccess
                          ? 'bg-emerald-600 text-white'
                          : 'bg-blue-600 hover:bg-blue-700 text-white'
                      }`}
                    >
                      {addedSuccess ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>যোগ হয়েছে</span>
                        </>
                      ) : (
                        <span>
                          কার্টে যোগ ({storeInfo.currency} {scannedProduct.price * scanQuantity})
                        </span>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: USB CABLE GUIDE */}
          {activeTab === 'usb_guide' && (
            <div className="divide-y divide-slate-100 text-xs">
              <div className="pb-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-slate-900">USB Keyboard অটো-স্ক্যান</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    USB স্ক্যানার বা ফোনের Keyboard অ্যাপ থেকে স্ক্যান ধরবে
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setUsbWedgeEnabled(!usbWedgeEnabled)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors shrink-0 cursor-pointer ${
                    usbWedgeEnabled
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-slate-600 border-slate-200'
                  }`}
                >
                  {usbWedgeEnabled ? 'চালু' : 'বন্ধ'}
                </button>
              </div>

              <div className="py-3.5 space-y-2 text-slate-600 leading-relaxed">
                <p>
                  <strong className="text-slate-900">১. USB Tethering (অ্যাপ ছাড়া):</strong> কেবল দিয়ে
                  ফোন কানেক্ট করে ফোনের <strong>USB Tethering</strong> চালু করুন, তারপর{' '}
                  <button
                    type="button"
                    onClick={() => setActiveTab('bridge')}
                    className="text-blue-600 font-semibold hover:underline cursor-pointer"
                  >
                    মোবাইল ব্রিজ
                  </button>{' '}
                  ট্যাবের QR স্ক্যান করুন।
                </p>
                <p>
                  <strong className="text-slate-900">২. USB HID / স্ক্যানার:</strong> পিসিতে USB
                  স্ক্যানার বা ফোনে USB Keyboard-Wedge অ্যাপ লাগালেই POS ও পণ্য ফর্মে সরাসরি কাজ করবে।
                </p>
              </div>

              <div className="pt-3.5 flex items-center justify-between gap-2">
                <span className="text-slate-500">লাইভ টেস্ট</span>
                {usbTestScan ? (
                  <span className="font-mono font-semibold text-emerald-700 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {usbTestScan.barcode}
                  </span>
                ) : (
                  <span className="text-slate-400">স্ক্যান করলে এখানে দেখাবে...</span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
