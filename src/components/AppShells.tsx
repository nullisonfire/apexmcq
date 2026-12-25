import { LocalizedText as L } from './LocalizedText';
import { translateUiText, useAppLanguage } from '../lib/i18n';
import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  BookOpen,
  CreditCard,
  FileCheck2,
  GraduationCap,
  Heart,
  History,
  Headphones,
  LayoutDashboard,
  Languages,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Shield,
  ShieldAlert,
  Sun,
  Ticket,
  User,
} from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { SlideDrawer } from './DesignSystem';


export function PorikkhaBrand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2.5 text-left">
      <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#142b52] via-[#1d3c70] to-[#2563eb] text-white shadow-lg shadow-blue-950/20">
        <GraduationCap className="absolute right-1 top-0.5 h-4 w-4 text-teal-300" />
        <span className="pt-1 text-base font-black tracking-tight">PG</span>
      </span>
      {!compact && <span className="min-w-0 leading-tight"><span className="block truncate text-[15px] font-extrabold text-[#142b52] dark:text-white">পরীক্ষা ঘর</span><span className="block text-[9px] font-bold uppercase tracking-[.2em] text-slate-500 dark:text-slate-400">PORIKKHA GHOR</span></span>}
    </span>
  );
}

export function LanguageToggle() {
  const [language, setLanguage] = useState<'bn' | 'en'>(() => {
    try { return window.localStorage.getItem('porikkha-language') === 'en' ? 'en' : 'bn'; } catch { return 'bn'; }
  });
  useEffect(() => { document.documentElement.lang = language; }, [language]);
  const toggle = () => {
    const next = language === 'bn' ? 'en' : 'bn';
    setLanguage(next);
    try { window.localStorage.setItem('porikkha-language', next); } catch { /* optional preference */ }
    document.documentElement.lang = next;
    window.dispatchEvent(new CustomEvent('porikkha-language-change', { detail: next }));
  };
  return <button type="button" onClick={toggle} aria-label="Change language" title="Change language" className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-white/70 px-3 text-xs font-bold text-[#1d3c70] transition hover:border-blue-300 hover:bg-blue-50 dark:bg-slate-900/70 dark:text-blue-300 dark:hover:bg-slate-800"><Languages className="h-4 w-4" />{language === 'bn' ? 'EN' : 'বাংলা'}</button>;
}

export function PublicHeader() {
  const { path, navigate, firebaseUser, role, settings, theme, toggleTheme } = usePlatform();
  const language = useAppLanguage();
  const t = (value: string) => translateUiText(value, language);
  const [mobileOpen, setMobileOpen] = useState(false);

  const go = (to: string) => {
    setMobileOpen(false);
    navigate(to);
  };

  const navLinks = [
    { label: 'Classes', to: '/classes' },
    { label: 'Free Exam', to: '/classes/free-exam' },
    { label: 'Plans', to: '/plans' },
    { label: 'Support', to: '/contact' },
  ];

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-[var(--border-hairline)] bg-white/90 shadow-sm shadow-slate-900/[0.02] backdrop-blur-xl dark:bg-[#09142a]/90">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-[72px] flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Brand wordmark only */}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              go('/');
            }}
            className="text-base sm:text-lg font-extrabold font-display tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            <PorikkhaBrand />
          </a>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            {navLinks.map((link) => {
              const active = path === link.to;
              return (
                <a
                  key={link.to}
                  href={link.to}
                  onClick={(e) => {
                    e.preventDefault();
                    go(link.to);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-sky-700 dark:text-sky-400 font-semibold'
                      : 'hover:text-sky-700 dark:hover:text-sky-400'
                  }`}
                >
                  {t(link.label)}
                </a>
              );
            })}
          </nav>

          {/* Zone 3: Theme toggle (desktop) + Primary CTA + mobile drawer button */}
          <div className="flex items-center gap-2 shrink-0">
            <LanguageToggle />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="hidden md:flex w-9 h-9 items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {firebaseUser && (role === 'root' || role === 'admin') && (
              <button
                type="button"
                onClick={() => go(role === 'root' ? '/root' : '/admin')}
                className={`hidden sm:inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  role === 'root'
                    ? 'border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                    : 'border-indigo-300 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                }`}
              >
                {role === 'root' ? <ShieldAlert className="w-3.5 h-3.5" /> : <Shield className="w-3.5 h-3.5" />}
                <span>{role === 'root' ? 'Root Console' : 'Admin Console'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => go(firebaseUser ? '/dashboard' : '/login')}
              className="min-h-[38px] sm:min-h-[40px] px-3.5 sm:px-4 py-1.5 text-xs sm:text-sm font-semibold rounded-lg bg-[#1d3c70] hover:bg-blue-700 text-white shadow-md shadow-blue-950/15 transition-all whitespace-nowrap shrink-0 press-subtle cursor-pointer"
            >
              {firebaseUser ? 'Dashboard' : 'Sign In'}
            </button>
            <button
              type="button"
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen(true)}
              className="md:hidden touch-target -mr-2 flex items-center justify-center rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      <SlideDrawer
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        title="পরীক্ষা ঘর"
        footerContent={
          <div className="space-y-2">
            <button
              type="button"
              onClick={toggleTheme}
              className="w-full min-h-[44px] flex items-center justify-between px-3 rounded-lg border border-[var(--border-hairline)] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <span><L>Appearance</L></span>
              <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                {theme === 'dark' ? 'Light' : 'Dark'}
              </span>
            </button>
          </div>
        }
      >
        <div className="space-y-1">
          {[
            { label: 'Home', to: '/' },
            { label: 'Classes & Curriculum', to: '/classes' },
            { label: 'Free Exam', to: '/classes/free-exam' },
            { label: 'Plans & Pricing', to: '/plans' },
            { label: 'Support & Setup Guide', to: '/contact' },
            { label: 'Terms & Conditions', to: '/terms' },
            { label: 'Privacy Policy', to: '/privacy' },
          ].map((item) => {
            const active = path === item.to;
            return (
              <button
                key={item.to}
                type="button"
                onClick={() => go(item.to)}
                className={`w-full min-h-[44px] text-left px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                  active
                    ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 font-semibold'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {item.label}
              </button>
            );
          })}

          {firebaseUser && (role === 'root' || role === 'admin') && (
            <div className="pt-3 mt-3 border-t border-[var(--border-hairline)] space-y-1">
              <p className="px-3.5 pb-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                Management Consoles
              </p>
              <button
                type="button"
                onClick={() => go('/admin')}
                className="w-full min-h-[44px] flex items-center gap-2.5 px-3.5 py-2.5 text-sm font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded-lg cursor-pointer"
              >
                <Shield className="w-4 h-4 shrink-0" />
                <span><L>Admin Console</L></span>
              </button>
              {role === 'root' && (
                <button
                  type="button"
                  onClick={() => go('/root')}
                  className="w-full min-h-[44px] flex items-center gap-2.5 px-3.5 py-2.5 text-sm font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-lg cursor-pointer"
                >
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span><L>Root Console</L></span>
                </button>
              )}
            </div>
          )}
        </div>
      </SlideDrawer>
    </>
  );
}

