import React from 'react';
import {
  LayoutDashboard,
  Store,
  CreditCard,
  Headphones,
  Settings,
  LogOut,
  ShoppingBag,
  UserPlus,
  BarChart3,
  Database,
} from 'lucide-react';
import { AdminTab } from './types';
import { ShopMasterLogo } from '../components/ShopMasterLogo';

interface AdminSidebarProps {
  currentTab: AdminTab;
  onSelectTab: (tab: AdminTab) => void;
  adminName?: string;
  adminRole?: string;
  openTicketsCount?: number;
  pendingPaymentsCount?: number;
  pendingRequestsCount?: number;
  renewalAlertsCount?: number;
  failedBackupsCount?: number;
  onLogout: () => void;
  onSwitchToOwnerPos?: () => void;
}

export const AdminSidebar: React.FC<AdminSidebarProps> = ({
  currentTab,
  onSelectTab,
  adminName = 'Admin Manager',
  adminRole = 'Super Admin',
  openTicketsCount = 0,
  pendingPaymentsCount = 0,
  pendingRequestsCount = 0,
  renewalAlertsCount = 0,
  failedBackupsCount = 0,
  onLogout,
  onSwitchToOwnerPos,
}) => {
  const navItems: {
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
    warn?: boolean;
  }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'requests', label: 'Requests', icon: UserPlus, count: pendingRequestsCount },
    { id: 'shops', label: 'Shops', icon: Store, count: renewalAlertsCount, warn: renewalAlertsCount > 0 },
    { id: 'billing', label: 'Billing', icon: CreditCard, count: pendingPaymentsCount },
    { id: 'backups', label: 'Backups', icon: Database, count: failedBackupsCount, warn: failedBackupsCount > 0 },
    { id: 'support', label: 'Support', icon: Headphones, count: openTicketsCount },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const initials = adminName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('') || 'AD';

  return (
    <aside className="hidden md:flex w-60 h-screen shrink-0 select-none bg-white border-r border-slate-200/80 flex-col">
      <div className="h-16 px-5 border-b border-slate-200/80 flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg bg-slate-50 border border-slate-200/80 flex items-center justify-center p-1 shrink-0">
          <ShopMasterLogo size={28} />
        </div>
        <div className="min-w-0">
          <div className="font-bold text-slate-900 text-[15px] tracking-tight leading-none">
            ShopPOS
          </div>
          <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest mt-1">
            Admin Console
          </p>
        </div>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = currentTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-[13px] transition-colors cursor-pointer ${
                isActive
                  ? 'bg-blue-50 text-blue-700 font-semibold'
                  : 'text-slate-600 font-medium hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon className={`w-4 h-4 ${isActive ? 'text-blue-600' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </span>
              {typeof item.count === 'number' && item.count > 0 && (
                <span className={`font-mono text-[11px] font-semibold tabular-nums ${
                  isActive ? 'text-blue-700' : 'text-slate-500'
                }`}>
                  {item.count}
                </span>
              )}
            </button>
          );
        })}

        {onSwitchToOwnerPos && (
          <div className="pt-4 mt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={onSwitchToOwnerPos}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4 text-slate-400" />
              <span>Open Store POS</span>
            </button>
          </div>
        )}
      </nav>

      <div className="p-3 border-t border-slate-200/80 bg-slate-50/50">
        <div className="flex items-center gap-2.5 px-1.5 py-1">
          <div className="w-8 h-8 rounded-lg bg-blue-600 text-white font-semibold text-xs flex items-center justify-center shrink-0">
            {initials}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-slate-900 truncate">{adminName}</p>
            <p className="text-[11px] text-slate-500 truncate">{adminRole}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="mt-2 w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </aside>
  );
};
