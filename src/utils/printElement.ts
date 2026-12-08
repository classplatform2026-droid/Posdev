export type PrintPageFormat = '58mm' | '80mm' | 'A4';

export interface PrintDomOptions {
  pageSize: PrintPageFormat;
  margin?: string;
  variantClassName?: string;
}

const PRINT_ROOT_ID = 'app-print-root';
const PRINT_PAGE_STYLE_ID = 'app-print-page-rules';

export function setAppPrintPageRule(pageSize: PrintPageFormat, margin?: string) {
  if (typeof document === 'undefined') return;

  let styleTag = document.getElementById(PRINT_PAGE_STYLE_ID) as HTMLStyleElement | null;
  if (!styleTag) {
    styleTag = document.createElement('style');
    styleTag.id = PRINT_PAGE_STYLE_ID;
    document.head.appendChild(styleTag);
  }

  if (pageSize === '58mm') {
    styleTag.textContent = `@page { size: 58mm auto; margin: ${margin ?? '1.5mm'}; }`;
  } else if (pageSize === '80mm') {
    styleTag.textContent = `@page { size: 80mm auto; margin: ${margin ?? '2.5mm'}; }`;
  } else {
    styleTag.textContent = `@page { size: A4 portrait; margin: ${margin ?? '10mm'}; }`;
  }
}

export function clearAppPrintPageRule() {
  if (typeof document === 'undefined') return;
  const existingStyle = document.getElementById(PRINT_PAGE_STYLE_ID);
  if (existingStyle && existingStyle.parentNode) {
    existingStyle.parentNode.removeChild(existingStyle);
  }
}

export function clearAppPrintArtifacts() {
  if (typeof document === 'undefined') return;
  document.body.classList.remove('is-printing-portal');
  const existingRoot = document.getElementById(PRINT_ROOT_ID);
  if (existingRoot && existingRoot.parentNode) {
    existingRoot.parentNode.removeChild(existingRoot);
  }
  clearAppPrintPageRule();
}

export function printDomElement(elementId: string, options: PrintDomOptions): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  const source = document.getElementById(elementId);
  if (!source) return false;

  clearAppPrintArtifacts();
  document.body.classList.remove('has-barcode-print-modal');

  const printRoot = document.createElement('div');
  printRoot.id = PRINT_ROOT_ID;
  printRoot.className = options.variantClassName || '';

  const clone = source.cloneNode(true) as HTMLElement;
  clone.classList.remove('hidden');
  clone.style.display = 'block';
  printRoot.appendChild(clone);
  document.body.appendChild(printRoot);

  document.body.classList.add('is-printing-portal');
  setAppPrintPageRule(options.pageSize, options.margin);

  const handleAfterPrint = () => {
    window.removeEventListener('afterprint', handleAfterPrint);
    clearAppPrintArtifacts();
  };
  window.addEventListener('afterprint', handleAfterPrint);

  // Force synchronous style/layout calculation before opening print preview
  void document.documentElement.offsetHeight;

  try {
    window.print();
  } catch (err) {
    window.removeEventListener('afterprint', handleAfterPrint);
    clearAppPrintArtifacts();
    console.warn('Print failed:', err);
    return false;
  }

  return true;
}
