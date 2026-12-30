import { useState, useEffect } from 'react';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { api } from '../../lib/api';
import toast from 'react-hot-toast';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { FormField } from '../../components/ui/FormField';
import { Icon } from '../../components/ui/Icon';
import { LoadingSpinner } from '../../components/ui/LoadingSpinner';

type ActiveOtp = {
  _id: string;
  identifier: string;
  otp: string;
  name: string;
  phone: string;
  role: string;
  expiresAt: string;
  lastSentAt?: string;
  resendCount: number;
  createdAt: string;
  cetBucket?: string;
  deliveryStatus?: 'QUEUED' | 'SENDING' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
  deliveryChannel?: 'WHATSAPP' | 'ADMIN';
  phoneUsed?: string;
  deliveryAttempts?: number;
  lastDeliveryError?: string;
  deliveredAt?: string;
};

type OtpEventItem = {
  _id: string;
  identifier: string;
  studentName?: string;
  phone?: string;
  reason: string;
  message: string;
  createdAt: string;
};

type FilterCategory = 'ALL' | 'FAILED' | 'EXPIRING' | 'PCM' | 'PCB';

function getDeliveryBadgeStyle(status?: ActiveOtp['deliveryStatus']) {
  switch (status) {
    case 'DELIVERED':
    case 'READ':
      return { bg: 'var(--success-light)', fg: 'var(--success)', border: 'var(--success-muted)', label: status === 'READ' ? 'Read' : 'Delivered', icon: 'done_all' };
    case 'FAILED':
      return { bg: 'var(--danger-light)', fg: 'var(--danger)', border: 'var(--danger-muted)', label: 'Failed', icon: 'error' };
    case 'QUEUED':
    case 'SENDING':
      return { bg: 'var(--warning-light)', fg: 'var(--warning)', border: 'var(--warning-muted)', label: status === 'SENDING' ? 'Sending…' : 'Queued', icon: 'schedule_send' };
    case 'SENT':
    default:
      return { bg: 'var(--accent-light)', fg: 'var(--accent)', border: 'var(--border)', label: 'Sent to Meta', icon: 'send' };
  }
}

