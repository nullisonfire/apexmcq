import { LocalizedText as L } from './LocalizedText';
import React, { useEffect } from 'react';
import { Loader2, WifiOff, X } from 'lucide-react';
import { useOnlineStatus } from '../lib/motion';

/* -------------------------------------------------------------------------- */
/*  1. Skip-to-Content & Offline Resilience                                   */
/* -------------------------------------------------------------------------- */

export function SkipToContent({ targetId = 'main-content' }: { targetId?: string }) {
  return (
    <a
      href={`#${targetId}`}
      className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2.5 focus:rounded-lg focus:bg-sky-700 focus:text-white focus:text-sm focus:font-semibold focus:shadow-lg"
    >
      Skip to main content
    </a>
  );
}

export function OfflineBanner() {
  const online = useOnlineStatus();
  if (online) return null;
  return (
    <div
      role="status"
      aria-live="assertive"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[55] max-w-md w-[calc(100vw-2rem)] bg-slate-900 dark:bg-slate-800 text-white border border-slate-700 rounded-xl px-4 py-3 shadow-lg flex items-center gap-3 text-xs animate-toast-in"
    >
      <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
      <p className="leading-snug">
        You are currently offline. Exam selections remain cached locally; reconnect before submitting.
      </p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  2. Tactile Buttons (Consistent Hierarchy + 44px Mobile Ergonomics)        */
/* -------------------------------------------------------------------------- */

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'admin' | 'root';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-sky-700 hover:bg-sky-800 text-white border border-transparent shadow-xs disabled:opacity-50',
  secondary:
    'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 disabled:opacity-50',
  ghost:
    'bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800/80 text-slate-700 dark:text-slate-300 border border-transparent disabled:opacity-50',
  danger:
    'bg-rose-600 hover:bg-rose-700 text-white border border-transparent shadow-xs disabled:opacity-50',
  admin:
    'bg-indigo-600 hover:bg-indigo-700 text-white border border-transparent shadow-xs disabled:opacity-50',
  root:
    'bg-amber-700 hover:bg-amber-800 text-white border border-transparent shadow-xs disabled:opacity-50',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[38px] sm:min-h-[34px] px-3 py-1.5 text-xs font-semibold rounded-lg gap-1.5',
  md: 'min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm font-semibold rounded-lg gap-2',
  lg: 'min-h-[48px] px-5 py-2.5 text-sm font-semibold rounded-lg gap-2',
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  fullWidth?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  fullWidth = false,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center whitespace-nowrap select-none press-subtle cursor-pointer disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${
        fullWidth ? 'w-full' : ''
      } ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
      {children}
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/*  3. Single-Elevation Surface Card                                          */
/* -------------------------------------------------------------------------- */

export function Surface({
  className = '',
  padding = 'p-5',
  children,
}: {
  className?: string;
  padding?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl ${padding} ${className}`}
    >
      {children}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  4. Segmented Control (Clean Tactile Filter Switcher)                      */
/* -------------------------------------------------------------------------- */

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
}: {
  options: Array<{ id: T; label: string; count?: number }>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 max-w-full overflow-x-auto ${className}`}
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(opt.id)}
            className={`min-h-[36px] sm:min-h-[32px] px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              active
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <span><L>{opt.label}</L></span>
            {typeof opt.count === 'number' && (
              <span className="ml-1.5 font-mono tabular-nums text-[11px] opacity-75">
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  5. Dual-Coded Status Indicator (Never Color-Alone, Zero Pill Clutter)     */
/* -------------------------------------------------------------------------- */

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const TONE_DOT: Record<StatusTone, string> = {
  success: 'bg-emerald-600 dark:bg-emerald-400',
  warning: 'bg-amber-600 dark:bg-amber-400',
  danger: 'bg-rose-600 dark:bg-rose-400',
  info: 'bg-sky-600 dark:bg-sky-400',
  neutral: 'bg-slate-400 dark:bg-slate-500',
};

const TONE_TEXT: Record<StatusTone, string> = {
  success: 'text-emerald-700 dark:text-emerald-400',
  warning: 'text-amber-700 dark:text-amber-400',
  danger: 'text-rose-700 dark:text-rose-400',
  info: 'text-sky-700 dark:text-sky-400',
  neutral: 'text-slate-600 dark:text-slate-400',
};

export function StatusIndicator({
  tone,
  label,
  className = '',
}: {
  tone: StatusTone;
  label: string;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${TONE_TEXT[tone]} ${className}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${TONE_DOT[tone]}`} aria-hidden="true" />
      <span><L>{label}</L></span>
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/*  6. Compositor-Only ProgressBar & ProgressRing                             */
/* -------------------------------------------------------------------------- */

export function ProgressBar({
  value,
  toneClass = 'bg-sky-700 dark:bg-sky-400',
  heightClass = 'h-1.5',
  label,
}: {
  value: number;
  toneClass?: string;
  heightClass?: string;
  label?: string;
}) {
  const clamped = Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
  return (
    <div
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label || 'Progress'}
      className={`w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden ${heightClass}`}
    >
      <div
        className={`h-full w-full rounded-full origin-left transition-transform duration-200 ease-out ${toneClass}`}
        style={{ transform: `scaleX(${clamped / 100})` }}
      />
    </div>
  );
}

export function ProgressRing({
  value,
  size = 84,
  strokeWidth = 7,
  label,
  tone = 'sky',
}: {
  value: number;
  size?: number;
  strokeWidth?: number;
  label?: string;
  tone?: 'sky' | 'emerald' | 'amber' | 'rose' | 'indigo';
}) {
  const clamped = Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);

  const strokeTone = {
    sky: 'stroke-sky-700 dark:stroke-sky-400',
    emerald: 'stroke-emerald-600 dark:stroke-emerald-400',
    amber: 'stroke-amber-600 dark:stroke-amber-400',
    rose: 'stroke-rose-600 dark:stroke-rose-400',
    indigo: 'stroke-indigo-600 dark:stroke-indigo-400',
  }[tone];

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={label ? `${label}: ${Math.round(clamped)}%` : `${Math.round(clamped)}%`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          className="stroke-slate-200 dark:stroke-slate-800"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          className={`${strokeTone} transition-[stroke-dashoffset] duration-300 ease-out`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-mono tabular-nums font-bold text-base text-slate-900 dark:text-slate-100 leading-none">
          {Math.round(clamped)}%
        </span>
        {label && (
          <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 mt-1 leading-none">
            {label}
          </span>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  7. Mobile BottomSheet & SlideDrawer (Accessible + Escape + Body Scroll)   */
/* -------------------------------------------------------------------------- */

export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center"
    >
      <div
        className="fixed inset-0 bg-slate-950/55 animate-fade-in"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full sm:max-w-lg max-h-[85dvh] bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col animate-sheet-up pb-safe">
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
        </div>
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="touch-target flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

export function SlideDrawer({
  open,
  onClose,
  title,
  darkSurface = false,
  headerContent,
  footerContent,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  darkSurface?: boolean;
  headerContent?: React.ReactNode;
  footerContent?: React.ReactNode;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 lg:hidden flex"
    >
      <div
        className="fixed inset-0 bg-slate-950/60 animate-fade-in"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className={`relative z-10 w-[288px] max-w-[86vw] h-full flex flex-col animate-drawer-left border-r ${
          darkSurface
            ? 'bg-slate-950 text-slate-100 border-slate-800'
            : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-slate-200 dark:border-slate-800'
        }`}
      >
        <div
          className={`h-14 px-4 flex items-center justify-between border-b shrink-0 ${
            darkSurface ? 'border-slate-800' : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          {headerContent || (
            <span className="text-sm font-bold font-display tracking-tight truncate">{title}</span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className={`touch-target -mr-2 flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
              darkSurface
                ? 'text-slate-400 hover:text-white hover:bg-slate-800'
                : 'text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-3">{children}</div>
        {footerContent && (
          <div
            className={`p-3 border-t shrink-0 pb-safe ${
              darkSurface ? 'border-slate-800' : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            {footerContent}
          </div>
        )}
      </aside>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  8. Route & Section Loading Skeletons                                      */
/* -------------------------------------------------------------------------- */

export function PageSkeleton({ variant = 'student' }: { variant?: 'student' | 'admin' | 'root' | 'exam' }) {
  const accentBar =
    variant === 'root'
      ? 'bg-amber-600/20'
      : variant === 'admin'
      ? 'bg-indigo-600/20'
      : 'bg-sky-600/20';

  if (variant === 'exam') {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] flex flex-col" aria-busy="true" aria-label="Loading exam interface">
        <div className="h-14 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 flex items-center justify-between">
          <div className="h-4 w-44 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
          <div className="h-7 w-24 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
        </div>
        <div className="max-w-4xl w-full mx-auto p-4 sm:p-8 space-y-5">
          <div className="h-32 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-6 space-y-3">
            <div className={`h-3 w-32 rounded ${accentBar} animate-pulse`} />
            <div className="h-5 w-4/5 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="h-5 w-2/3 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
          </div>
          <div className="space-y-3">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-14 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] animate-pulse"
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex" aria-busy="true" aria-label="Loading page">
      <div className="hidden lg:block w-64 shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-4">
        <div className={`h-6 w-36 rounded ${accentBar} animate-pulse`} />
        <div className="space-y-2 pt-4">
          {Array.from({ length: 7 }).map((_, idx) => (
            <div key={idx} className="h-9 rounded-lg bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
          ))}
        </div>
      </div>
      <div className="flex-1 min-w-0">
        <div className="h-14 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 flex items-center justify-between">
          <div className="h-5 w-48 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
          <div className="h-8 w-8 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
        </div>
        <div className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-24 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3"
              >
                <div className="h-3 w-20 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
                <div className="h-7 w-16 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
              </div>
            ))}
          </div>
          <div className="h-64 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] animate-pulse" />
        </div>
      </div>
    </div>
  );
}
