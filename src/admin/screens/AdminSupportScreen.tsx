import React, { useState, useEffect } from 'react';
import {
  Search,
  ArrowLeft,
  Send,
  RefreshCw,
  Store,
  Mail,
  ChevronRight,
  MessageCircle,
  Megaphone,
  X,
  ExternalLink,
} from 'lucide-react';
import { api, invalidateClientCache } from '../../services/api';
import { subscribeToRealtimeEvent } from '../../services/socket';
import { AdminNoticeItem, AdminStoreItem, AdminTicketItem } from '../types';
import { getAdminPath, navigateToUrl, parseRoute } from '../../utils/router';

interface AdminSupportScreenProps {
  searchQuery?: string;
  initialOpenNoticeModal?: boolean;
  initialSelectedTicketId?: string | null;
  onClearNoticeModal?: () => void;
  onClearSelectedTicket?: () => void;
  onNavigateToShop?: (shopId: string) => void;
  onShowToast?: (msg: string, type?: 'success' | 'danger') => void;
  onAlertsChanged?: () => void;
}

const QUICK_REPLY_TEMPLATES = [
  {
    label: 'Payment Activated',
    text: 'Your subscription payment has been verified and your Standard plan is now active. Please refresh your POS once to sync updated limits.',
  },
  {
    label: 'Offline Sync Guide',
    text: 'Offline sales are saved safely in this browser and will sync automatically when internet returns. Please keep the same browser open while online and avoid clearing browser data before sync completes.',
  },
  {
    label: 'Credentials Reset',
    text: 'We have updated your ShopPOS login password / staff PIN. Please sign in with your updated credentials and feel free to update them anytime from Settings.',
  },
  {
    label: 'Resolved Confirmation',
    text: 'We have resolved this issue from our side. Please reload your ShopPOS tab and let us know if you need any further assistance.',
  },
];

function toWhatsappDigits(phone?: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('880') && digits.length >= 13) return digits;
  if (digits.startsWith('0') && digits.length === 11) return `88${digits}`;
  if (digits.length === 10 && digits.startsWith('1')) return `880${digits}`;
  return digits;
}

