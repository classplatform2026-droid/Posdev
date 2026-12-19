import type { ScreenType } from '../context/PosContext';
import type { AdminTab } from '../admin/types';

export type SettingsSubTab = 'profile' | 'store' | 'backup' | 'support';
export type AdminBillingSubTab = 'payments' | 'plans';
export type AdminSettingsSubTab = 'platform' | 'profile' | 'audit';
export type AdminRequestsSubTab = 'requests' | 'visitors';

export interface ParsedRoute {
  zone: 'public' | 'store' | 'admin' | 'scanner';
  pathname: string;
  authView: 'landing' | 'login';
  storeScreen: ScreenType;
  settingsTab: SettingsSubTab;
  adminTab: AdminTab;
  adminRequestsTab: AdminRequestsSubTab;
  adminBillingTab: AdminBillingSubTab;
  adminSettingsTab: AdminSettingsSubTab;
  adminItemId: string | null;
  scannerCode: string | null;
}

export const STORE_SCREEN_PATHS: Record<ScreenType, string> = {
  dashboard: '/dashboard',
  pos: '/pos',
  products: '/products',
  sales: '/sales',
  due: '/due',
  profit: '/profit',
  pricing: '/pricing',
  settings: '/settings',
};

export const ADMIN_TAB_PATHS: Record<AdminTab, string> = {
  dashboard: '/admin/dashboard',
  analytics: '/admin/analytics',
  requests: '/admin/requests',
  shops: '/admin/shops',
  billing: '/admin/billing',
  backups: '/admin/backups',
  support: '/admin/support',
  settings: '/admin/settings',
};

const STORE_SCREEN_TITLES: Record<ScreenType, string> = {
  dashboard: 'ড্যাশবোর্ড | ShopPOS',
  pos: 'নতুন বিক্রি (POS) | ShopPOS',
  products: 'পণ্য ও স্টক | ShopPOS',
  sales: 'বিক্রির হিসাব | ShopPOS',
  due: 'বাকি খাতা | ShopPOS',
  profit: 'লাভ-ক্ষতি বিশ্লেষণ | ShopPOS',
  pricing: 'প্যাকেজ ও বিলিং | ShopPOS',
  settings: 'সেটিংস | ShopPOS',
};

const SETTINGS_TAB_TITLES: Record<SettingsSubTab, string> = {
  profile: 'প্রোফাইল সেটিংস | ShopPOS',
  store: 'দোকান সেটিংস | ShopPOS',
  backup: 'Backup & Restore | ShopPOS',
  support: 'সাপোর্ট ও নোটিশ | ShopPOS',
};

const ADMIN_TAB_TITLES: Record<AdminTab, string> = {
  dashboard: 'Admin Dashboard | ShopPOS Console',
  analytics: 'Revenue & Activity Analytics | ShopPOS Console',
  requests: 'Account Requests | ShopPOS Console',
  shops: 'Shops Management | ShopPOS Console',
  billing: 'Billing & Payments | ShopPOS Console',
  backups: 'Backups & Logs | ShopPOS Console',
  support: 'Support Helpdesk | ShopPOS Console',
  settings: 'Platform Settings | ShopPOS Console',
};

export function normalizePathname(pathname?: string): string {
  const raw = (
    pathname ??
    (typeof window !== 'undefined' ? window.location.pathname : '/')
  ).trim();
  if (!raw || raw === '/') return '/';
  const cleaned = raw.replace(/\/+$/, '');
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
}

