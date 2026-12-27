import { useState } from 'react';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useNavigate } from 'react-router-dom';
import {
  LogOut, User, Shield, Check, Copy, Sun, Moon, KeyRound, Smartphone, Lock, Palette
} from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import toast from 'react-hot-toast';

const ROLE_META: Record<
  string,
  { label: string; badge: 'blue' | 'purple' | 'amber' | 'green' | 'default'; desc: string }
> = {
  ADMIN: {
    label: 'Administrator',
    badge: 'default',
    desc: 'Full institutional access to staff, batches, papers, and results.',
  },
  TEACHER: {
    label: 'Faculty',
    badge: 'blue',
    desc: 'Create question papers, invigilate exams, and review student analytics.',
  },
  ASSISTANT: {
    label: 'Coordinator',
    badge: 'amber',
    desc: 'Manage section rosters, proctor live sessions, and coordinate exams.',
  },
  STUDENT: {
    label: 'Student',
    badge: 'green',
    desc: 'Attend scheduled tests, inspect scorecards, and track performance.',
  },
};

export function SettingsPage() {
  const { user, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [copiedId, setCopiedId] = useState(false);

  const initials =
    user?.name?.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'U';
  const roleMeta = ROLE_META[user?.role || ''] || {
    label: user?.role || 'Member',
    badge: 'default' as const,
    desc: 'Merit portal account.',
  };

  const handleCopyCpId = async () => {
    if (!user?.cpId) return;
    try {
      await navigator.clipboard.writeText(user.cpId);
      setCopiedId(true);
      toast.success('CP ID copied');
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      toast.error('Unable to copy');
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <DashboardLayout>
      <div className="space-y-6 max-w-3xl mx-auto animate-fade-in">
        {/* ── Page Header ───────────────────────────────────────────── */}
        <div>
          <h1 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-on-surface leading-none">
            Settings & Account
          </h1>
          <p className="text-[13.5px] text-on-surface-variant mt-1.5">
            Manage your Merit profile, display theme, and session security.
          </p>
        </div>

        {/* ── Profile Hero Card ─────────────────────────────────────── */}
        <section className="card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-16 h-16 rounded-full bg-primary text-on-primary flex items-center justify-center text-[20px] font-extrabold shrink-0 shadow-xs">
              {initials}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-[18px] font-bold text-on-surface truncate">
                  {user?.name || 'Portal User'}
                </h2>
                <Badge variant={roleMeta.badge} size="sm" dot>
                  {roleMeta.label}
                </Badge>
              </div>
              <p className="text-[13px] text-on-surface-variant mt-1 truncate">
                {user?.email || roleMeta.desc}
              </p>
            </div>
          </div>

          {user?.cpId && (
            <button
              type="button"
              onClick={handleCopyCpId}
              title="Copy CP ID"
              className="self-start sm:self-center inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-surface-container-low border border-outline-variant hover:bg-surface-container text-[12.5px] font-mono font-semibold text-on-surface transition-all cursor-pointer shrink-0"
            >
              <span>{user.cpId}</span>
              {copiedId ? (
                <Check size={14} className="text-emerald-500" />
              ) : (
                <Copy size={13} className="text-on-surface-variant" />
              )}
            </button>
          )}
        </section>

        {/* ── Appearance Card ───────────────────────────────────────── */}
        <section className="card overflow-hidden">
          <div className="px-5 sm:px-6 py-4 border-b border-outline-variant/65 bg-surface-container-low/45 flex items-center gap-2">
            <Palette size={15} className="text-on-surface-variant" />
            <span className="text-[11.5px] font-bold uppercase tracking-wider text-on-surface-variant">
              Appearance
            </span>
          </div>

          <div className="p-5 sm:p-6 space-y-3">
            <p className="text-[13px] text-on-surface-variant">
              Choose how Merit looks on your device. Dark mode uses pure carbon-black surfaces for comfortable night reading.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {/* Light Theme Option */}
              <button
                type="button"
                onClick={() => {
                  if (isDark) toggleTheme();
                }}
                className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between gap-3 ${
                  !isDark
                    ? 'bg-primary text-on-primary border-primary shadow-xs'
                    : 'bg-surface-container-low/65 border-outline-variant/75 text-on-surface hover:bg-surface-container'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      !isDark
                        ? 'bg-on-primary/15 text-on-primary'
                        : 'bg-surface-container-lowest border border-outline-variant text-on-surface'
                    }`}
                  >
                    <Sun size={18} />
                  </div>
                  <div>
                    <p className="text-[14px] font-bold leading-tight">Clean Light</p>
                    <p className={`text-[11.5px] mt-0.5 ${!isDark ? 'opacity-80' : 'text-on-surface-variant'}`}>
                      Crisp paper white & ink
                    </p>
                  </div>
                </div>
                {!isDark && (
                  <span className="w-6 h-6 rounded-full bg-on-primary text-primary flex items-center justify-center shrink-0">
                    <Check size={13} strokeWidth={3} />
                  </span>
                )}
              </button>

              {/* Carbon Black Dark Theme Option */}
              <button
                type="button"
                onClick={() => {
                  if (!isDark) toggleTheme();
                }}
                className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between gap-3 ${
                  isDark
                    ? 'bg-primary text-on-primary border-primary shadow-xs'
                    : 'bg-surface-container-low/65 border-outline-variant/75 text-on-surface hover:bg-surface-container'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      isDark
                        ? 'bg-on-primary/15 text-on-primary'
                        : 'bg-zinc-900 text-white'
                    }`}
                  >
                    <Moon size={18} />
                  </div>
                  <div>
                    <p className="text-[14px] font-bold leading-tight">Carbon Black</p>
                    <p className={`text-[11.5px] mt-0.5 ${isDark ? 'opacity-80' : 'text-on-surface-variant'}`}>
                      Pure dark obsidian mode
                    </p>
                  </div>
                </div>
                {isDark && (
                  <span className="w-6 h-6 rounded-full bg-on-primary text-primary flex items-center justify-center shrink-0">
                    <Check size={13} strokeWidth={3} />
                  </span>
                )}
              </button>
            </div>
          </div>
        </section>

        {/* ── Account Details Card ──────────────────────────────────── */}
        <section className="card overflow-hidden">
          <div className="px-5 sm:px-6 py-4 border-b border-outline-variant/65 bg-surface-container-low/45 flex items-center gap-2">
            <User size={15} className="text-on-surface-variant" />
            <span className="text-[11.5px] font-bold uppercase tracking-wider text-on-surface-variant">
              Account Details
            </span>
          </div>

          <div className="divide-y divide-outline-variant/60">
            <div className="px-5 sm:px-6 py-4 flex items-center justify-between gap-4">
              <span className="text-[13.5px] text-on-surface-variant">Full Name</span>
              <span className="text-[13.5px] font-semibold text-on-surface text-right">
                {user?.name || '—'}
              </span>
            </div>

            <div className="px-5 sm:px-6 py-4 flex items-center justify-between gap-4">
              <span className="text-[13.5px] text-on-surface-variant">CP ID</span>
              <span className="text-[13.5px] font-semibold font-mono text-on-surface">
                {user?.cpId || '—'}
              </span>
            </div>

            {user?.email && (
              <div className="px-5 sm:px-6 py-4 flex items-center justify-between gap-4">
                <span className="text-[13.5px] text-on-surface-variant">Email Address</span>
                <span className="text-[13.5px] font-semibold text-on-surface truncate max-w-[220px] sm:max-w-none">
                  {user.email}
                </span>
              </div>
            )}

            <div className="px-5 sm:px-6 py-4 flex items-center justify-between gap-4">
              <span className="text-[13.5px] text-on-surface-variant">Access Role</span>
              <Badge variant={roleMeta.badge} size="sm">
                {roleMeta.label}
              </Badge>
            </div>
          </div>
        </section>

        {/* ── Security & Authentication Card ────────────────────────── */}
        <section className="card overflow-hidden">
          <div className="px-5 sm:px-6 py-4 border-b border-outline-variant/65 bg-surface-container-low/45 flex items-center gap-2">
            <Shield size={15} className="text-on-surface-variant" />
            <span className="text-[11.5px] font-bold uppercase tracking-wider text-on-surface-variant">
              Security & Sessions
            </span>
          </div>

          <div className="divide-y divide-outline-variant/60">
            <div className="px-5 sm:px-6 py-4 flex items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-surface-container flex items-center justify-center text-on-surface-variant shrink-0 mt-0.5">
                  <Lock size={16} />
                </div>
                <div>
                  <p className="text-[13.5px] font-semibold text-on-surface">
                    Single-Session Enforcement
                  </p>
                  <p className="text-[12px] text-on-surface-variant mt-0.5">
                    Signing in on a new device automatically signs out previous sessions.
                  </p>
                </div>
              </div>
              <Badge variant="green" size="sm" dot>
                Active
              </Badge>
            </div>

            <div className="px-5 sm:px-6 py-4 flex items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-surface-container flex items-center justify-center text-on-surface-variant shrink-0 mt-0.5">
                  {user?.role === 'STUDENT' ? <Smartphone size={16} /> : <KeyRound size={16} />}
                </div>
                <div>
                  <p className="text-[13.5px] font-semibold text-on-surface">
                    WhatsApp OTP Verification
                  </p>
                  <p className="text-[12px] text-on-surface-variant mt-0.5">
                    Time-limited 6-digit verification codes delivered via New Career Point WhatsApp.
                  </p>
                </div>
              </div>
              <Badge variant="green" size="sm" dot>
                Active
              </Badge>
            </div>
          </div>
        </section>

        {/* ── Sign Out Card ─────────────────────────────────────────── */}
        <section className="card overflow-hidden">
          <button
            type="button"
            onClick={handleLogout}
            className="w-full px-5 sm:px-6 py-4 flex items-center justify-between text-left transition-colors hover:bg-error-container/50 group cursor-pointer"
          >
            <div>
              <p className="text-[14px] font-bold text-error">Sign out of Merit</p>
              <p className="text-[12px] text-on-surface-variant mt-0.5">
                You will need your CP ID and credentials or OTP to sign back in.
              </p>
            </div>
            <div className="w-9 h-9 rounded-full bg-error-container/70 text-error flex items-center justify-center shrink-0 ml-4 group-hover:scale-105 transition-transform">
              <LogOut size={16} />
            </div>
          </button>
        </section>
      </div>
    </DashboardLayout>
  );
}