export const AdminSupportScreen: React.FC<AdminSupportScreenProps> = ({
  searchQuery = '',
  initialOpenNoticeModal = false,
  initialSelectedTicketId = null,
  onClearNoticeModal,
  onClearSelectedTicket,
  onNavigateToShop,
  onShowToast,
  onAlertsChanged,
}) => {
  const [activeView, setActiveView] = useState<'tickets' | 'notices'>('tickets');
  const [tickets, setTickets] = useState<AdminTicketItem[]>([]);
  const [notices, setNotices] = useState<AdminNoticeItem[]>([]);
  const [stores, setStores] = useState<AdminStoreItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [localSearch, setLocalSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'in_progress' | 'resolved'>('all');
  const [selectedTicket, setSelectedTicket] = useState<AdminTicketItem | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replySubmitting, setReplySubmitting] = useState(false);
  const [statusSubmitting, setStatusSubmitting] = useState(false);

  // Send Notice Modal
  const [noticeModalOpen, setNoticeModalOpen] = useState(false);
  const [noticeForm, setNoticeForm] = useState({
    targetStoreId: 'all',
    priority: 'info' as 'info' | 'warning' | 'urgent',
    title: '',
    message: '',
  });
  const [sendingNotice, setSendingNotice] = useState(false);

  const combinedSearch = (searchQuery || localSearch).trim();

  const fetchTickets = async () => {
    try {
      setLoading(true);
      const res = await api.getAdminSupport({
        search: combinedSearch,
        status: statusFilter !== 'all' ? statusFilter : undefined,
      });
      if (res?.tickets) {
        setTickets(res.tickets);
        if (selectedTicket) {
          const fresh = res.tickets.find((t: AdminTicketItem) => t._id === selectedTicket._id);
          if (fresh) setSelectedTicket(fresh);
        }
      }
    } catch (err) {
      console.warn('Fetch support notice:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchNoticesAndStores = async () => {
    try {
      const [noticesRes, storesRes] = await Promise.all([
        api.getAdminNotices().catch(() => null),
        api.getAdminStores().catch(() => null),
      ]);
      if (noticesRes?.notices) setNotices(noticesRes.notices);
      if (storesRes?.stores) setStores(storesRes.stores);
    } catch {}
  };

  useEffect(() => {
    fetchTickets();
  }, [combinedSearch, statusFilter]);

  useEffect(() => {
    fetchNoticesAndStores();

    const handleRealtimeTicket = () => {
      invalidateClientCache('/api/admin/support');
      fetchTickets();
    };
    const unsubTicketUpdated = subscribeToRealtimeEvent('TICKET_UPDATED', handleRealtimeTicket);
    const unsubTicketCreated = subscribeToRealtimeEvent('ticket:created', handleRealtimeTicket);
    const unsubTicketLegacy = subscribeToRealtimeEvent('ticket:updated', handleRealtimeTicket);

    return () => {
      unsubTicketUpdated();
      unsubTicketCreated();
      unsubTicketLegacy();
    };
  }, []);

  useEffect(() => {
    if (initialSelectedTicketId && tickets.length > 0) {
      const match = tickets.find((t) => t._id === initialSelectedTicketId);
      if (match) {
        setActiveView('tickets');
        setSelectedTicket(match);
        onClearSelectedTicket?.();
      }
    }
  }, [initialSelectedTicketId, tickets]);

  useEffect(() => {
    if (selectedTicket?._id) {
      navigateToUrl(getAdminPath('support', { itemId: selectedTicket._id }));
    } else {
      const parsed = parseRoute();
      if (parsed.zone === 'admin' && parsed.adminTab === 'support' && parsed.adminItemId) {
        navigateToUrl(getAdminPath('support'));
      }
    }
  }, [selectedTicket?._id]);

  useEffect(() => {
    if (initialOpenNoticeModal) {
      setNoticeModalOpen(true);
      onClearNoticeModal?.();
    }
  }, [initialOpenNoticeModal]);

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyText.trim()) return;
    setReplySubmitting(true);
    try {
      const res = await api.sendAdminSupportReply(selectedTicket._id, replyText.trim());
      invalidateClientCache('/api/admin');
      if (res?.ticket) setSelectedTicket(res.ticket);
      setReplyText('');
      onShowToast?.('Reply sent.', 'success');
      fetchTickets();
      onAlertsChanged?.();
    } catch (err) {
      onShowToast?.((err as Error).message || 'Failed to send reply.', 'danger');
    } finally {
      setReplySubmitting(false);
    }
  };

  const handleUpdateStatus = async (newStatus: 'open' | 'in_progress' | 'resolved') => {
    if (!selectedTicket) return;
    setStatusSubmitting(true);
    try {
      const res = await api.updateAdminSupportStatus(selectedTicket._id, newStatus);
      invalidateClientCache('/api/admin');
      if (res?.ticket) setSelectedTicket(res.ticket);
      onShowToast?.(`Ticket marked as ${newStatus.replace('_', ' ')}.`, 'success');
      fetchTickets();
      onAlertsChanged?.();
    } catch (err) {
      onShowToast?.((err as Error).message || 'Failed to update status.', 'danger');
    } finally {
      setStatusSubmitting(false);
    }
  };

  const handleSendNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noticeForm.title.trim() || !noticeForm.message.trim()) {
      onShowToast?.('Title and message are required.', 'danger');
      return;
    }
    setSendingNotice(true);
    try {
      const res = await api.sendAdminNotice({
        targetStoreId: noticeForm.targetStoreId,
        priority: noticeForm.priority,
        title: noticeForm.title.trim(),
        message: noticeForm.message.trim(),
      });
      invalidateClientCache('/api/admin');
      onShowToast?.(res.message || 'Admin notice sent.', 'success');
      setNoticeModalOpen(false);
      setNoticeForm({ targetStoreId: 'all', priority: 'info', title: '', message: '' });
      fetchNoticesAndStores();
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to send notice.', 'danger');
    } finally {
      setSendingNotice(false);
    }
  };

  const formatDateTime = (dateStr?: string) => {
    if (!dateStr) return '';
    try {
      return new Date(dateStr).toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return dateStr;
    }
  };

  const openCount = tickets.filter((t) => t.status === 'open').length;
  const progressCount = tickets.filter((t) => t.status === 'in_progress').length;
  const resolvedCount = tickets.filter((t) => t.status === 'resolved').length;

  // TICKET DETAIL VIEW
  if (selectedTicket) {
    const matchedStore = stores.find((s) => (s._id || s.id) === selectedTicket.storeId);
    const ownerPhone = matchedStore?.whatsappPhone || matchedStore?.ownerPhone || matchedStore?.phone || '';
    const waDigits = toWhatsappDigits(ownerPhone);
    const waUrl = waDigits
      ? `https://wa.me/${waDigits}?text=${encodeURIComponent(
          `আসসালামু আলাইকুম ${selectedTicket.ownerName || ''}, আপনার "${selectedTicket.storeName}" দোকানের ShopPOS সাপোর্ট টিকেট #${selectedTicket._id.slice(-6).toUpperCase()} ("${selectedTicket.subject}") সম্পর্কে যোগাযোগ করছি।`
        )}`
      : '';

    return (
      <div className="p-4 sm:p-6 space-y-4 max-w-4xl mx-auto">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setSelectedTicket(null)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Tickets</span>
          </button>
          <button
            type="button"
            onClick={fetchTickets}
            className="p-1.5 text-slate-500 hover:text-slate-800 bg-white border border-slate-200 rounded-lg cursor-pointer"
            title="Refresh ticket"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="font-mono text-xs font-semibold text-blue-700">
                  #{selectedTicket._id.slice(-6).toUpperCase()}
                </span>
                <span
                  className={`text-xs font-semibold capitalize ${
                    selectedTicket.status === 'resolved'
                      ? 'text-emerald-700'
                      : selectedTicket.status === 'in_progress'
                      ? 'text-blue-700'
                      : 'text-amber-700'
                  }`}
                >
                  • {selectedTicket.status.replace('_', ' ')}
                </span>
                <span className="text-[11px] text-slate-500 uppercase font-semibold">
                  Priority: {selectedTicket.priority || 'medium'}
                </span>
              </div>
              <h1 className="text-base font-bold text-slate-900 mt-1">{selectedTicket.subject}</h1>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {selectedTicket.status !== 'in_progress' && (
                <button
                  type="button"
                  disabled={statusSubmitting}
                  onClick={() => handleUpdateStatus('in_progress')}
                  className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Mark In Progress
                </button>
              )}
              {selectedTicket.status !== 'resolved' && (
                <button
                  type="button"
                  disabled={statusSubmitting}
                  onClick={() => handleUpdateStatus('resolved')}
                  className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Mark Resolved
                </button>
              )}
              {selectedTicket.status === 'resolved' && (
                <button
                  type="button"
                  disabled={statusSubmitting}
                  onClick={() => handleUpdateStatus('open')}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Reopen
                </button>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-slate-600 flex-1">
              <div className="flex items-center gap-1.5">
                <Store className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="font-semibold text-slate-800 truncate">{selectedTicket.storeName}</span>
              </div>
              <div className="truncate">Owner: {selectedTicket.ownerName}</div>
              <div className="flex items-center gap-1.5 truncate">
                <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate">{selectedTicket.ownerEmail}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              {waUrl && (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 rounded-lg text-[11px] font-semibold"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp Owner</span>
                </a>
              )}
              {selectedTicket.storeId && onNavigateToShop && (
                <button
                  type="button"
                  onClick={() => onNavigateToShop(selectedTicket.storeId)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-lg text-[11px] font-semibold cursor-pointer"
                >
                  <span>Manage Shop</span>
                  <ExternalLink className="w-3 h-3 text-slate-400" />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <h3 className="text-xs font-semibold text-slate-800">
              Conversation ({selectedTicket.messages?.length || 0})
            </h3>
            <span className="text-[11px] text-slate-400">{formatDateTime(selectedTicket.createdAt)}</span>
          </div>

          <div className="space-y-3 max-h-[50vh] overflow-y-auto pr-1">
            {selectedTicket.messages?.length === 0 ? (
              <p className="text-center text-xs text-slate-400 py-6">No messages yet.</p>
            ) : (
              selectedTicket.messages?.map((msg, idx) => {
                const isAdmin = msg.senderRole === 'SuperAdmin' || msg.senderRole === 'Admin';
                return (
                  <div key={msg.id || idx} className={`flex flex-col ${isAdmin ? 'items-end' : 'items-start'}`}>
                    <span className="text-[10px] text-slate-500 mb-1">
                      {msg.sender} · {formatDateTime(msg.timestamp)}
                    </span>
                    <div
                      className={`max-w-[85%] px-3.5 py-2.5 rounded-xl text-xs leading-relaxed whitespace-pre-wrap ${
                        isAdmin
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-800 border border-slate-200/70'
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <form onSubmit={handleSendReply} className="pt-3 border-t border-slate-100 space-y-2.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] font-medium text-slate-500 mr-1">Quick Replies:</span>
              {QUICK_REPLY_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  disabled={replySubmitting}
                  onClick={() =>
                    setReplyText((prev) => (prev.trim() ? `${prev.trim()}\n\n${tpl.text}` : tpl.text))
                  }
                  className="px-2.5 py-1 bg-slate-100 hover:bg-blue-50 hover:text-blue-700 border border-slate-200/80 hover:border-blue-200 rounded-md text-[11px] font-medium text-slate-700 cursor-pointer transition-colors"
                >
                  {tpl.label}
                </button>
              ))}
            </div>

            <textarea
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Write your reply to the shop owner..."
              rows={3}
              disabled={replySubmitting}
              className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:outline-none focus:border-blue-500 resize-none"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={replySubmitting || !replyText.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{replySubmitting ? 'Sending...' : 'Send Reply'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">Support & Notices</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Respond to shop support tickets and send direct or broadcast notices
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center bg-slate-100 p-1 rounded-lg text-xs font-semibold">
            <button
              type="button"
              onClick={() => setActiveView('tickets')}
              className={`px-3 py-1.5 rounded-md cursor-pointer ${
                activeView === 'tickets' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Tickets ({tickets.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveView('notices')}
              className={`px-3 py-1.5 rounded-md cursor-pointer ${
                activeView === 'notices' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Sent Notices ({notices.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => setNoticeModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
          >
            <Megaphone className="w-3.5 h-3.5" />
            <span>Send Notice</span>
          </button>
        </div>
      </div>

      {activeView === 'tickets' && (
        <>
          <div className="bg-white border border-slate-200/80 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-xs font-medium overflow-x-auto">
              {[
                { id: 'all' as const, label: `All (${tickets.length})` },
                { id: 'open' as const, label: `Open (${openCount})` },
                { id: 'in_progress' as const, label: `In Progress (${progressCount})` },
                { id: 'resolved' as const, label: `Resolved (${resolvedCount})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-md whitespace-nowrap cursor-pointer ${
                    statusFilter === tab.id ? 'bg-white text-slate-900 font-semibold shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative min-w-[200px] flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={localSearch}
                  onChange={(e) => setLocalSearch(e.target.value)}
                  placeholder="Search tickets or shops..."
                  className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <button
                type="button"
                onClick={fetchTickets}
                className="p-1.5 bg-white border border-slate-200 rounded-lg text-slate-500 hover:text-slate-800 cursor-pointer"
                title="Refresh"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-600' : ''}`} />
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden">
            {loading && tickets.length === 0 ? (
              <div className="divide-y divide-slate-100">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <div key={`ticket-skel-${idx}`} className="p-4 space-y-2 animate-pulse">
                    <div className="h-3 w-40 bg-slate-100 rounded" />
                    <div className="h-4 w-64 bg-slate-100 rounded" />
                  </div>
                ))}
              </div>
            ) : tickets.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <MessageCircle className="w-7 h-7 text-slate-300 mx-auto" />
                <p className="text-xs font-semibold text-slate-700">No support tickets found</p>
                {(statusFilter !== 'all' || combinedSearch) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter('all');
                      setLocalSearch('');
                    }}
                    className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md text-[11px] font-semibold cursor-pointer"
                  >
                    Reset Filters
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {tickets.map((t) => {
                  const lastMsg = t.messages && t.messages.length > 0 ? t.messages[t.messages.length - 1].text : '';
                  return (
                    <div
                      key={t._id}
                      onClick={() => setSelectedTicket(t)}
                      className="p-4 hover:bg-slate-50/80 transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 text-[11px] text-slate-500">
                          <span className="font-mono font-semibold text-blue-700">
                            #{t._id.slice(-6).toUpperCase()}
                          </span>
                          <span>·</span>
                          <span className="font-semibold text-slate-700">{t.storeName}</span>
                          <span>·</span>
                          <span>{t.ownerName}</span>
                        </div>
                        <h4 className="text-sm font-semibold text-slate-900">{t.subject}</h4>
                        {lastMsg && <p className="text-xs text-slate-500 line-clamp-1">{lastMsg}</p>}
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span
                          className={`text-xs font-semibold capitalize ${
                            t.status === 'resolved'
                              ? 'text-emerald-700'
                              : t.status === 'in_progress'
                              ? 'text-blue-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {t.status.replace('_', ' ')}
                        </span>
                        <ChevronRight className="w-4 h-4 text-slate-400" />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {activeView === 'notices' && (
        <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden">
          {notices.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Megaphone className="w-7 h-7 text-slate-300 mx-auto" />
              <p className="text-xs font-semibold text-slate-700">No admin notices sent yet</p>
              <p className="text-[11px] text-slate-400">
                Use "Send Notice" to message a specific shop or broadcast to all shops.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {notices.map((n) => (
                <div key={n._id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900">{n.title}</span>
                      <span
                        className={`text-[11px] font-semibold uppercase ${
                          n.priority === 'urgent'
                            ? 'text-rose-600'
                            : n.priority === 'warning'
                            ? 'text-amber-600'
                            : 'text-blue-600'
                        }`}
                      >
                        {n.priority}
                      </span>
                    </div>
                    <p className="text-slate-600">{n.message}</p>
                    <p className="text-[11px] text-slate-400">
                      Target: <strong className="text-slate-600">{n.targetStoreName}</strong> · By {n.senderName}
                    </p>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400 shrink-0">
                    {formatDateTime(n.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SEND NOTICE / BROADCAST MODAL */}
      {noticeModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Send Admin Notice</h2>
                <p className="text-[11px] text-slate-500">Delivered to Owner POS notifications in real time</p>
              </div>
              <button
                type="button"
                onClick={() => setNoticeModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendNotice} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Recipient / Audience</label>
                <select
                  value={noticeForm.targetStoreId}
                  onChange={(e) => setNoticeForm({ ...noticeForm, targetStoreId: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-medium"
                >
                  <optgroup label="Broadcast & Targeted Segments">
                    <option value="all">All Shops (Broadcast · {stores.length})</option>
                    <option value="segment:expiring_soon">
                      Expiring Soon (≤7d · {stores.filter((s) => s.subscriptionHealth === 'expiring_soon').length})
                    </option>
                    <option value="segment:expired">
                      Expired Paid Shops ({stores.filter((s) => s.subscriptionHealth === 'expired').length})
                    </option>
                    <option value="segment:standard">
                      Active Standard Plan Shops (
                      {stores.filter((s) => (s.subscription?.plan || '').toLowerCase() === 'standard' && s.subscriptionHealth !== 'expired').length})
                    </option>
                    <option value="segment:free">
                      Free Plan Shops ({stores.filter((s) => s.subscriptionHealth === 'free').length})
                    </option>
                  </optgroup>
                  <optgroup label="Specific Shop">
                    {stores.map((s) => (
                      <option key={s._id} value={s._id}>
                        {s.name} ({s.branch || 'Main'})
                      </option>
                    ))}
                  </optgroup>
                </select>
                {noticeForm.targetStoreId.startsWith('segment:') && (
                  <p className="text-[11px] text-blue-700 mt-1">
                    Delivered only to shops currently matching this subscription segment.
                  </p>
                )}
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Priority</label>
                <div className="flex gap-2">
                  {(['info', 'warning', 'urgent'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setNoticeForm({ ...noticeForm, priority: p })}
                      className={`flex-1 py-1.5 rounded-lg border capitalize font-semibold cursor-pointer ${
                        noticeForm.priority === p
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Title *</label>
                <input
                  type="text"
                  required
                  value={noticeForm.title}
                  onChange={(e) => setNoticeForm({ ...noticeForm, title: e.target.value })}
                  placeholder="e.g. Scheduled system update tonight"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Message *</label>
                <textarea
                  rows={4}
                  required
                  value={noticeForm.message}
                  onChange={(e) => setNoticeForm({ ...noticeForm, message: e.target.value })}
                  placeholder="Write your notice..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setNoticeModalOpen(false)}
                  className="px-3.5 py-2 border border-slate-200 rounded-lg font-semibold text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sendingNotice}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg font-semibold cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{sendingNotice ? 'Sending...' : 'Send Notice'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