export function AdminOtpPage() {
  const [otps, setOtps] = useState<ActiveOtp[]>([]);
  const [events, setEvents] = useState<OtpEventItem[]>([]);
  const [showEvents, setShowEvents] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [filterCategory, setFilterCategory] = useState<FilterCategory>('ALL');

  // Generate modal
  const [isGenerateModalOpen, setGenerateModalOpen] = useState(false);
  const [generateIdInput, setGenerateIdInput] = useState('');
  const [generating, setGenerating] = useState(false);
  const [generatedResult, setGeneratedResult] = useState<ActiveOtp | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    fetchOtps(true);
    const pollInterval = setInterval(() => fetchOtps(false), 5000);
    const timerInterval = setInterval(() => setNow(Date.now()), 1000);

    return () => {
      clearInterval(pollInterval);
      clearInterval(timerInterval);
    };
  }, []);

  const fetchOtps = async (initial = false) => {
    if (initial) setLoading(true);
    try {
      const [otpRes, eventRes] = await Promise.all([
        api.get('/auth/admin/otps'),
        api.get('/auth/admin/otp-events').catch(() => ({ data: { events: [] } })),
      ]);
      setOtps(otpRes.data.otps || []);
      setEvents(eventRes.data.events || []);
    } catch {
      if (initial) toast.error('Failed to load active OTPs');
    } finally {
      if (initial) setLoading(false);
      setRefreshing(false);
    }
  };

  const handleRetryDelivery = async (otpId: string) => {
    setRetryingId(otpId);
    try {
      const res = await api.post(`/auth/admin/otps/${otpId}/retry`);
      toast.success(res.data.message || 'OTP re-queued for WhatsApp delivery');
      fetchOtps(false);
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to retry WhatsApp delivery');
    } finally {
      setRetryingId(null);
    }
  };

  const handleManualRefresh = () => {
    setRefreshing(true);
    fetchOtps(false);
  };

  const handleCopyOtp = (otpCode: string, id: string) => {
    navigator.clipboard.writeText(otpCode);
    setCopiedId(id);
    toast.success(`Copied OTP ${otpCode}`);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleDeleteOtp = async (id: string, identifier: string) => {
    if (!window.confirm(`Clear the active OTP for ${identifier}?`)) return;
    try {
      await api.delete(`/auth/admin/otps/${id}`);
      toast.success('OTP cleared');
      setOtps((prev) => prev.filter((o) => o._id !== id));
    } catch {
      toast.error('Failed to clear OTP');
    }
  };

  const handleGenerateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!generateIdInput.trim()) return;
    setGenerating(true);
    try {
      const res = await api.post('/auth/admin/otps/generate', {
        identifier: generateIdInput.trim(),
      });
      toast.success(res.data.message || 'OTP generated');
      setGeneratedResult(res.data.otp);
      fetchOtps(false);
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to generate OTP');
    } finally {
      setGenerating(false);
    }
  };

  const getRemainingTime = (expiresAtStr: string) => {
    const expireTime = new Date(expiresAtStr).getTime();
    const totalDuration = 5 * 60;
    const diff = Math.max(0, Math.floor((expireTime - now) / 1000));
    const mins = Math.floor(diff / 60);
    const secs = diff % 60;
    const percentLeft = Math.min(100, Math.max(0, (diff / totalDuration) * 100));

    return {
      diff,
      formatted: `${mins}:${secs.toString().padStart(2, '0')}`,
      isExpired: diff <= 0,
      isUrgent: diff < 60,
      isWarning: diff < 120,
      percentLeft,
    };
  };

  const filteredOtps = otps.filter((o) => {
    const rem = getRemainingTime(o.expiresAt);
    if (filterCategory === 'FAILED' && o.deliveryStatus !== 'FAILED') return false;
    if (filterCategory === 'EXPIRING' && (rem.diff <= 0 || rem.diff >= 120)) return false;
    if (filterCategory === 'PCM' && o.cetBucket !== 'PCM') return false;
    if (filterCategory === 'PCB' && o.cetBucket !== 'PCB') return false;

    if (!search.trim()) return true;
    const term = search.trim().toLowerCase();
    return (
      o.identifier.toLowerCase().includes(term) ||
      o.name.toLowerCase().includes(term) ||
      (o.phone ? o.phone.includes(term) : false)
    );
  });

  const failedCount = otps.filter((o) => o.deliveryStatus === 'FAILED').length;
  const expiringSoonCount = otps.filter((o) => {
    const rem = getRemainingTime(o.expiresAt);
    return rem.diff > 0 && rem.diff < 120;
  }).length;
  const pcmCount = otps.filter((o) => o.cetBucket === 'PCM').length;
  const pcbCount = otps.filter((o) => o.cetBucket === 'PCB').length;
  const resentCount = otps.filter((o) => o.resendCount > 0).length;

  return (
    <DashboardLayout>
      <div className="space-y-6 pb-10">
        {/* ── Header ──────────────────────────────────────────────────────── */}
        <div className="flex items-start justify-between flex-wrap gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-page-title">Active OTPs</h1>
              <span
                style={{
                  background: 'var(--success-light)',
                  color: 'var(--success)',
                  borderColor: 'var(--success-muted)',
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold"
              >
                <span
                  style={{ background: 'var(--success)' }}
                  className="w-1.5 h-1.5 rounded-full animate-pulse"
                />
                Live
              </span>
            </div>
            <p className="text-secondary mt-1">
              Real-time student verification codes. Codes clear automatically once used.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="md"
              onClick={handleManualRefresh}
              disabled={refreshing}
            >
              <Icon
                name="refresh"
                size={16}
                className={refreshing ? 'animate-spin mr-1.5' : 'mr-1.5'}
              />
              Refresh
            </Button>

            <Button
              variant="primary"
              size="md"
              onClick={() => {
                setGenerateIdInput('');
                setGeneratedResult(null);
                setGenerateModalOpen(true);
              }}
            >
              <Icon name="add" size={16} className="mr-1.5" />
              Generate OTP
            </Button>
          </div>
        </div>

        {/* ── KPI Summary Strip ───────────────────────────────────────────── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div
            style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
            className="rounded-2xl border p-4 shadow-2xs flex items-center justify-between"
          >
            <div>
              <p
                style={{ color: 'var(--text-muted)' }}
                className="text-[11px] font-semibold uppercase tracking-wider"
              >
                Active Total
              </p>
              <p
                style={{ color: 'var(--text)' }}
                className="text-2xl font-bold tabular-nums mt-1"
              >
                {otps.length}
              </p>
            </div>
            <div
              style={{ background: 'var(--surface-sub)', color: 'var(--text-sub)' }}
              className="w-10 h-10 rounded-xl flex items-center justify-center"
            >
              <Icon name="pin" size={20} />
            </div>
          </div>

          <div
            style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
            className="rounded-2xl border p-4 shadow-2xs flex items-center justify-between"
          >
            <div>
              <p
                style={{ color: 'var(--text-muted)' }}
                className="text-[11px] font-semibold uppercase tracking-wider"
              >
                Expiring &lt; 2m
              </p>
              <p
                style={{ color: expiringSoonCount > 0 ? 'var(--warning)' : 'var(--text)' }}
                className="text-2xl font-bold tabular-nums mt-1"
              >
                {expiringSoonCount}
              </p>
            </div>
            <div
              style={{
                background: expiringSoonCount > 0 ? 'var(--warning-light)' : 'var(--surface-sub)',
                color: expiringSoonCount > 0 ? 'var(--warning)' : 'var(--text-muted)',
              }}
              className="w-10 h-10 rounded-xl flex items-center justify-center"
            >
              <Icon name="timer" size={20} />
            </div>
          </div>

          <div
            style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
            className="rounded-2xl border p-4 shadow-2xs flex items-center justify-between"
          >
            <div>
              <p
                style={{ color: 'var(--text-muted)' }}
                className="text-[11px] font-semibold uppercase tracking-wider"
              >
                Resent Codes
              </p>
              <p
                style={{ color: 'var(--text)' }}
                className="text-2xl font-bold tabular-nums mt-1"
              >
                {resentCount}
              </p>
            </div>
            <div
              style={{ background: 'var(--surface-sub)', color: 'var(--text-sub)' }}
              className="w-10 h-10 rounded-xl flex items-center justify-center"
            >
              <Icon name="repeat" size={20} />
            </div>
          </div>

          <div
            style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
            className="rounded-2xl border p-4 shadow-2xs flex items-center justify-between"
          >
            <div>
              <p
                style={{ color: 'var(--text-muted)' }}
                className="text-[11px] font-semibold uppercase tracking-wider"
              >
                By Group
              </p>
              <div className="flex items-center gap-2 mt-1.5 text-xs font-semibold tabular-nums">
                <span style={{ color: 'var(--text)' }}>PCM {pcmCount}</span>
                <span style={{ color: 'var(--border-hover)' }}>·</span>
                <span style={{ color: 'var(--text)' }}>PCB {pcbCount}</span>
              </div>
            </div>
            <div
              style={{ background: 'var(--accent-light)', color: 'var(--accent)' }}
              className="w-10 h-10 rounded-xl flex items-center justify-center"
            >
              <Icon name="school" size={20} />
            </div>
          </div>
        </div>

        {/* ── Search & Filter Toolbar ─────────────────────────────────────── */}
        <div
          style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
          className="rounded-2xl border p-3 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3"
        >
          {/* Search Input */}
          <div className="relative flex-1">
            <Icon
              name="search"
              size={18}
              style={{ color: 'var(--text-muted)' }}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              type="text"
              placeholder="Search by CP ID (e.g. 4960), student name, or phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                background: 'var(--surface-sub)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
              className="w-full h-10 pl-10 pr-9 rounded-xl border text-[13.5px] font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all placeholder:text-[var(--text-placeholder)]"
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                style={{ color: 'var(--text-muted)' }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg hover:opacity-75 cursor-pointer"
                title="Clear search"
              >
                <Icon name="close" size={16} />
              </button>
            )}
          </div>

          <div className="flex items-center justify-between md:justify-end gap-2 flex-wrap">
            {/* Category Tabs */}
            <div
              style={{ background: 'var(--surface-sub)', borderColor: 'var(--border)' }}
              className="flex items-center p-1 rounded-xl border gap-0.5"
            >
              {(
                [
                  { id: 'ALL', label: 'All', count: otps.length },
                  { id: 'FAILED', label: 'Failed', count: failedCount },
                  { id: 'EXPIRING', label: 'Expiring', count: expiringSoonCount },
                  { id: 'PCM', label: 'PCM', count: pcmCount },
                  { id: 'PCB', label: 'PCB', count: pcbCount },
                ] as const
              ).map((cat) => {
                const active = filterCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    onClick={() => setFilterCategory(cat.id)}
                    style={
                      active
                        ? { background: 'var(--primary)', color: 'var(--primary-text)' }
                        : { color: 'var(--text-muted)' }
                    }
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>{cat.label}</span>
                    <span
                      style={{
                        opacity: active ? 0.85 : 0.7,
                      }}
                      className="text-[10.5px] font-mono tabular-nums"
                    >
                      {cat.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* View Toggle */}
            <div
              style={{ background: 'var(--surface-sub)', borderColor: 'var(--border)' }}
              className="flex items-center p-1 rounded-xl border gap-0.5"
            >
              <button
                onClick={() => setViewMode('cards')}
                style={
                  viewMode === 'cards'
                    ? { background: 'var(--surface)', color: 'var(--text)' }
                    : { color: 'var(--text-muted)' }
                }
                className="w-8 h-7 flex items-center justify-center rounded-lg transition-all cursor-pointer shadow-2xs"
                title="Card view"
              >
                <Icon name="grid_view" size={16} />
              </button>
              <button
                onClick={() => setViewMode('table')}
                style={
                  viewMode === 'table'
                    ? { background: 'var(--surface)', color: 'var(--text)' }
                    : { color: 'var(--text-muted)' }
                }
                className="w-8 h-7 flex items-center justify-center rounded-lg transition-all cursor-pointer shadow-2xs"
                title="Table view"
              >
                <Icon name="table_rows" size={16} />
              </button>
            </div>
          </div>
        </div>

        {/* ── Blocked / Failed Login Diagnostics (last 24h) ─────────────── */}
        {events.length > 0 && (
          <div
            style={{ background: 'var(--surface)', borderColor: 'var(--danger-muted)' }}
            className="rounded-2xl border overflow-hidden shadow-2xs"
          >
            <button
              type="button"
              onClick={() => setShowEvents((v) => !v)}
              className="w-full px-4 py-3 flex items-center justify-between gap-3 cursor-pointer hover:opacity-90"
            >
              <div className="flex items-center gap-2.5 text-left min-w-0">
                <Icon name="report" size={18} style={{ color: 'var(--danger)' }} className="shrink-0" />
                <div className="min-w-0">
                  <p style={{ color: 'var(--text)' }} className="text-xs sm:text-[13px] font-bold truncate">
                    Blocked &amp; Failed OTP Events (Last 24h): {events.length}
                  </p>
                  <p style={{ color: 'var(--text-muted)' }} className="text-[11px] truncate">
                    Latest: {events[0].identifier} — {events[0].reason.replace(/_/g, ' ')} ({events[0].message})
                  </p>
                </div>
              </div>
              <Icon
                name={showEvents ? 'expand_less' : 'expand_more'}
                size={18}
                style={{ color: 'var(--text-muted)' }}
                className="shrink-0"
              />
            </button>
            {showEvents && (
              <div
                style={{ borderColor: 'var(--border)' }}
                className="border-t max-h-64 overflow-y-auto divide-y"
              >
                {events.map((ev) => (
                  <div
                    key={ev._id}
                    style={{ borderColor: 'var(--border)' }}
                    className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <span style={{ color: 'var(--text)' }} className="font-mono font-bold mr-2">
                        {ev.identifier}
                      </span>
                      {ev.studentName && (
                        <span style={{ color: 'var(--text-sub)' }} className="font-medium mr-2">
                          {ev.studentName}
                        </span>
                      )}
                      <span
                        style={{
                          background: 'var(--danger-light)',
                          color: 'var(--danger)',
                        }}
                        className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase mr-2"
                      >
                        {ev.reason.replace(/_/g, ' ')}
                      </span>
                      <span style={{ color: 'var(--text-muted)' }} className="text-[11.5px]">
                        {ev.message}
                      </span>
                    </div>
                    <span style={{ color: 'var(--text-muted)' }} className="font-mono text-[10.5px] shrink-0">
                      {new Date(ev.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Content Area ────────────────────────────────────────────────── */}
        {loading ? (
          <div className="py-24 flex flex-col items-center justify-center gap-3">
            <LoadingSpinner />
            <p style={{ color: 'var(--text-muted)' }} className="text-xs font-medium">
              Syncing active OTPs...
            </p>
          </div>
        ) : filteredOtps.length === 0 ? (
          <div
            style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
            className="py-16 px-6 rounded-2xl border text-center space-y-3"
          >
            <div
              style={{ background: 'var(--surface-sub)', color: 'var(--text-muted)' }}
              className="w-14 h-14 mx-auto rounded-2xl flex items-center justify-center"
            >
              <Icon name={search ? 'search_off' : 'mark_chat_read'} size={28} />
            </div>
            <div>
              <p style={{ color: 'var(--text)' }} className="text-base font-bold">
                {search
                  ? `No active OTP matches "${search}"`
                  : filterCategory !== 'ALL'
                  ? 'No OTPs matching this filter'
                  : 'No active OTPs right now'}
              </p>
              <p style={{ color: 'var(--text-muted)' }} className="text-xs max-w-md mx-auto mt-1">
                {search
                  ? 'Verify the CP ID or partial number entered, or clear your search filter.'
                  : 'When students request a login OTP, it appears here until verified or expired.'}
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              {search && (
                <Button size="sm" variant="secondary" onClick={() => setSearch('')}>
                  Clear Filter
                </Button>
              )}
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  setGenerateIdInput('');
                  setGeneratedResult(null);
                  setGenerateModalOpen(true);
                }}
              >
                <Icon name="add" size={15} className="mr-1" />
                Generate OTP
              </Button>
            </div>
          </div>
        ) : viewMode === 'cards' ? (
          /* ── CARDS GRID VIEW ───────────────────────────────────────────── */
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredOtps.map((item) => {
              const rem = getRemainingTime(item.expiresAt);
              const isCopied = copiedId === item._id;

              return (
                <div
                  key={item._id}
                  style={{
                    background: 'var(--surface)',
                    borderColor: 'var(--border)',
                  }}
                  className="rounded-2xl border p-4 flex flex-col justify-between relative overflow-hidden shadow-2xs hover:shadow-sm transition-shadow"
                >
                  {/* Subtle 2px expiry bar */}
                  <div
                    style={{ background: 'var(--surface-sub)' }}
                    className="absolute top-0 left-0 right-0 h-0.5"
                  >
                    <div
                      className="h-full transition-all duration-1000"
                      style={{
                        width: `${rem.percentLeft}%`,
                        background: rem.isUrgent
                          ? 'var(--danger)'
                          : rem.isWarning
                          ? 'var(--warning)'
                          : 'var(--success)',
                      }}
                    />
                  </div>

                  {/* Header */}
                  <div className="flex items-start justify-between gap-3 pt-1">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        style={{
                          background: 'var(--surface-sub)',
                          color: 'var(--text)',
                          borderColor: 'var(--border)',
                        }}
                        className="w-10 h-10 rounded-xl border flex items-center justify-center font-bold text-sm shrink-0"
                      >
                        {item.name.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p
                          style={{ color: 'var(--text)' }}
                          className="font-semibold text-[14px] truncate"
                        >
                          {item.name}
                        </p>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span
                            style={{ color: 'var(--text-muted)' }}
                            className="font-mono text-[11.5px] font-medium"
                          >
                            #{item.identifier}
                          </span>
                          {item.cetBucket && (
                            <Badge
                              variant={item.cetBucket === 'PCM' ? 'blue' : 'green'}
                              size="sm"
                            >
                              {item.cetBucket}
                            </Badge>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Timer Pill */}
                    <span
                      style={{
                        background: rem.isExpired
                          ? 'var(--surface-sub)'
                          : rem.isUrgent
                          ? 'var(--danger-light)'
                          : rem.isWarning
                          ? 'var(--warning-light)'
                          : 'var(--success-light)',
                        color: rem.isExpired
                          ? 'var(--text-muted)'
                          : rem.isUrgent
                          ? 'var(--danger)'
                          : rem.isWarning
                          ? 'var(--warning)'
                          : 'var(--success)',
                        borderColor: rem.isExpired
                          ? 'var(--border)'
                          : rem.isUrgent
                          ? 'var(--danger-muted)'
                          : rem.isWarning
                          ? 'var(--warning-muted)'
                          : 'var(--success-muted)',
                      }}
                      className="px-2 py-0.5 rounded-full border text-[11px] font-mono font-semibold inline-flex items-center gap-1 shrink-0 tabular-nums"
                    >
                      <Icon name="timer" size={12} />
                      {rem.isExpired ? 'Expired' : rem.formatted}
                    </span>
                  </div>

                  {/* OTP Box */}
                  <div
                    style={{
                      background: 'var(--surface-sub)',
                      borderColor: 'var(--border)',
                    }}
                    className="rounded-xl border p-3.5 my-3.5"
                  >
                    <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
                      <span
                        style={{ color: 'var(--text-muted)' }}
                        className="text-[10.5px] font-semibold uppercase tracking-wider"
                      >
                        Verification Code
                      </span>
                      <div className="flex items-center gap-1.5">
                        {(() => {
                          const dStyle = getDeliveryBadgeStyle(item.deliveryStatus);
                          return (
                            <span
                              style={{
                                background: dStyle.bg,
                                color: dStyle.fg,
                                borderColor: dStyle.border,
                              }}
                              title={item.lastDeliveryError || `Sent via ${item.deliveryChannel || 'WHATSAPP'}`}
                              className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded border"
                            >
                              <Icon name={dStyle.icon} size={11} />
                              {dStyle.label}
                            </span>
                          );
                        })()}
                        {item.resendCount > 0 && (
                          <span
                            style={{
                              background: 'var(--accent-light)',
                              color: 'var(--accent)',
                            }}
                            className="text-[10px] font-semibold px-1.5 py-0.5 rounded"
                          >
                            Resent {item.resendCount}×
                          </span>
                        )}
                      </div>
                    </div>
                    {item.lastDeliveryError && (
                      <p
                        style={{ color: item.deliveryStatus === 'FAILED' ? 'var(--danger)' : 'var(--warning)' }}
                        className="text-[10.5px] leading-snug mb-2 break-words"
                      >
                        {item.lastDeliveryError}
                      </p>
                    )}

                    <div className="grid grid-cols-6 gap-1.5">
                      {item.otp.split('').map((digit, idx) => (
                        <div
                          key={idx}
                          style={{
                            background: 'var(--surface)',
                            borderColor: 'var(--border)',
                            color: 'var(--text)',
                          }}
                          className="h-10 rounded-lg border flex items-center justify-center font-mono text-lg font-bold tabular-nums select-all"
                        >
                          {digit}
                        </div>
                      ))}
                    </div>

                    <button
                      onClick={() => handleCopyOtp(item.otp, item._id)}
                      style={
                        isCopied
                          ? { background: 'var(--success)', color: '#FFFFFF' }
                          : { background: 'var(--primary)', color: 'var(--primary-text)' }
                      }
                      className="w-full mt-3 h-9 rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer hover:opacity-90"
                    >
                      <Icon name={isCopied ? 'check' : 'content_copy'} size={14} />
                      <span>{isCopied ? 'Copied' : 'Copy OTP'}</span>
                    </button>
                  </div>

                  {/* Footer */}
                  <div
                    style={{ borderColor: 'var(--border)' }}
                    className="pt-2.5 border-t flex items-center justify-between text-xs"
                  >
                    {item.phone ? (
                      <a
                        href={`https://wa.me/${item.phone.replace(/\D/g, '')}`}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: 'var(--text-muted)' }}
                        className="font-mono text-[11.5px] flex items-center gap-1.5 hover:opacity-80 transition-opacity"
                        title="Open in WhatsApp"
                      >
                        <Icon name="chat" size={14} style={{ color: 'var(--success)' }} />
                        <span>{item.phone}</span>
                      </a>
                    ) : (
                      <span style={{ color: 'var(--text-muted)' }} className="text-[11.5px]">
                        Sent{' '}
                        {new Date(item.lastSentAt || item.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    )}

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleRetryDelivery(item._id)}
                        disabled={retryingId === item._id || rem.isExpired}
                        style={{ color: 'var(--primary)' }}
                        className="px-2 py-1 rounded-lg hover:bg-indigo-500/10 transition-colors flex items-center gap-1 cursor-pointer font-medium text-[11.5px] disabled:opacity-40"
                        title="Re-send OTP on registered WhatsApp"
                      >
                        <Icon name="refresh" size={13} className={retryingId === item._id ? 'animate-spin' : ''} />
                        <span>Retry</span>
                      </button>
                      <button
                        onClick={() => handleDeleteOtp(item._id, item.identifier)}
                        style={{ color: 'var(--danger)' }}
                        className="px-2 py-1 rounded-lg hover:bg-red-500/10 transition-colors flex items-center gap-1 cursor-pointer font-medium text-[11.5px]"
                        title="Clear / Invalidate OTP"
                      >
                        <Icon name="delete" size={14} />
                        <span>Clear</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* ── TABLE VIEW ────────────────────────────────────────────────── */
          <div className="table-shell">
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>CP ID</th>
                    <th>Group</th>
                    <th className="text-center">OTP Code</th>
                    <th>Delivery</th>
                    <th>Expires</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOtps.map((item) => {
                    const rem = getRemainingTime(item.expiresAt);
                    const isCopied = copiedId === item._id;

                    return (
                      <tr
                        key={item._id}
                        style={{ borderColor: 'var(--border)' }}
                        className="hover:bg-[var(--table-row-hover)] transition-colors text-[13.5px]"
                      >
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <div
                              style={{
                                background: 'var(--surface-sub)',
                                color: 'var(--text)',
                                borderColor: 'var(--border)',
                              }}
                              className="w-8 h-8 rounded-lg border flex items-center justify-center font-bold text-xs shrink-0"
                            >
                              {item.name.charAt(0).toUpperCase()}
                            </div>
                            <div>
                              <p style={{ color: 'var(--text)' }} className="font-semibold">
                                {item.name}
                              </p>
                              {item.phone && (
                                <p
                                  style={{ color: 'var(--text-muted)' }}
                                  className="text-[11px] font-mono"
                                >
                                  {item.phone}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="px-4 py-3.5">
                          <span
                            style={{ color: 'var(--text-sub)' }}
                            className="font-mono text-xs font-semibold"
                          >
                            #{item.identifier}
                          </span>
                        </td>

                        <td className="px-4 py-3.5">
                          {item.cetBucket ? (
                            <Badge
                              variant={item.cetBucket === 'PCM' ? 'blue' : 'green'}
                              size="sm"
                            >
                              {item.cetBucket}
                            </Badge>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>—</span>
                          )}
                        </td>

                        <td className="px-5 py-3.5 text-center">
                          <button
                            onClick={() => handleCopyOtp(item.otp, item._id)}
                            style={{
                              background: 'var(--surface-sub)',
                              borderColor: 'var(--border)',
                              color: 'var(--text)',
                            }}
                            className="inline-flex items-center gap-2 px-3 py-1 rounded-lg border font-mono text-sm font-bold tracking-widest hover:opacity-80 transition-all cursor-pointer"
                            title="Copy OTP"
                          >
                            <span>{item.otp}</span>
                            <Icon
                              name={isCopied ? 'check' : 'content_copy'}
                              size={14}
                              style={{ color: isCopied ? 'var(--success)' : 'var(--text-muted)' }}
                            />
                          </button>
                        </td>

                        <td className="px-4 py-3.5">
                          {(() => {
                            const dStyle = getDeliveryBadgeStyle(item.deliveryStatus);
                            return (
                              <span
                                style={{
                                  background: dStyle.bg,
                                  color: dStyle.fg,
                                  borderColor: dStyle.border,
                                }}
                                title={item.lastDeliveryError || `Channel: ${item.deliveryChannel || 'WHATSAPP'}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold"
                              >
                                <Icon name={dStyle.icon} size={12} />
                                {dStyle.label}
                              </span>
                            );
                          })()}
                        </td>

                        <td className="px-4 py-3.5">
                          <span
                            style={{
                              color: rem.isExpired
                                ? 'var(--text-muted)'
                                : rem.isUrgent
                                ? 'var(--danger)'
                                : rem.isWarning
                                ? 'var(--warning)'
                                : 'var(--success)',
                            }}
                            className="text-xs font-mono font-semibold tabular-nums inline-flex items-center gap-1"
                          >
                            <Icon name="timer" size={13} />
                            {rem.isExpired ? 'Expired' : rem.formatted}
                          </span>
                        </td>

                        <td className="px-5 py-3.5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleRetryDelivery(item._id)}
                              disabled={retryingId === item._id || rem.isExpired}
                              style={{ color: 'var(--primary)' }}
                              className="p-1.5 rounded-lg hover:bg-indigo-500/10 transition-colors cursor-pointer disabled:opacity-40"
                              title="Re-send OTP on registered WhatsApp"
                            >
                              <Icon name="refresh" size={15} className={retryingId === item._id ? 'animate-spin' : ''} />
                            </button>
                            <Button
                              size="sm"
                              variant={isCopied ? 'primary' : 'secondary'}
                              onClick={() => handleCopyOtp(item.otp, item._id)}
                            >
                              {isCopied ? 'Copied' : 'Copy'}
                            </Button>
                            <button
                              onClick={() => handleDeleteOtp(item._id, item.identifier)}
                              style={{ color: 'var(--danger)' }}
                              className="p-1.5 rounded-lg hover:bg-red-500/10 transition-colors cursor-pointer"
                              title="Clear OTP"
                            >
                              <Icon name="delete" size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* ── Generate OTP Modal ──────────────────────────────────────────── */}
      <Modal
        isOpen={isGenerateModalOpen}
        onClose={() => {
          setGenerateModalOpen(false);
          setGeneratedResult(null);
        }}
        title="Generate Student OTP"
      >
        {generatedResult ? (
          <div className="space-y-4">
            <div
              style={{
                background: 'var(--surface-sub)',
                borderColor: 'var(--border)',
              }}
              className="p-5 rounded-xl border text-center space-y-2.5"
            >
              <p style={{ color: 'var(--text)' }} className="text-sm font-bold">
                {generatedResult.name}
              </p>
              <p style={{ color: 'var(--text-muted)' }} className="font-mono text-xs">
                #{generatedResult.identifier}
              </p>

              <div className="flex items-center justify-center gap-1.5 py-2">
                {generatedResult.otp.split('').map((digit, idx) => (
                  <div
                    key={idx}
                    style={{
                      background: 'var(--surface)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                    }}
                    className="w-10 h-12 rounded-lg border flex items-center justify-center font-mono text-2xl font-bold select-all"
                  >
                    {digit}
                  </div>
                ))}
              </div>

              <p style={{ color: 'var(--text-muted)' }} className="text-[11px]">
                Valid for 10 minutes. Clears automatically once used.
              </p>
            </div>

            <div className="flex gap-2">
              <Button
                variant="primary"
                className="flex-1"
                onClick={() => {
                  navigator.clipboard.writeText(generatedResult.otp);
                  toast.success('OTP copied');
                }}
              >
                <Icon name="content_copy" size={15} className="mr-1.5" />
                Copy OTP
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setGenerateModalOpen(false);
                  setGeneratedResult(null);
                }}
              >
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleGenerateSubmit} className="space-y-4">
            <p style={{ color: 'var(--text-muted)' }} className="text-xs leading-relaxed">
              Enter the student&apos;s CP ID or trailing digits (e.g.{' '}
              <span style={{ color: 'var(--text)' }} className="font-mono font-semibold">
                4960
              </span>
              ) to generate a fresh 6-digit OTP immediately.
            </p>

            <FormField label="Student CP ID or Digits" required>
              <input
                type="text"
                value={generateIdInput}
                onChange={(e) => setGenerateIdInput(e.target.value)}
                placeholder="e.g. CP20264960 or 4960"
                style={{
                  background: 'var(--input-bg)',
                  borderColor: 'var(--input-border)',
                  color: 'var(--text)',
                }}
                className="w-full h-10 px-3 rounded-xl border text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 uppercase transition-all"
                autoFocus
                required
              />
            </FormField>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setGenerateModalOpen(false)}
                disabled={generating}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={generating || !generateIdInput.trim()}
              >
                {generating ? 'Generating...' : 'Generate OTP'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </DashboardLayout>
  );
}
