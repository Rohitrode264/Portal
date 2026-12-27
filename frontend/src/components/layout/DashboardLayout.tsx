import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Menu, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { Icon } from '../ui/Icon';

type UserRole = 'ADMIN' | 'TEACHER' | 'ASSISTANT' | 'STUDENT';

type NavItem = {
  label: string;
  shortLabel?: string;
  icon: string;
  path: string;
  roles: UserRole[];
  mobilePrimary?: boolean;
};

const navItems: NavItem[] = [
  { label: 'Dashboard',  shortLabel: 'Home',     icon: 'home',           path: '/dashboard',        roles: ['STUDENT'], mobilePrimary: true },
  { label: 'Calendar',   shortLabel: 'Calendar', icon: 'calendar_month', path: '/calendar',         roles: ['ADMIN', 'TEACHER', 'ASSISTANT', 'STUDENT'], mobilePrimary: true },
  { label: 'Classes',    shortLabel: 'Classes',  icon: 'class',          path: '/classes',          roles: ['ADMIN', 'TEACHER', 'ASSISTANT'], mobilePrimary: true },
  { label: 'Exams',      shortLabel: 'Exams',    icon: 'description',    path: '/exams',            roles: ['ADMIN', 'TEACHER', 'ASSISTANT'], mobilePrimary: true },
  { label: 'Students',   shortLabel: 'Students', icon: 'group',          path: '/students',         roles: ['ADMIN', 'TEACHER'], mobilePrimary: true },
  { label: 'Directory',  shortLabel: 'Bank',     icon: 'folder_open',    path: '/directory',        roles: ['ADMIN', 'TEACHER', 'ASSISTANT'] },
  { label: 'Teachers',   shortLabel: 'Teachers', icon: 'school',         path: '/admin/teachers',   roles: ['ADMIN'], mobilePrimary: true },
  { label: 'Assistants', shortLabel: 'Staff',    icon: 'manage_accounts', path: '/admin/assistants', roles: ['ADMIN'] },
  { label: 'Active OTPs', shortLabel: 'OTPs',    icon: 'pin',            path: '/admin/otps',       roles: ['ADMIN'] },
  { label: 'Settings',   shortLabel: 'Settings', icon: 'settings',       path: '/settings',         roles: ['ADMIN', 'TEACHER', 'ASSISTANT', 'STUDENT'], mobilePrimary: true },
];

const ROLE_BADGE: Record<string, string> = {
  ADMIN:     'bg-primary-container text-on-primary-container',
  TEACHER:   'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200',
  ASSISTANT: 'bg-warning-container text-on-warning-container',
  STUDENT:   'bg-tertiary-container text-on-tertiary-container',
};

