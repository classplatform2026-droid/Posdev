import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import JsBarcode from 'jsbarcode';
import { Barcode, Printer, X, AlertCircle } from 'lucide-react';
import { Product, StoreInfo } from '../types';
import {
  clearAppPrintArtifacts,
  clearAppPrintPageRule,
  printDomElement,
  setAppPrintPageRule,
} from '../utils/printElement';

export type BarcodeLabelLayout = 'a4-3col' | 'a4-2col' | 'thermal-58';

interface BarcodePrintModalProps {
  product: Product;
  storeInfo: StoreInfo;
  onClose: () => void;
}

interface BarcodeSvgProps {
  code: string;
  height?: number;
  barWidth?: number;
}

const sanitizeCode128Value = (raw: string): string => {
  // Code 128B supports printable ASCII characters 0x20..0x7E
  return raw.replace(/[^\x20-\x7E]/g, '').trim();
};

const BarcodeSvg: React.FC<BarcodeSvgProps> = ({
  code,
  height = 42,
  barWidth = 1.6,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [encodeError, setEncodeError] = useState(false);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || !code) return;

    while (svgEl.firstChild) {
      svgEl.removeChild(svgEl.firstChild);
    }

    try {
      let validResult = true;
      JsBarcode(svgEl, code, {
        format: 'CODE128',
        width: barWidth,
        height,
        displayValue: false,
        margin: 6,
        background: '#ffffff',
        lineColor: '#000000',
        valid: (isValid) => {
          validResult = isValid;
        },
      });
      setEncodeError(!validResult);
    } catch {
      setEncodeError(true);
    }
  }, [code, height, barWidth]);

  if (encodeError || !code) {
    return (
      <div className="py-2 text-[10px] text-rose-600 font-semibold">
        বারকোড তৈরি করা যায়নি
      </div>
    );
  }

  return (
    <svg
      ref={svgRef}
      shapeRendering="crispEdges"
      className="block mx-auto max-w-full h-auto"
      aria-label={`Barcode ${code}`}
    />
  );
};

interface LabelGridProps {
  count: number;
  layout: BarcodeLabelLayout;
  code: string;
  productName: string;
  storeName: string;
  priceText: string;
  showStoreName: boolean;
  showProductName: boolean;
  showPrice: boolean;
  forPrint?: boolean;
}

const BarcodeLabelGrid: React.FC<LabelGridProps> = ({
  count,
  layout,
  code,
  productName,
  storeName,
  priceText,
  showStoreName,
  showProductName,
  showPrice,
  forPrint = false,
}) => {
  const gridClass =
    layout === 'a4-3col'
      ? 'grid grid-cols-3 gap-2.5'
      : layout === 'a4-2col'
      ? 'grid grid-cols-2 gap-3'
      : 'grid grid-cols-1 gap-2 max-w-[54mm] mx-auto';

  const barHeight = layout === 'a4-3col' ? 36 : layout === 'thermal-58' ? 38 : 44;
  const barWidth = layout === 'a4-3col' ? 1.4 : layout === 'thermal-58' ? 1.5 : 1.7;

  return (
    <div className={gridClass}>
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className={`barcode-label-card bg-white border border-slate-300 rounded-md text-center flex flex-col items-center justify-center ${
            layout === 'a4-3col'
              ? 'px-2 py-2'
              : layout === 'thermal-58'
              ? 'px-2 py-2'
              : 'px-3 py-2.5'
          } ${forPrint ? 'border-slate-400' : ''}`}
        >
          {showStoreName && storeName && (
            <span className="text-[9px] font-bold text-slate-600 uppercase tracking-wide truncate max-w-full leading-tight">
              {storeName}
            </span>
          )}
          {showProductName && (
            <span
              className={`font-bold text-slate-900 truncate max-w-full leading-tight ${
                layout === 'a4-3col' ? 'text-[10.5px] mt-0.5' : 'text-xs mt-0.5'
              }`}
            >
              {productName}
            </span>
          )}

          <div className="w-full my-1 flex items-center justify-center overflow-hidden">
            <BarcodeSvg code={code} height={barHeight} barWidth={barWidth} />
          </div>

          <span className="text-[10px] font-mono font-semibold text-slate-800 tracking-wider leading-none">
            {code}
          </span>

          {showPrice && (
            <span
              className={`font-mono font-black text-slate-900 mt-1 leading-none ${
                layout === 'a4-3col' ? 'text-[11px]' : 'text-xs'
              }`}
            >
              {priceText}
            </span>
          )}
        </div>
      ))}
    </div>
  );
};

