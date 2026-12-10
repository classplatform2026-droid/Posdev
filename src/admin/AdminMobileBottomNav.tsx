import React from 'react';
import {
  LayoutDashboard,
  Store,
  CreditCard,
  Headphones,
  Settings,
  UserPlus,
} from 'lucide-react';
import { AdminTab } from './types';

interface AdminMobileBottomNavProps {
  currentTab: AdminTab;
  onSelectTab: (tab: AdminTab) => void;
  openTicketsCount?: number;
  pendingPaymentsCount?: number;
  pendingRequestsCount?: number;
  renewalAlertsCount?: number;
}

export const AdminMobileBottomNav: React.FC<AdminMobileBottomNavProps> = ({
  currentTab,
  onSelectTab,
  openTicketsCount = 0,
  pendingPaymentsCount = 0,
  pendingRequestsCount = 0,
  renewalAlertsCount = 0,
}) => {
  const navItems: { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }>; count?: number }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'requests', label: 'Requests', icon: UserPlus, count: pendingRequestsCount },
    { id: 'shops', label: 'Shops', icon: Store, count: renewalAlertsCount },
    { id: 'billing', label: 'Billing', icon: CreditCard, count: pendingPaymentsCount },
    { id: 'support', label: 'Support', icon: Headphones, count: openTicketsCount },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <nav className="md:hidden fixed bottom-0 left-0 right-0 h-[calc(4rem+env(safe-area-inset-bottom))] pb-[env(safe-area-inset-bottom)] bg-white border-t border-slate-200/80 z-30 px-2 flex items-center justify-around select-none">
      {navItems.map((item) => {
        const Icon = item.icon;
        const isActive = currentTab === item.id;
        const badgeCount = typeof item.count === 'number' && item.count > 0 ? item.count : 0;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectTab(item.id)}
            className={`relative flex flex-col items-center justify-center flex-1 min-h-[44px] py-1 transition-colors cursor-pointer ${
              isActive ? 'text-blue-600 font-semibold' : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <div className={`relative p-1.5 rounded-lg transition-colors ${isActive ? 'bg-blue-50' : ''}`}>
              <Icon className="w-4 h-4" />
              {badgeCount > 0 && (
                <span className="absolute -top-1 -right-1.5 min-w-[15px] h-[15px] px-1 bg-rose-600 text-white text-[9px] font-bold font-mono tabular-nums rounded-full flex items-center justify-center ring-2 ring-white">
                  {badgeCount > 9 ? '9+' : badgeCount}
                </span>
              )}
            </div>
            <span className="text-[10px] tracking-tight mt-0.5 leading-none">
              {item.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
};
