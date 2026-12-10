export type PrintPageFormat = '58mm' | '80mm' | 'A4';

export interface PrintDomOptions {
  pageSize: PrintPageFormat;
  margin?: string;
  variantClassName?: string;
  title?: string;
  fileName?: string;
}

const PRINT_ROOT_ID = 'app-print-root';
const PRINT_PAGE_STYLE_ID = 'app-print-page-rules';
const PRINT_IFRAME_ID = 'app-print-iframe';

let iframeCleanupTimer: ReturnType<typeof setTimeout> | null = null;

function buildPageRuleCss(pageSize: PrintPageFormat, margin?: string): string {
  if (pageSize === '58mm') {
    return `@page { size: 58mm auto; margin: ${margin ?? '1.5mm'}; }`;
  }
  if (pageSize === '80mm') {
    return `@page { size: 80mm auto; margin: ${margin ?? '2.5mm'}; }`;
  }
  return `@page { size: A4 portrait; margin: ${margin ?? '10mm'}; }`;
}

export function setAppPrintPageRule(pageSize: PrintPageFormat, margin?: string) {
  if (typeof document === 'undefined') return;

  let styleTag = document.getElementById(PRINT_PAGE_STYLE_ID) as HTMLStyleElement | null;
  if (!styleTag) {
    styleTag = document.createElement('style');
    styleTag.id = PRINT_PAGE_STYLE_ID;
    document.head.appendChild(styleTag);
  }
  styleTag.textContent = buildPageRuleCss(pageSize, margin);
}

export function clearAppPrintPageRule() {
  if (typeof document === 'undefined') return;
  const existingStyle = document.getElementById(PRINT_PAGE_STYLE_ID);
  if (existingStyle && existingStyle.parentNode) {
    existingStyle.parentNode.removeChild(existingStyle);
  }
}

export function clearPrintIframe() {
  if (iframeCleanupTimer) {
    clearTimeout(iframeCleanupTimer);
    iframeCleanupTimer = null;
  }
  if (typeof document === 'undefined') return;
  const existingFrame = document.getElementById(PRINT_IFRAME_ID);
  if (existingFrame && existingFrame.parentNode) {
    existingFrame.parentNode.removeChild(existingFrame);
  }
}

export function clearAppPrintArtifacts() {
  if (typeof document === 'undefined') return;
  document.body.classList.remove('is-printing-portal');
  document.body.classList.remove('is-printing-document');
  const existingRoot = document.getElementById(PRINT_ROOT_ID);
  if (existingRoot && existingRoot.parentNode) {
    existingRoot.parentNode.removeChild(existingRoot);
  }
  clearAppPrintPageRule();
  clearPrintIframe();
}

function collectHeadStyles(targetDoc: Document, options: PrintDomOptions) {
  const metaCharset = targetDoc.createElement('meta');
  metaCharset.setAttribute('charset', 'utf-8');
  targetDoc.head.appendChild(metaCharset);

  const cssChunks: string[] = [];
  const externalLinks: string[] = [];

  for (const sheet of Array.from(document.styleSheets)) {
    const owner = sheet.ownerNode as HTMLElement | null;
    if (owner?.id === PRINT_PAGE_STYLE_ID) continue;

    try {
      const rules = sheet.cssRules;
      if (rules && rules.length > 0) {
        const text = Array.from(rules)
          .map((r) => r.cssText)
          .join('\n');
        if (text) cssChunks.push(text);
        continue;
      }
    } catch {
      // Cross-origin stylesheet (e.g. Google Fonts) cannot inspect cssRules
    }

    if (sheet.href) {
      externalLinks.push(sheet.href);
    } else if (owner?.tagName === 'STYLE' && owner.textContent) {
      cssChunks.push(owner.textContent);
    }
  }

  for (const href of externalLinks) {
    const link = targetDoc.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    targetDoc.head.appendChild(link);
  }

  if (cssChunks.length > 0) {
    const baseStyle = targetDoc.createElement('style');
    baseStyle.textContent = cssChunks.join('\n');
    targetDoc.head.appendChild(baseStyle);
  }

  const pageAndResetStyle = targetDoc.createElement('style');
  pageAndResetStyle.textContent = `
    ${buildPageRuleCss(options.pageSize, options.margin)}
    html, body {
      background: #ffffff !important;
      color: #000000 !important;
      margin: 0 !important;
      padding: 0 !important;
      height: auto !important;
      min-height: 0 !important;
      overflow: visible !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body.is-printing-document #app-print-root {
      display: block !important;
      visibility: visible !important;
      width: 100% !important;
      height: auto !important;
      background: #ffffff !important;
      color: #000000 !important;
    }
  `;
  targetDoc.head.appendChild(pageAndResetStyle);
}

