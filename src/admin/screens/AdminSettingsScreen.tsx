import React, { useState, useEffect } from 'react';
import {
  Check,
  RefreshCw,
  Search,
  Eye,
  EyeOff,
  LogOut,
  Save,
} from 'lucide-react';
import { api } from '../../services/api';
import { FeatureDefinition } from '../types';

interface AdminSettingsScreenProps {
  initialActiveTab?: 'platform' | 'profile' | 'audit';
  onTabChange?: (tab: 'platform' | 'profile' | 'audit') => void;
  onShowToast?: (msg: string, type?: 'success' | 'danger') => void;
  onLogout?: () => void;
}

export const AdminSettingsScreen: React.FC<AdminSettingsScreenProps> = ({
  initialActiveTab = 'platform',
  onTabChange,
  onShowToast,
  onLogout,
}) => {
  const [activeTab, setActiveTabState] = useState<'platform' | 'profile' | 'audit'>(initialActiveTab);

  useEffect(() => {
    setActiveTabState(initialActiveTab);
    if (initialActiveTab === 'audit') {
      loadAuditLogs();
    }
  }, [initialActiveTab]);

  const setActiveTab = (tab: 'platform' | 'profile' | 'audit') => {
    setActiveTabState(tab);
    onTabChange?.(tab);
  };
  const [saving, setSaving] = useState(false);
  const [savingFeatures, setSavingFeatures] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');

  const [platformSettings, setPlatformSettings] = useState({
    platformName: 'ShopPOS SaaS Platform',
    supportEmail: 'zumooflex.official@gmail.com',
    supportPhone: '01915647290',
    currencySymbol: '৳',
    maintenanceMode: false,
  });

  // Global default features
  const [featureDefinitions, setFeatureDefinitions] = useState<FeatureDefinition[]>([]);
  const [globalFeatures, setGlobalFeatures] = useState<Record<string, boolean>>({});
  const [applyToAllStores, setApplyToAllStores] = useState(false);

  // Admin Profile
  const [profile, setProfile] = useState({
    name: 'Admin Manager',
    email: 'admin@shoppos.com',
    newPassword: '',
    confirmPassword: '',
  });
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  const loadSettings = async () => {
    try {
      const [settingsRes, featuresRes] = await Promise.all([
        api.getAdminSettings().catch(() => null),
        api.getAdminFeatures().catch(() => null),
      ]);

      if (settingsRes?.settings) {
        setPlatformSettings((prev) => ({ ...prev, ...settingsRes.settings }));
      }
      if (settingsRes?.currentAdmin) {
        setProfile((prev) => ({
          ...prev,
          name: settingsRes.currentAdmin.name || prev.name,
          email: settingsRes.currentAdmin.email || prev.email,
        }));
      }
      if (featuresRes?.definitions) {
        setFeatureDefinitions(featuresRes.definitions);
        const initial: Record<string, boolean> = {};
        featuresRes.definitions.forEach((def: FeatureDefinition) => {
          initial[def.key] =
            featuresRes.globalFeatures && typeof featuresRes.globalFeatures[def.key] === 'boolean'
              ? featuresRes.globalFeatures[def.key]
              : def.defaultValue;
        });
        setGlobalFeatures(initial);
      }
    } catch {}
  };

  const loadAuditLogs = async () => {
    try {
      setAuditLoading(true);
      const res = await api.getAdminAuditLogs();
      if (res?.logs) setAuditLogs(res.logs);
    } catch {
    } finally {
      setAuditLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSavePlatform = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateAdminPlatformSettings(platformSettings);
      onShowToast?.('Platform settings saved.', 'success');
    } catch (err: any) {
      onShowToast?.(err?.message || 'Failed to update settings.', 'danger');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveGlobalFeatures = async () => {
    setSavingFeatures(true);
    try {
      const res = await api.updateGlobalFeatures(globalFeatures, applyToAllStores);
      onShowToast?.(res.message || 'Global default features saved.', 'success');
      setApplyToAllStores(false);
    } catch (err: any) {
      onShowToast?.(err?.message || 'Failed to update global features.', 'danger');
    } finally {
      setSavingFeatures(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (profile.newPassword && profile.newPassword !== profile.confirmPassword) {
      onShowToast?.('Passwords do not match.', 'danger');
      return;
    }
    setSaving(true);
    try {
      await api.updateAdminProfile({
        name: profile.name.trim(),
        email: profile.email.trim(),
        password: profile.newPassword || undefined,
      });
      setProfile((prev) => ({ ...prev, newPassword: '', confirmPassword: '' }));
      onShowToast?.('Admin profile updated.', 'success');
    } catch (err: any) {
      onShowToast?.(err?.message || 'Failed to update profile.', 'danger');
    } finally {
      setSaving(false);
    }
  };

  const filteredLogs = auditLogs.filter((log) => {
    if (!auditSearch.trim()) return true;
    const q = auditSearch.toLowerCase();
    return (
      log.action?.toLowerCase().includes(q) ||
      log.details?.toLowerCase().includes(q) ||
      log.userName?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">Settings</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Platform configuration, global defaults, administrator security, and audit trail
          </p>
        </div>

        <div className="flex items-center bg-slate-100 p-1 rounded-lg text-xs font-semibold self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setActiveTab('platform')}
            className={`px-3 py-1.5 rounded-md cursor-pointer ${
              activeTab === 'platform' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
            }`}
          >
            Platform & Features
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className={`px-3 py-1.5 rounded-md cursor-pointer ${
              activeTab === 'profile' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
            }`}
          >
            Admin Profile
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('audit');
              loadAuditLogs();
            }}
            className={`px-3 py-1.5 rounded-md cursor-pointer ${
              activeTab === 'audit' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
            }`}
          >
            Audit Logs
          </button>
        </div>
      </div>

      {/* TAB 1: PLATFORM & GLOBAL FEATURE DEFAULTS */}
      {activeTab === 'platform' && (
        <div className="space-y-5">
          <form onSubmit={handleSavePlatform} className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-4">
            <div className="pb-3 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Platform Configuration</h2>
                <p className="text-[11px] text-slate-500">Brand identity, support details, and maintenance control</p>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save Settings'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Platform Name</label>
                <input
                  type="text"
                  required
                  value={platformSettings.platformName}
                  onChange={(e) => setPlatformSettings({ ...platformSettings, platformName: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Currency Symbol</label>
                <input
                  type="text"
                  required
                  value={platformSettings.currencySymbol}
                  onChange={(e) => setPlatformSettings({ ...platformSettings, currencySymbol: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Support Email</label>
                <input
                  type="email"
                  required
                  value={platformSettings.supportEmail}
                  onChange={(e) => setPlatformSettings({ ...platformSettings, supportEmail: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Support Phone</label>
                <input
                  type="tel"
                  value={platformSettings.supportPhone}
                  onChange={(e) => setPlatformSettings({ ...platformSettings, supportPhone: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-slate-900">Maintenance Mode</p>
                <p className="text-[11px] text-slate-500">
                  Temporarily pause shop operations during system maintenance
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={platformSettings.maintenanceMode}
                onClick={() =>
                  setPlatformSettings({ ...platformSettings, maintenanceMode: !platformSettings.maintenanceMode })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                  platformSettings.maintenanceMode ? 'bg-blue-600' : 'bg-slate-200'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition ${
                    platformSettings.maintenanceMode ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </form>

          {/* Global Feature Defaults */}
          <div className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Global Default Feature Switches</h2>
                <p className="text-[11px] text-slate-500">
                  Defaults applied to newly created shops (for single-shop overrides, open that shop in Shops)
                </p>
              </div>
              <button
                type="button"
                onClick={handleSaveGlobalFeatures}
                disabled={savingFeatures}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer self-start sm:self-auto"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingFeatures ? 'Saving...' : 'Save Global Defaults'}</span>
              </button>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 font-medium cursor-pointer select-none bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2">
              <input
                type="checkbox"
                checked={applyToAllStores}
                onChange={(e) => setApplyToAllStores(e.target.checked)}
                className="rounded text-blue-600 h-3.5 w-3.5"
              />
              <span>Also push these defaults to all existing shops immediately</span>
            </label>

            {featureDefinitions.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {featureDefinitions.map((def) => {
                  const enabled = globalFeatures[def.key] !== false;
                  return (
                    <div
                      key={def.key}
                      className="p-3 rounded-lg border border-slate-200/80 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900">{def.title}</p>
                        <p className="text-[11px] text-slate-500 truncate">{def.description}</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        onClick={() => setGlobalFeatures((prev) => ({ ...prev, [def.key]: !enabled }))}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                          enabled ? 'bg-blue-600' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition ${
                            enabled ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ADMIN PROFILE & SECURITY */}
      {activeTab === 'profile' && (
        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-4">
            <div className="pb-3 border-b border-slate-100">
              <h2 className="text-sm font-semibold text-slate-900">Administrator Profile</h2>
              <p className="text-[11px] text-slate-500">Update your display name, email, or password</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Display Name</label>
                <input
                  type="text"
                  required
                  value={profile.name}
                  onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={profile.email}
                  onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">New Password (optional)</label>
                <div className="relative">
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    value={profile.newPassword}
                    onChange={(e) => setProfile({ ...profile, newPassword: e.target.value })}
                    placeholder="Leave blank to keep unchanged"
                    className="w-full pl-3 pr-9 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
                  >
                    {showNewPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Confirm New Password</label>
                <div className="relative">
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    value={profile.confirmPassword}
                    onChange={(e) => setProfile({ ...profile, confirmPassword: e.target.value })}
                    placeholder="Re-enter new password"
                    className="w-full pl-3 pr-9 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
                  >
                    {showConfirmPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
              {onLogout ? (
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-rose-200 text-rose-600 hover:bg-rose-50 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              ) : (
                <div />
              )}

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{saving ? 'Updating...' : 'Save Profile'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TAB 3: AUDIT LOGS */}
      {activeTab === 'audit' && (
        <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Audit Trail</h2>
              <p className="text-[11px] text-slate-500">Recent administrative events (auto-purged after 2 days)</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Filter logs..."
                  className="pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={loadAuditLogs}
                disabled={auditLoading}
                className="p-1.5 bg-white border border-slate-200 rounded-lg text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${auditLoading ? 'animate-spin text-blue-600' : ''}`} />
              </button>
            </div>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">No audit events recorded.</div>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {filteredLogs.map((log, i) => (
                <div key={log._id || i} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold text-blue-700">{log.action}</span>
                      <span className="text-slate-800 truncate">{log.details}</span>
                    </div>
                    {log.userName && <p className="text-[11px] text-slate-400 mt-0.5">By {log.userName}</p>}
                  </div>
                  <span className="text-slate-400 font-mono text-[11px] shrink-0">
                    {new Date(log.timestamp || log.createdAt || Date.now()).toLocaleString('en-GB', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