export function parseRoute(
  pathnameInput?: string,
  searchInput?: string,
  hashInput?: string
): ParsedRoute {
  const pathname = normalizePathname(pathnameInput);
  const lower = pathname.toLowerCase();
  const search = searchInput ?? (typeof window !== 'undefined' ? window.location.search : '');
  const hash = (hashInput ?? (typeof window !== 'undefined' ? window.location.hash : '')).toLowerCase();
  const params = new URLSearchParams(search);

  const result: ParsedRoute = {
    zone: 'public',
    pathname,
    authView: 'landing',
    storeScreen: 'dashboard',
    settingsTab: 'profile',
    adminTab: 'dashboard',
    adminRequestsTab: 'requests',
    adminBillingTab: 'payments',
    adminSettingsTab: 'platform',
    adminItemId: null,
    scannerCode: null,
  };

  if (lower === '/scan') {
    const rawCode = (params.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    result.zone = 'scanner';
    result.scannerCode = rawCode || null;
    return result;
  }

  if (lower === '/login') {
    result.zone = 'public';
    result.authView = 'login';
    return result;
  }

  if (lower === '/' || lower === '/landing') {
    result.zone = 'public';
    result.authView = 'landing';
    return result;
  }

  // Admin Console Routes
  if (lower === '/admin' || lower.startsWith('/admin/')) {
    result.zone = 'admin';
    const parts = lower.split('/').filter(Boolean); // ['admin', tab, sub]
    const rawParts = pathname.split('/').filter(Boolean);
    const tabPart = parts[1] || 'dashboard';
    const subPart = parts[2] || '';
    const rawSubPart = rawParts[2] || '';

    if (tabPart === 'analytics') {
      result.adminTab = 'analytics';
    } else if (tabPart === 'requests') {
      result.adminTab = 'requests';
      result.adminRequestsTab =
        subPart === 'visitors' || params.get('tab') === 'visitors' ? 'visitors' : 'requests';
      result.adminItemId =
        subPart === 'visitors' ? null : params.get('id') || rawSubPart || null;
    } else if (tabPart === 'shops') {
      result.adminTab = 'shops';
      result.adminItemId = params.get('shop') || rawSubPart || null;
    } else if (tabPart === 'billing') {
      result.adminTab = 'billing';
      result.adminBillingTab =
        subPart === 'plans' || params.get('tab') === 'plans' ? 'plans' : 'payments';
    } else if (tabPart === 'backups') {
      result.adminTab = 'backups';
    } else if (tabPart === 'support') {
      result.adminTab = 'support';
      result.adminItemId = params.get('ticket') || rawSubPart || null;
    } else if (tabPart === 'settings') {
      result.adminTab = 'settings';
      if (subPart === 'profile' || params.get('tab') === 'profile') {
        result.adminSettingsTab = 'profile';
      } else if (subPart === 'audit' || params.get('tab') === 'audit') {
        result.adminSettingsTab = 'audit';
      } else {
        result.adminSettingsTab = 'platform';
      }
    } else {
      result.adminTab = 'dashboard';
    }
    return result;
  }

  // Store POS Routes
  const parts = lower.split('/').filter(Boolean);
  const root = parts[0] || '';
  const sub = parts[1] || '';

  const storeMap: Record<string, ScreenType> = {
    dashboard: 'dashboard',
    pos: 'pos',
    products: 'products',
    sales: 'sales',
    due: 'due',
    profit: 'profit',
    pricing: 'pricing',
    settings: 'settings',
  };

  if (storeMap[root]) {
    result.zone = 'store';
    result.storeScreen = storeMap[root];
    if (root === 'settings') {
      if (sub === 'store' || hash === '#store' || params.get('tab') === 'store') {
        result.settingsTab = 'store';
      } else if (sub === 'backup' || hash === '#backup' || params.get('tab') === 'backup') {
        result.settingsTab = 'backup';
      } else if (sub === 'support' || hash === '#support' || params.get('tab') === 'support') {
        result.settingsTab = 'support';
      } else {
        result.settingsTab = 'profile';
      }
    }
    return result;
  }

  return result;
}

export function getStorePath(screen: ScreenType, settingsTab?: SettingsSubTab): string {
  if (screen === 'settings' && settingsTab && settingsTab !== 'profile') {
    return `/settings/${settingsTab}`;
  }
  return STORE_SCREEN_PATHS[screen] || '/dashboard';
}

export function getAdminPath(
  tab: AdminTab,
  options?: {
    requestsSubTab?: AdminRequestsSubTab;
    billingSubTab?: AdminBillingSubTab;
    settingsSubTab?: AdminSettingsSubTab;
    itemId?: string | null;
  }
): string {
  if (tab === 'billing' && options?.billingSubTab === 'plans') {
    return '/admin/billing/plans';
  }
  if (tab === 'settings' && options?.settingsSubTab && options.settingsSubTab !== 'platform') {
    return `/admin/settings/${options.settingsSubTab}`;
  }
  if (tab === 'shops' && options?.itemId) {
    return `/admin/shops/${encodeURIComponent(options.itemId)}`;
  }
  if (tab === 'requests') {
    if (options?.itemId) {
      return `/admin/requests/${encodeURIComponent(options.itemId)}`;
    }
    if (options?.requestsSubTab === 'visitors') {
      return '/admin/requests?tab=visitors';
    }
  }
  if (tab === 'support' && options?.itemId) {
    return `/admin/support/${encodeURIComponent(options.itemId)}`;
  }
  return ADMIN_TAB_PATHS[tab] || '/admin/dashboard';
}

export function getDocumentTitleForPath(pathname?: string): string {
  const parsed = parseRoute(pathname);
  if (parsed.zone === 'scanner') {
    return 'মোবাইল বারকোড স্ক্যানার | ShopPOS';
  }
  if (parsed.zone === 'public') {
    return parsed.authView === 'login'
      ? 'লগইন | ShopPOS - Cloud POS'
      : 'ShopPOS - Cloud POS for Retail & Stores';
  }
  if (parsed.zone === 'admin') {
    if (parsed.adminTab === 'requests' && parsed.adminRequestsTab === 'visitors') {
      return 'Landing Visitors | ShopPOS Console';
    }
    if (parsed.adminTab === 'billing' && parsed.adminBillingTab === 'plans') {
      return 'Subscription Plans | ShopPOS Console';
    }
    if (parsed.adminTab === 'settings' && parsed.adminSettingsTab === 'audit') {
      return 'Audit Logs | ShopPOS Console';
    }
    return ADMIN_TAB_TITLES[parsed.adminTab] || 'ShopPOS Console';
  }
  if (parsed.storeScreen === 'settings') {
    return SETTINGS_TAB_TITLES[parsed.settingsTab];
  }
  return STORE_SCREEN_TITLES[parsed.storeScreen] || 'ShopPOS';
}

export function navigateToUrl(
  targetPath: string,
  options?: { replace?: boolean; title?: string }
): void {
  if (typeof window === 'undefined') return;
  const normalizedTarget = normalizePathname(targetPath);
  const currentFull = `${normalizePathname(window.location.pathname)}${window.location.search}`;

  const title = options?.title || getDocumentTitleForPath(normalizedTarget);
  if (document.title !== title) {
    document.title = title;
  }

  if (currentFull !== normalizedTarget) {
    if (options?.replace) {
      window.history.replaceState({ path: normalizedTarget }, '', normalizedTarget);
    } else {
      window.history.pushState({ path: normalizedTarget }, '', normalizedTarget);
    }
  }
}