function createPreparedClone(source: HTMLElement): HTMLElement {
  const clone = source.cloneNode(true) as HTMLElement;
  clone.classList.remove('hidden');
  clone.style.display = 'block';

  // Ensure SVG barcodes maintain crisp rendering when moved across documents
  const sourceSvgs = source.querySelectorAll('svg');
  const cloneSvgs = clone.querySelectorAll('svg');
  sourceSvgs.forEach((origSvg, idx) => {
    const clonedSvg = cloneSvgs[idx];
    if (!clonedSvg) return;
    const widthAttr = origSvg.getAttribute('width');
    const heightAttr = origSvg.getAttribute('height');
    if (widthAttr) clonedSvg.setAttribute('width', widthAttr);
    if (heightAttr) clonedSvg.setAttribute('height', heightAttr);
    if (!clonedSvg.getAttribute('xmlns')) {
      clonedSvg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
  });

  return clone;
}

function printViaSameDocumentPortal(source: HTMLElement, options: PrintDomOptions): boolean {
  clearAppPrintArtifacts();
  document.body.classList.remove('has-barcode-print-modal');

  const printRoot = document.createElement('div');
  printRoot.id = PRINT_ROOT_ID;
  printRoot.className = options.variantClassName || '';

  const clone = createPreparedClone(source);
  printRoot.appendChild(clone);
  document.body.appendChild(printRoot);

  document.body.classList.add('is-printing-portal');
  setAppPrintPageRule(options.pageSize, options.margin);

  const handleAfterPrint = () => {
    window.removeEventListener('afterprint', handleAfterPrint);
    clearAppPrintArtifacts();
  };
  window.addEventListener('afterprint', handleAfterPrint);

  void document.documentElement.offsetHeight;

  try {
    window.print();
    return true;
  } catch (err) {
    window.removeEventListener('afterprint', handleAfterPrint);
    clearAppPrintArtifacts();
    console.warn('Print failed:', err);
    return false;
  }
}

export function printDomElement(elementId: string, options: PrintDomOptions): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  const source = document.getElementById(elementId);
  if (!source) return false;

  clearAppPrintArtifacts();
  document.body.classList.remove('has-barcode-print-modal');

  try {
    const iframe = document.createElement('iframe');
    iframe.id = PRINT_IFRAME_ID;
    iframe.setAttribute('aria-hidden', 'true');
    iframe.tabIndex = -1;
    iframe.style.position = 'fixed';
    iframe.style.left = '-12000px';
    iframe.style.top = '0';
    iframe.style.width = options.pageSize === '58mm' ? '58mm' : options.pageSize === '80mm' ? '80mm' : '210mm';
    iframe.style.height = '297mm';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    iframe.style.border = '0';

    document.body.appendChild(iframe);

    const iframeWin = iframe.contentWindow;
    const iframeDoc = iframe.contentDocument || iframeWin?.document;
    if (!iframeWin || !iframeDoc) {
      clearPrintIframe();
      return printViaSameDocumentPortal(source, options);
    }

    iframeDoc.open();
    iframeDoc.write('<!doctype html><html lang="bn"><head></head><body></body></html>');
    iframeDoc.close();

    iframeDoc.title = options.title || document.title || 'ShopPOS Print';
    collectHeadStyles(iframeDoc, options);

    iframeDoc.body.className = 'is-printing-document is-printing-portal bg-white text-black';
    const printRoot = iframeDoc.createElement('div');
    printRoot.id = PRINT_ROOT_ID;
    printRoot.className = options.variantClassName || '';

    const clone = createPreparedClone(source);
    printRoot.appendChild(iframeDoc.importNode(clone, true));
    iframeDoc.body.appendChild(printRoot);

    void iframeDoc.documentElement.offsetHeight;

    const onAfterPrint = () => {
      iframeWin.removeEventListener('afterprint', onAfterPrint);
      clearPrintIframe();
    };

    iframeWin.addEventListener('afterprint', onAfterPrint);

    iframeCleanupTimer = setTimeout(() => {
      iframeWin.removeEventListener('afterprint', onAfterPrint);
      clearPrintIframe();
    }, 120000);

    iframeWin.focus();
    iframeWin.print();

    return true;
  } catch {
    clearPrintIframe();
    return printViaSameDocumentPortal(source, options);
  }
}