export function DashboardLayout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  useEffect(() => {
    setMobileDrawerOpen(false);
    setShowMobileMenu(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileDrawerOpen]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onResize = () => {
      if (mq.matches) {
        setMobileDrawerOpen(false);
        document.body.style.overflow = '';
      }
    };
    mq.addEventListener('change', onResize);
    return () => mq.removeEventListener('change', onResize);
  }, []);

  const allowedNavItems = navItems.filter((item) => user && item.roles.includes(user.role));
  const bottomNavItems = allowedNavItems
    .filter((item) => item.mobilePrimary)
    .slice(0, 5);

  const isActive = (path: string) =>
    location.pathname === path || location.pathname.startsWith(path + '/');

  const initials =
    user?.name?.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'U';
  const roleBadge = ROLE_BADGE[user?.role || ''] || 'bg-surface-container text-on-surface-variant';

  const handleNavClick = (path: string) => {
    navigate(path);
    setMobileDrawerOpen(false);
  };

  return (
    <div className="flex min-h-dvh lg:h-dvh lg:overflow-hidden bg-surface text-on-surface">
      {/* ── Mobile Drawer Backdrop ────────────────────────────────────────── */}
      <AnimatePresence>
        {mobileDrawerOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
            onClick={() => setMobileDrawerOpen(false)}
            className="fixed inset-0 z-[999] bg-black/45 backdrop-blur-[2px] lg:hidden"
          />
        )}
      </AnimatePresence>

      {/* ── DESKTOP RAIL / MOBILE SLIDE-OVER DRAWER ───────────────────────── */}
      <aside
        className={`fixed inset-y-0 left-0 z-[1000] lg:static lg:translate-x-0 lg:h-dvh flex flex-col shrink-0 overflow-hidden bg-surface-container-lowest border-r border-outline-variant/70 rounded-r-3xl lg:rounded-none transition-[width,transform] duration-300 ease-[cubic-bezier(0.2,0,0,1)] will-change-transform ${
          collapsed ? 'w-[84px]' : 'w-[264px]'
        } ${
          mobileDrawerOpen
            ? 'translate-x-0 shadow-2xl pointer-events-auto'
            : '-translate-x-full pointer-events-none lg:pointer-events-auto lg:shadow-none'
        }`}
      >
        {/* Brand Header */}
        <div
          className={`h-16 px-4 flex items-center shrink-0 border-b border-outline-variant/50 ${
            collapsed ? 'justify-center' : 'justify-between gap-2.5'
          }`}
        >
          {!collapsed && (
            <button
              type="button"
              onClick={() => handleNavClick('/dashboard')}
              className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
            >
              <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 overflow-hidden">
                <img
                  src="/images/merit_logo.png"
                  alt="Merit"
                  className="w-full h-full object-contain"
                  onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                />
              </div>
              <div className="min-w-0">
                <p className="text-[15px] font-bold text-on-surface leading-tight truncate">
                  Merit
                </p>
                <p className="text-[10px] font-semibold text-on-surface-variant uppercase tracking-wider truncate">
                  By New Career Point
                </p>
              </div>
            </button>
          )}

          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden lg:flex w-9 h-9 rounded-full hover:bg-surface-container items-center justify-center text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer shrink-0"
          >
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>

          <button
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden w-9 h-9 rounded-full hover:bg-surface-container flex items-center justify-center text-on-surface-variant cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Navigation Links */}
        <nav
          className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain no-scrollbar py-4 ${
            collapsed ? 'px-2 space-y-1.5' : 'px-3 space-y-1'
          }`}
        >
          {allowedNavItems.map((item) => {
            const active = isActive(item.path);
            if (collapsed) {
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => handleNavClick(item.path)}
                  title={item.label}
                  className={`w-full py-1.5 flex flex-col items-center gap-1 transition-colors cursor-pointer group ${
                    active ? 'text-on-surface' : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <div
                    className={`w-14 h-8 rounded-full flex items-center justify-center transition-colors ${
                      active
                        ? 'bg-primary-container text-on-primary-container'
                        : 'group-hover:bg-surface-container'
                    }`}
                  >
                    <Icon name={item.icon} size={19} filled={active} />
                  </div>
                  <span className="text-[10.5px] font-medium leading-none truncate max-w-[70px]">
                    {item.shortLabel || item.label}
                  </span>
                </button>
              );
            }

            return (
              <button
                key={item.path}
                type="button"
                onClick={() => handleNavClick(item.path)}
                className={`w-full h-11 px-4 rounded-full flex items-center gap-3 text-[13.5px] text-left transition-all active:scale-[0.98] cursor-pointer ${
                  active
                    ? 'bg-primary-container text-on-primary-container font-semibold'
                    : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface font-medium'
                }`}
              >
                <Icon name={item.icon} size={19} filled={active} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Footer */}
        <div className="p-3 border-t border-outline-variant/50 space-y-1.5 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className={`w-full h-10 rounded-full flex items-center gap-3 text-[13px] font-medium text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors cursor-pointer ${
              collapsed ? 'justify-center px-0' : 'px-4'
            }`}
          >
            <Icon name={isDark ? 'light_mode' : 'dark_mode'} size={18} />
            {!collapsed && <span>{isDark ? 'Light mode' : 'Dark mode'}</span>}
          </button>

          {!collapsed ? (
            <div className="px-3 py-2.5 rounded-2xl bg-surface-container-low flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-primary text-on-primary flex items-center justify-center text-xs font-bold shrink-0">
                {initials}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-on-surface truncate leading-tight">
                  {user?.name}
                </p>
                <span
                  className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full mt-1 uppercase tracking-wide leading-none ${roleBadge}`}
                >
                  {user?.role?.toLowerCase()}
                </span>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => handleNavClick('/settings')}
              title={user?.name}
              className="w-10 h-10 mx-auto rounded-full bg-primary text-on-primary flex items-center justify-center text-xs font-bold cursor-pointer"
            >
              {initials}
            </button>
          )}

          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            className={`w-full h-10 rounded-full flex items-center gap-3 text-[13px] font-medium text-on-surface-variant hover:bg-error-container/70 hover:text-error transition-colors cursor-pointer ${
              collapsed ? 'justify-center px-0' : 'px-4'
            }`}
          >
            <Icon name="logout" size={18} />
            {!collapsed && <span>Sign out</span>}
          </button>
        </div>
      </aside>

      {/* ── MAIN CONTENT AREA (Native Scroll on Mobile, Independent Pane on Desktop) ── */}
      <div className="flex-1 flex flex-col min-w-0 overflow-x-clip lg:h-dvh lg:overflow-y-auto lg:overscroll-y-contain">
        {/* Mobile Top App Bar */}
        <header className="lg:hidden sticky top-0 z-40 h-16 px-4 bg-surface/95 backdrop-blur-md border-b border-outline-variant/60 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="w-10 h-10 rounded-full bg-surface-container-low border border-outline-variant/70 hover:bg-surface-container flex items-center justify-center text-on-surface-variant cursor-pointer shrink-0"
            >
              <Menu size={18} />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <img
                src="/images/merit_logo.png"
                alt="Merit"
                className="w-9 h-9 rounded-lg object-contain shrink-0"
                onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
              />
              <div className="min-w-0">
                <p className="text-[14px] font-bold text-on-surface leading-tight truncate">
                  Merit
                </p>
                <p className="text-[9.5px] font-semibold text-on-surface-variant uppercase tracking-wider leading-tight truncate">
                  By New Career Point
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="w-9 h-9 rounded-full bg-surface-container-low border border-outline-variant/70 hover:bg-surface-container flex items-center justify-center text-on-surface-variant cursor-pointer"
            >
              <Icon name={isDark ? 'light_mode' : 'dark_mode'} size={17} />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowMobileMenu((v) => !v)}
                aria-label="Account menu"
                className="w-9 h-9 rounded-full bg-primary text-on-primary flex items-center justify-center text-xs font-bold cursor-pointer"
              >
                {initials}
              </button>
              {showMobileMenu && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setShowMobileMenu(false)}
                  />
                  <div className="absolute right-0 mt-2 w-56 rounded-2xl bg-surface-container-lowest border border-outline-variant shadow-xl py-1.5 z-50 animate-scale-in overflow-hidden">
                    <div className="px-4 py-3 border-b border-outline-variant/60">
                      <p className="text-xs font-bold text-on-surface truncate">{user?.name}</p>
                      <p className="text-[11px] text-on-surface-variant truncate mt-0.5">
                        {user?.email || user?.cpId}
                      </p>
                      <span
                        className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full mt-1.5 uppercase tracking-wide ${roleBadge}`}
                      >
                        {user?.role?.toLowerCase()}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowMobileMenu(false);
                        navigate('/settings');
                      }}
                      className="w-full text-left px-4 py-2.5 text-[13px] font-medium text-on-surface-variant hover:bg-surface-container hover:text-on-surface flex items-center gap-2.5 cursor-pointer"
                    >
                      <Icon name="settings" size={16} /> Settings
                    </button>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full text-left px-4 py-2.5 text-[13px] font-medium text-error hover:bg-error-container/50 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Icon name="logout" size={16} /> Sign out
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Page Container */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-28 lg:py-8 lg:pb-10 animate-fade-in">
          {children}
        </main>
      </div>

      {/* ── MOBILE M3 BOTTOM NAVIGATION BAR (Top 5 Core Items) ────────────── */}
      {bottomNavItems.length > 0 && (
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-surface-container-lowest/95 backdrop-blur-md border-t border-outline-variant/60 px-2 pt-2 pb-[max(0.65rem,env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-around gap-1">
            {bottomNavItems.map((item) => {
              const active = isActive(item.path);
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => handleNavClick(item.path)}
                  className={`flex-1 min-w-0 flex flex-col items-center justify-center py-0.5 text-[11px] transition-colors cursor-pointer ${
                    active ? 'text-on-surface font-semibold' : 'text-on-surface-variant font-medium'
                  }`}
                >
                  <div
                    className={`w-14 h-8 rounded-full flex items-center justify-center transition-colors ${
                      active ? 'bg-primary-container text-on-primary-container' : ''
                    }`}
                  >
                    <Icon name={item.icon} size={20} filled={active} />
                  </div>
                  <span className="mt-1 truncate max-w-full">
                    {item.shortLabel || item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}