export function PublicFooter() {
  const { navigate, theme, toggleTheme, settings } = usePlatform();
  return (
    <footer className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] mt-16 sm:mt-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-12 flex flex-col md:flex-row items-start md:items-center justify-between gap-8">
        <div>
          <PorikkhaBrand />
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-md leading-relaxed">
            Structured MCQ preparation for Classes 1–12, SSC, HSC, and open Free Exams.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-500 mt-3">
            © {new Date().getFullYear()} {settings.platformName}. Support: {settings.supportEmail}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-slate-600 dark:text-slate-400">
          <button type="button" onClick={() => navigate('/classes')} className="hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer">
            Classes
          </button>
          <button type="button" onClick={() => navigate('/plans')} className="hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer">
            Pricing Plans
          </button>
          <button type="button" onClick={() => navigate('/terms')} className="hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer">
            Terms & Conditions
          </button>
          <button type="button" onClick={() => navigate('/privacy')} className="hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer">
            Privacy Policy
          </button>
          <button type="button" onClick={() => navigate('/contact')} className="hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer">
            Support & Setup Guide
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
          </button>
        </div>
      </div>
    </footer>
  );
}

interface StudentNavItem {
  label: string;
  to: string;
  group: 'Learning' | 'Practice & Review' | 'Access & Account';
  icon: React.ComponentType<{ className?: string }>;
  count?: number;
}