export const BarcodePrintModal: React.FC<BarcodePrintModalProps> = ({
  product,
  storeInfo,
  onClose,
}) => {
  const initialRawCode = product.barcode || product.sku || product.id.slice(-8);
  const [customCode, setCustomCode] = useState<string>(initialRawCode);
  const [labelCount, setLabelCount] = useState<number>(6);
  const [layout, setLayout] = useState<BarcodeLabelLayout>('a4-3col');
  const [showStoreName, setShowStoreName] = useState<boolean>(true);
  const [showProductName, setShowProductName] = useState<boolean>(true);
  const [showPrice, setShowPrice] = useState<boolean>(true);

  const fallbackCode = useMemo(() => {
    const cleanSku = sanitizeCode128Value(product.sku || '');
    if (cleanSku) return cleanSku;
    const cleanId = sanitizeCode128Value(product.id.slice(-8));
    return cleanId || '10000001';
  }, [product.sku, product.id]);

  const sanitizedInput = sanitizeCode128Value(customCode);
  const effectiveCode = sanitizedInput || fallbackCode;
  const usedAsciiFallback = Boolean(customCode.trim()) && sanitizedInput !== customCode.trim();
  const safeCount = Math.min(120, Math.max(1, Number.isFinite(labelCount) ? labelCount : 1));
  const priceText = `${storeInfo.currency} ${(product.price || 0).toLocaleString()}`;

  useEffect(() => {
    clearAppPrintArtifacts();
    document.body.classList.add('has-barcode-print-modal');

    const cleanupPageRules = () => {
      clearAppPrintPageRule();
    };

    window.addEventListener('afterprint', cleanupPageRules);
    return () => {
      document.body.classList.remove('has-barcode-print-modal');
      window.removeEventListener('afterprint', cleanupPageRules);
      cleanupPageRules();
      clearAppPrintArtifacts();
    };
  }, []);

  const handlePrint = () => {
    setAppPrintPageRule(layout === 'thermal-58' ? '58mm' : 'A4', layout === 'thermal-58' ? '2mm' : '8mm');
    printDomElement('printable-barcode-sheet', {
      pageSize: layout === 'thermal-58' ? '58mm' : 'A4',
      margin: layout === 'thermal-58' ? '2mm' : '8mm',
      variantClassName: 'print-variant-barcode',
      title: `Barcode Labels — ${product.name}`,
      fileName: `barcode-${effectiveCode}-${safeCount}`,
    });
  };

  const printPortal =
    typeof document !== 'undefined'
      ? createPortal(
          <div
            id="printable-barcode-sheet"
            className="hidden print:block bg-white text-black"
          >
            <BarcodeLabelGrid
              count={safeCount}
              layout={layout}
              code={effectiveCode}
              productName={product.name}
              storeName={storeInfo.name}
              priceText={priceText}
              showStoreName={showStoreName}
              showProductName={showProductName}
              showPrice={showPrice}
              forPrint
            />
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs print:hidden">
        <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <Barcode className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-bold text-slate-900 text-sm sm:text-base">
                  Print Barcode Labels
                </h3>
                <p className="text-[11px] text-slate-500 truncate">{product.name}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="বন্ধ করুন"
              className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body Controls + Preview */}
          <div className="p-5 overflow-y-auto space-y-4">
            {/* Settings Panel */}
            <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 space-y-3 text-xs">
              {/* Row 1: Quantity */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="font-semibold text-slate-700">লেবেল সংখ্যা:</label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[1, 4, 6, 12, 24].map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setLabelCount(cnt)}
                      className={`px-2.5 py-1 rounded-lg font-mono font-bold transition-colors cursor-pointer ${
                        safeCount === cnt
                          ? 'bg-blue-600 text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {cnt}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={labelCount}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setLabelCount(Number.isNaN(val) ? 1 : Math.min(120, Math.max(1, val)));
                    }}
                    aria-label="কাস্টম লেবেল সংখ্যা"
                    className="w-16 px-2 py-1 rounded-lg border border-slate-200 bg-white font-mono font-bold text-slate-800 text-center focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Row 2: Layout & Paper Type */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                <label className="font-semibold text-slate-700">পেপার লেআউট:</label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: 'a4-3col', label: 'A4 (৩ কলাম)' },
                    { id: 'a4-2col', label: 'A4 (২ কলাম)' },
                    { id: 'thermal-58', label: 'থার্মাল ৫৮mm' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setLayout(opt.id as BarcodeLabelLayout)}
                      className={`px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer ${
                        layout === opt.id
                          ? 'bg-slate-900 text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Row 3: Barcode Text + Display Options */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200/70 items-center">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    বারকোড নম্বর (Code 128):
                  </label>
                  <input
                    type="text"
                    value={customCode}
                    onChange={(e) => setCustomCode(e.target.value)}
                    placeholder={fallbackCode}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-3 sm:justify-end sm:pt-4">
                  <label className="inline-flex items-center gap-1.5 text-slate-700 font-medium cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showStoreName}
                      onChange={(e) => setShowStoreName(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>দোকান</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-slate-700 font-medium cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showProductName}
                      onChange={(e) => setShowProductName(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>নাম</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-slate-700 font-medium cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showPrice}
                      onChange={(e) => setShowPrice(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>দাম</span>
                  </label>
                </div>
              </div>

              {usedAsciiFallback && (
                <div className="flex items-start gap-1.5 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    বারকোডে কেবল ইংরেজি অক্ষর ও সংখ্যা সাপোর্ট করে — প্রিন্টের জন্য বৈধ অংশ ({effectiveCode}) ব্যবহৃত হচ্ছে।
                  </span>
                </div>
              )}
            </div>

            {/* Live Screen Preview */}
            <div className="bg-slate-100/70 p-3.5 rounded-xl border border-dashed border-slate-300">
              <div className="flex items-center justify-between mb-2.5 text-[11px] text-slate-500">
                <span className="font-semibold">প্রিন্ট প্রিভিউ (স্ক্যানযোগ্য Code 128 বারকোড)</span>
                <span className="font-mono">{safeCount}টি লেবেল</span>
              </div>
              <BarcodeLabelGrid
                count={safeCount}
                layout={layout}
                code={effectiveCode}
                productName={product.name}
                storeName={storeInfo.name}
                priceText={priceText}
                showStoreName={showStoreName}
                showProductName={showProductName}
                showPrice={showPrice}
              />
            </div>
          </div>

          {/* Footer */}
          <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              বন্ধ করুন
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>প্রিন্ট করুন ({safeCount}টি)</span>
            </button>
          </div>
        </div>
      </div>

      {printPortal}
    </>
  );
};
