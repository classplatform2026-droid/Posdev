import React, { useState, useRef, useEffect } from 'react';
import {
  Search,
  Bell,
  CheckCheck,
  CreditCard,
  ArrowRight,
  Headphones,
  CheckCircle2,
  X,
  LogOut,
  UserPlus,
  AlertTriangle,
} from 'lucide-react';
import { ShopMasterLogo } from '../components/ShopMasterLogo';

export interface AdminNotification {
  id: string;
  title: string;
  message: string;
  type: 'payment' | 'subscription' | 'support' | 'shop' | 'request' | 'backup';
  time: string;
  actionLabel?: string;
  onAction?: () => void;
  rawItem?: any;
}

interface AdminTopHeaderProps {
  searchValue: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  adminName?: string;
  adminRole?: string;
  adminScopeId?: string;
  notifications?: AdminNotification[];
  onLogout?: () => void;
}

export const AdminTopHeader: React.FC<AdminTopHeaderProps> = ({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search shops, payments, or tickets...',
  adminName = 'Admin Manager',
  adminRole = 'Super Admin',
  adminScopeId = 'admin',
  notifications = [],
  onLogout,
}) => {
  const readStorageKey = `shoppos_admin_read_notifs_${adminScopeId}`;
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [readIds, setReadIds] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem(readStorageKey);
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch {
      return new Set();
    }
  });

  useEffect(() => {
    try {
      const saved = localStorage.getItem(readStorageKey);
      setReadIds(saved ? new Set(JSON.parse(saved)) : new Set());
    } catch {
      setReadIds(new Set());
    }
  }, [readStorageKey]);

  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const unreadCount = notifications.filter((n) => !readIds.has(n.id)).length;

  const persistReadIds = (next: Set<string>) => {
    const trimmed = Array.from(next).slice(-200);
    try {
      localStorage.setItem(readStorageKey, JSON.stringify(trimmed));
    } catch {}
  };

  const markAllRead = () => {
    const next = new Set(readIds);
    notifications.forEach((n) => next.add(n.id));
    setReadIds(next);
    persistReadIds(next);
  };

  const markSingleRead = (id: string) => {
    const next = new Set(readIds);
    next.add(id);
    setReadIds(next);
    persistReadIds(next);
  };

  const initials = adminName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('') || 'AD';

  return (
    <header className="h-14 sm:h-16 bg-white border-b border-slate-200/80 px-4 sm:px-6 flex items-center justify-between shrink-0 z-20 gap-3">
      <div className="flex items-center gap-2 md:hidden shrink-0">
        <div className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-200/80 flex items-center justify-center p-1">
          <ShopMasterLogo size={24} />
        </div>
        <span className="font-bold text-slate-900 text-sm tracking-tight">ShopPOS</span>
      </div>

      <div className="relative flex-1 max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchValue}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={searchPlaceholder}
          className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200/80 rounded-lg text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 transition-all"
        />
        {searchValue && (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            aria-label="Clear search"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => setNotifOpen(!notifOpen)}
            className="relative p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
            title="Admin alerts"
            aria-label="Admin Alerts"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 bg-blue-600 text-white text-[10px] font-semibold font-mono tabular-nums rounded-full flex items-center justify-center ring-2 ring-white">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 mt-2 w-[calc(100vw-1.5rem)] max-w-96 sm:w-96 bg-white rounded-xl shadow-lg border border-slate-200/90 z-50 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h4 className="text-xs font-semibold text-slate-900">Action Queue</h4>
                  {unreadCount > 0 && (
                    <span className="text-[11px] font-mono tabular-nums text-blue-600 font-semibold">
                      {unreadCount} new
                    </span>
                  )}
                </div>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllRead}
                    className="text-[11px] font-medium text-blue-600 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>Mark all read</span>
                  </button>
                )}
              </div>

              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                {notifications.length === 0 ? (
                  <div className="py-8 text-center px-4">
                    <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto mb-2" />
                    <p className="text-xs font-semibold text-slate-700">All caught up</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">No pending payments or open tickets.</p>
                  </div>
                ) : (
                  notifications.map((n) => {
                    const isRead = readIds.has(n.id);
                    return (
                      <div
                        key={n.id}
                        onClick={() => {
                          markSingleRead(n.id);
                          if (n.onAction) n.onAction();
                          setNotifOpen(false);
                        }}
                        className={`w-full text-left px-4 py-3 transition-colors cursor-pointer flex items-start gap-3 ${
                          isRead ? 'bg-white hover:bg-slate-50 opacity-75' : 'bg-blue-50/35 hover:bg-blue-50/70'
                        }`}
                      >
                        <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 relative ${
                          n.type === 'payment'
                            ? 'bg-amber-50 text-amber-600'
                            : n.type === 'subscription' || n.type === 'backup'
                            ? 'bg-rose-50 text-rose-600'
                            : n.type === 'request'
                            ? 'bg-emerald-50 text-emerald-600'
                            : 'bg-blue-50 text-blue-600'
                        }`}>
                          {n.type === 'payment' ? (
                            <CreditCard className="w-3.5 h-3.5" />
                          ) : n.type === 'subscription' || n.type === 'backup' ? (
                            <AlertTriangle className="w-3.5 h-3.5" />
                          ) : n.type === 'request' ? (
                            <UserPlus className="w-3.5 h-3.5" />
                          ) : (
                            <Headphones className="w-3.5 h-3.5" />
                          )}
                          {!isRead && (
                            <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-blue-600 ring-2 ring-white" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-slate-900 truncate">{n.title}</p>
                            <span className="text-[10px] text-slate-400 shrink-0">{n.time}</span>
                          </div>
                          <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">{n.message}</p>
                          <div className="mt-1.5 flex items-center justify-between gap-2">
                            {n.actionLabel ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600">
                                <span>{n.actionLabel}</span>
                                <ArrowRight className="w-3 h-3" />
                              </span>
                            ) : (
                              <span />
                            )}
                            {!isRead && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  markSingleRead(n.id);
                                }}
                                className="text-[10px] font-semibold text-blue-600 hover:underline cursor-pointer"
                              >
                                Mark read
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        <div className="relative pl-2 sm:pl-3 border-l border-slate-200/80" ref={profileRef}>
          <button
            type="button"
            onClick={() => setProfileOpen(!profileOpen)}
            className="flex items-center gap-2.5 rounded-lg py-1 px-1.5 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg bg-blue-600 text-white font-semibold text-xs flex items-center justify-center shrink-0">
              {initials}
            </div>
            <div className="hidden lg:block text-left">
              <p className="text-xs font-semibold text-slate-900 leading-tight">{adminName}</p>
              <p className="text-[11px] text-slate-500 leading-tight">{adminRole}</p>
            </div>
          </button>

          {profileOpen && onLogout && (
            <div className="absolute right-0 mt-2 w-48 bg-white rounded-xl shadow-lg border border-slate-200/90 py-1.5 z-50">
              <div className="px-3.5 py-2 border-b border-slate-100">
                <p className="text-xs font-semibold text-slate-900 truncate">{adminName}</p>
                <p className="text-[11px] text-slate-500 truncate">{adminRole}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(false);
                  onLogout();
                }}
                className="w-full px-3.5 py-2 text-left text-xs font-medium text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