export function StudentShell({
  title,
  breadcrumb,
  actions,
  children,
}: {
  title: string;
  breadcrumb?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const {
    path,
    navigate,
    theme,
    toggleTheme,
    profile,
    role,
    notifications,
    signOutUser,
    firebaseUser,
    settings,
  } = usePlatform();
  const language = useAppLanguage();
  const t = (value: string) => translateUiText(value, language);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('apexmcq_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('apexmcq_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // Ignore storage error
      }
      return next;
    });
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  const navItems: StudentNavItem[] = [
    { label: 'Dashboard', to: '/dashboard', group: 'Learning', icon: LayoutDashboard },
    { label: 'Classes & Free Exam', to: '/classes', group: 'Learning', icon: GraduationCap },
    { label: 'Exam Setup', to: '/exam/setup', group: 'Learning', icon: FileCheck2 },

    { label: 'Wrong Questions', to: '/wrong-questions', group: 'Practice & Review', icon: RotateCcw },
    { label: 'Favourites', to: '/favourites', group: 'Practice & Review', icon: Heart },
    { label: 'Exam History', to: '/history', group: 'Practice & Review', icon: History },
    { label: 'Analytics', to: '/analytics', group: 'Practice & Review', icon: BarChart3 },

    { label: 'Plans & Pricing', to: '/plans', group: 'Access & Account', icon: CreditCard },
    { label: 'Subscriptions', to: '/subscriptions', group: 'Access & Account', icon: BookOpen },
    { label: 'Redeem Voucher', to: '/redeem-voucher', group: 'Access & Account', icon: Ticket },
    { label: 'Notifications', to: '/notifications', group: 'Access & Account', icon: Bell, count: unreadCount },
    { label: 'Security & Sessions', to: '/security', group: 'Access & Account', icon: Shield },
    { label: 'Live Support', to: '/support', group: 'Access & Account', icon: Headphones },
    { label: 'Profile', to: '/profile', group: 'Access & Account', icon: User },
  ];

  const groups: Array<StudentNavItem['group']> = ['Learning', 'Practice & Review', 'Access & Account'];

  const isNavActive = (to: string) =>
    path === to ||
    (to === '/classes' && (path.startsWith('/classes/') || path.startsWith('/subjects/'))) ||
    (to !== '/dashboard' && to !== '/classes' && path.startsWith(to + '/'));

  const handleNav = (to: string) => {
    setSidebarOpen(false);
    navigate(to);
  };

  const mobileTabs = [
    { label: 'Home', to: '/dashboard', icon: LayoutDashboard },
    { label: 'Classes', to: '/classes', icon: GraduationCap },
    { label: 'Exam', to: '/exam/setup', icon: FileCheck2 },
    { label: 'Mistakes', to: '/wrong-questions', icon: RotateCcw },
  ];

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex" data-console="student">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] transition-[width] duration-200 ease-out ${
          collapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div className="h-[72px] px-3.5 flex items-center justify-between border-b border-[var(--border-hairline)] bg-gradient-to-r from-[#142b52]/[0.04] to-teal-500/[0.04]">
          {!collapsed && (
            <button
              type="button"
              onClick={() => handleNav('/')}
              className="text-base font-extrabold font-display tracking-tight text-slate-900 dark:text-slate-100 truncate pl-1 cursor-pointer"
            >
              <PorikkhaBrand />
            </button>
          )}
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="w-9 h-9 mx-auto lg:mx-0 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        <nav aria-label="Student Navigation" className="flex-1 overflow-y-auto p-2.5 space-y-4">
          {groups.map((grp) => {
            const items = navItems.filter((item) => item.group === grp);
            return (
              <div key={t(grp)} className="space-y-0.5">
                {!collapsed && (
                  <p className="px-3 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                    {grp}
                  </p>
                )}
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = isNavActive(item.to);
                  return (
                    <button
                      key={item.to}
                      type="button"
                      title={collapsed ? item.label : undefined}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => handleNav(item.to)}
                      className={`w-full flex items-center ${
                        collapsed ? 'justify-center px-2' : 'justify-between px-3'
                      } gap-2.5 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer relative ${
                        active
                          ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 font-semibold'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon className="w-4 h-4 shrink-0" />
                        {!collapsed && <span className="truncate">{t(item.label)}</span>}
                      </span>
                      {!collapsed && item.count ? (
                        <span className="font-mono tabular-nums text-xs font-semibold text-sky-700 dark:text-sky-400">
                          {item.count}
                        </span>
                      ) : null}
                      {collapsed && item.count ? (
                        <span
                          aria-label={`${item.count} unread`}
                          className="absolute top-1.5 right-2 w-2 h-2 rounded-full bg-sky-600 dark:bg-sky-400"
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            );
          })}

          {(role === 'admin' || role === 'root') && (
            <div className="pt-3 border-t border-[var(--border-hairline)] space-y-1">
              {!collapsed && (
                <p className="px-3 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                  Management Consoles
                </p>
              )}
              <button
                type="button"
                title={collapsed ? 'Admin Console' : undefined}
                onClick={() => handleNav('/admin')}
                className={`w-full flex items-center ${
                  collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
                } py-2 rounded-lg text-sm font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer`}
              >
                <Shield className="w-4 h-4 shrink-0" />
                {!collapsed && <span><L>Admin Console</L></span>}
              </button>
              {role === 'root' && (
                <button
                  type="button"
                  title={collapsed ? 'Root Console' : undefined}
                  onClick={() => handleNav('/root')}
                  className={`w-full flex items-center ${
                    collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
                  } py-2 rounded-lg text-sm font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer`}
                >
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  {!collapsed && <span><L>Root Console</L></span>}
                </button>
              )}
            </div>
          )}
        </nav>

        <div className="p-2.5 border-t border-[var(--border-hairline)] space-y-1.5">
          {firebaseUser ? (
            <>
              {!collapsed && (
                <div className="px-3 py-1.5">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {profile?.displayName || firebaseUser.displayName || 'Student'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {firebaseUser.email}
                  </p>
                </div>
              )}
              <button
                type="button"
                title={collapsed ? 'Sign Out' : undefined}
                onClick={signOutUser}
                className={`w-full flex items-center ${
                  collapsed ? 'justify-center px-2' : 'gap-2 px-3'
                } py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer`}
              >
                <LogOut className="w-4 h-4 shrink-0" />
                {!collapsed && <span><L>Sign Out</L></span>}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => handleNav('/login')}
              className="w-full py-2 px-3 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs sm:text-sm font-semibold cursor-pointer"
            >
              {collapsed ? 'In' : 'Sign In with Google'}
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Full Navigation SlideDrawer */}
      <SlideDrawer
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        title={settings.platformName}
        footerContent={
          firebaseUser ? (
            <div className="space-y-2">
              <div className="px-2 py-1">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {profile?.displayName || firebaseUser.displayName || 'Student'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {firebaseUser.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSidebarOpen(false);
                  void signOutUser();
                }}
                className="w-full min-h-[44px] flex items-center gap-2 px-3 rounded-lg border border-[var(--border-hairline)] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span><L>Sign Out</L></span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => handleNav('/login')}
              className="w-full min-h-[44px] rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold cursor-pointer"
            >
              Sign In with Google
            </button>
          )
        }
      >
        <nav aria-label="Student Mobile Navigation" className="space-y-4">
          {groups.map((grp) => {
            const items = navItems.filter((item) => item.group === grp);
            return (
              <div key={grp} className="space-y-0.5">
                <p className="px-3 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                  {grp}
                </p>
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = isNavActive(item.to);
                  return (
                    <button
                      key={item.to}
                      type="button"
                      onClick={() => handleNav(item.to)}
                      className={`w-full min-h-[44px] flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm font-medium cursor-pointer ${
                        active
                          ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 font-semibold'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{t(item.label)}</span>
                      </span>
                      {item.count ? (
                        <span className="font-mono tabular-nums text-xs font-semibold text-sky-700 dark:text-sky-400">
                          {item.count}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            );
          })}

          {(role === 'admin' || role === 'root') && (
            <div className="pt-3 border-t border-[var(--border-hairline)] space-y-1">
              <p className="px-3 pb-1 text-[11px] font-medium text-slate-400"><L>Management Consoles</L></p>
              <button
                type="button"
                onClick={() => handleNav('/admin')}
                className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
              >
                <Shield className="w-4 h-4" />
                <span><L>Admin Console</L></span>
              </button>
              {role === 'root' && (
                <button
                  type="button"
                  onClick={() => handleNav('/root')}
                  className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                >
                  <ShieldAlert className="w-4 h-4" />
                  <span><L>Root Console</L></span>
                </button>
              )}
            </div>
          )}
        </nav>
      </SlideDrawer>

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact Header (48px mobile / 60px desktop to maximize study canvas) */}
        <header className="h-[64px] sticky top-0 z-20 bg-white/90 dark:bg-[#0f172a]/90 backdrop-blur-xl border-b border-[var(--border-hairline)] px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-3 shadow-sm shadow-slate-900/[0.02]">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden touch-target -ml-2 flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              {breadcrumb && (
                <p className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400 truncate leading-none mb-0.5">
                  {breadcrumb}
                </p>
              )}
              <h1 className="text-sm sm:text-base lg:text-lg font-bold font-display text-slate-900 dark:text-slate-100 truncate">
                {title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <LanguageToggle />
            {actions}
            <button
              type="button"
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              onClick={toggleTheme}
              className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-lg border border-[var(--border-hairline)] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main
          key={path}
          id="main-content"
          data-page-motion
          className="flex-1 p-4 sm:p-6 lg:p-8 pb-22 lg:pb-8 max-w-7xl w-full mx-auto animate-fade-in"
        >
          {children}
        </main>
      </div>

      {/* First-Class Mobile Bottom Navigation Bar (Thumb-Ergonomic 5-Slot Bar) */}
      <nav
        aria-label="Mobile quick navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#0f172a]/95 backdrop-blur-md border-t border-[var(--border-hairline)] pb-safe"
      >
        <div className="grid grid-cols-5 h-14 max-w-lg mx-auto">
          {mobileTabs.map((tab) => {
            const Icon = tab.icon;
            const active = isNavActive(tab.to);
            return (
              <button
                key={tab.to}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => handleNav(tab.to)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'text-sky-700 dark:text-sky-400 font-semibold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate max-w-full px-0.5">{t(tab.label)}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open full menu"
            className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer relative"
          >
            <Menu className="w-4 h-4 shrink-0" />
            <span><L>More</L></span>
            {unreadCount > 0 && (
              <span
                aria-label={`${unreadCount} unread notifications`}
                className="absolute top-2 right-1/2 translate-x-3 w-1.5 h-1.5 rounded-full bg-sky-600 dark:bg-sky-400"
              />
            )}
          </button>
        </div>
      </nav>
    </div>
  );
}
