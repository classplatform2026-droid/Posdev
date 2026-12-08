import React, { useState, useEffect } from 'react';
import {
  Check,
  X,
  Plus,
  Minus,
  AlertCircle,
  ScanBarcode,
  Smartphone,
  Usb,
  PackagePlus,
} from 'lucide-react';
import { Product } from '../types';
import { ProductThumb } from './ProductThumb';
import { ScanSource } from '../context/ScannerBridgeContext';

interface ScannedProductConfirmModalProps {
  barcode: string;
  product: Product | null;
  source: ScanSource;
  deviceLabel: string;
  currency: string;
  onConfirmAdd: (product: Product, quantity: number) => void;
  onCreateNewProduct: (barcode: string) => void;
  onClose: () => void;
}

export const ScannedProductConfirmModal: React.FC<ScannedProductConfirmModalProps> = ({
  barcode,
  product,
  source,
  deviceLabel,
  currency,
  onConfirmAdd,
  onCreateNewProduct,
  onClose,
}) => {
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    setQuantity(1);
  }, [barcode, product?.id]);

  // Keyboard shortcuts: Enter confirms, Escape closes
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Enter' && product && product.stock > 0) {
        e.preventDefault();
        onConfirmAdd(product, quantity);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [product, quantity, onConfirmAdd, onClose]);

  const sourceLabel =
    source === 'mobile_bridge'
      ? `মোবাইল স্ক্যান · ${deviceLabel || 'Camera'}`
      : source === 'usb_keyboard'
      ? 'USB স্ক্যানার'
      : 'ক্যামেরা স্ক্যান';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-slate-900/55 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150">
        {/* Minimal Header */}
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              {source === 'mobile_bridge' ? (
                <Smartphone className="w-4 h-4" />
              ) : source === 'usb_keyboard' ? (
                <Usb className="w-4 h-4" />
              ) : (
                <ScanBarcode className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 truncate">
                {product ? 'স্ক্যানকৃত পণ্য নিশ্চিত করুন' : 'পণ্য পাওয়া যায়নি'}
              </h3>
              <p className="text-[11px] text-slate-500 truncate">{sourceLabel}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-4">
          {product ? (
            <>
              <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <ProductThumb
                    iconType={product.iconType}
                    name={product.name}
                    category={product.category}
                    color={product.color}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <h4 className="font-bold text-slate-900 text-sm truncate">
                      {product.name}
                    </h4>
                    <p className="text-xs text-slate-500 font-mono truncate">
                      {product.barcode || product.sku}
                    </p>
                    <p
                      className={`text-[11px] font-semibold mt-0.5 ${
                        product.stock <= 0 ? 'text-rose-600' : 'text-slate-600'
                      }`}
                    >
                      {product.stock <= 0
                        ? 'স্টক শেষ (Out of stock)'
                        : `মজুদ: ${product.stock} ${product.unit || 'Pcs'}`}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="font-mono tabular-nums font-bold text-base text-slate-900">
                    {currency} {product.price.toLocaleString()}
                  </div>
                  <div className="text-[11px] text-slate-400">একক মূল্য</div>
                </div>
              </div>

              {product.stock > 0 ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-slate-700">পরিমাণ (Quantity)</span>
                  <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl p-1">
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      className="w-8 h-8 rounded-lg hover:bg-white text-slate-700 flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-10 text-center font-mono tabular-nums font-bold text-sm text-slate-900">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.min(product.stock, q + 1))}
                      className="w-8 h-8 rounded-lg hover:bg-white text-slate-700 flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>এই পণ্যের স্টক শূন্য থাকায় কার্টে যোগ করা যাচ্ছে না।</span>
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 text-xs font-bold text-slate-600 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors cursor-pointer"
                >
                  বাতিল (Esc)
                </button>
                <button
                  type="button"
                  disabled={product.stock <= 0}
                  onClick={() => onConfirmAdd(product, quantity)}
                  className="flex-1 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    কার্টে যোগ করুন ({currency} {(product.price * quantity).toLocaleString()}) · Enter
                  </span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2.5 text-xs text-amber-900">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold">এই বারকোড দিয়ে কোনো পণ্য পাওয়া যায়নি</p>
                  <p className="text-amber-800">
                    স্ক্যানকৃত কোড:{' '}
                    <span className="font-mono font-bold bg-white px-1.5 py-0.5 rounded border border-amber-200">
                      {barcode}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 text-xs font-bold text-slate-600 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  onClick={() => onCreateNewProduct(barcode)}
                  className="flex-1 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <PackagePlus className="w-4 h-4" />
                  <span>নতুন পণ্য হিসেবে যোগ করুন</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
