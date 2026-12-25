import { LocalizedText as L } from './LocalizedText';
import React, { Component, useEffect, useId, useState, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react';
import { formatMathExpression } from '../utils/platformLogic';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, errorMessage: error.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-7 shadow-xs">
            <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400 mb-3">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h1 className="text-lg font-bold font-display"><L>Something went wrong</L></h1>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-4 leading-relaxed">
              <L>The application encountered an unexpected error. Your saved progress remains intact.</L>
            </p>
            <pre className="text-xs font-mono bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-slate-300 p-3 rounded-lg overflow-x-auto mb-6 max-h-40">
              {this.state.errorMessage}
            </pre>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-5 py-2.5 text-sm font-semibold bg-sky-700 hover:bg-sky-800 text-white rounded-lg transition-colors cursor-pointer"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * Renders mixed English, Bengali, and mathematical expressions cleanly without clipping.
 * Converts simple superscripts (^2, ^{n+1}) and subscripts (_2, _{max}) into crisp semantic HTML.
 */
export function MathText({ text, className = '' }: { text: string; className?: string }) {
  const formatted = formatMathExpression(text || '');

  // Tokenize lightweight superscripts/subscripts like x^{2}, H_{2}O, m^2, v_0
  const parts = formatted.split(/(\^\{[^}]+\}|_\{[^}]+\}|\^[0-9a-zA-Z+-]+|_[0-9a-zA-Z]+)/g);

  return (
    <span className={`math-readable ${className}`}>
      {parts.map((part, idx) => {
        if (!part) return null;
        if (part.startsWith('^{') && part.endsWith('}')) {
          return <sup key={idx}>{part.slice(2, -1)}</sup>;
        }
        if (part.startsWith('_{') && part.endsWith('}')) {
          return <sub key={idx}>{part.slice(2, -1)}</sub>;
        }
        if (part.startsWith('^') && part.length > 1) {
          return <sup key={idx}>{part.slice(1)}</sup>;
        }
        if (part.startsWith('_') && part.length > 1) {
          return <sub key={idx}>{part.slice(1)}</sub>;
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </span>
  );
}

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

export function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div
      aria-live="polite"
      className="fixed bottom-20 lg:bottom-5 right-4 sm:right-5 z-[60] flex flex-col gap-2.5 max-w-sm sm:max-w-md w-[calc(100vw-2rem)] pointer-events-none"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.type === 'error' ? 'alert' : 'status'}
          className="pointer-events-auto flex items-start gap-3 p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg text-sm text-slate-900 dark:text-slate-100 animate-toast-in"
        >
          {t.type === 'success' && (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          )}
          {t.type === 'error' && (
            <XCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          )}
          {t.type === 'info' && (
            <Info className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
          )}
          <p className="flex-1 leading-snug text-xs sm:text-sm">{t.message}</p>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => onDismiss(t.id)}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1 -mr-1 -mt-0.5 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
}

export interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
}

export function ConfirmModal({
  dialog,
  onClose,
}: {
  dialog: ConfirmDialogState | null;
  onClose: () => void;
}) {
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!dialog) {
      setSubmitting(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog, submitting, onClose]);

  if (!dialog) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        className="fixed inset-0 bg-slate-950/60 animate-fade-in"
        onClick={() => {
          if (!submitting) onClose();
        }}
        aria-hidden="true"
      />
      <div className="relative z-10 bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-2xl max-w-md w-full p-6 shadow-2xl animate-sheet-up pb-safe">
        <div className="sm:hidden flex justify-center -mt-2 mb-3">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
        </div>
        <h2
          id="confirm-dialog-title"
          className="text-lg font-bold font-display text-slate-900 dark:text-slate-100 mb-2"
        >
          {dialog.title}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mb-6 leading-relaxed">
          {dialog.message}
        </p>
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={async () => {
              setSubmitting(true);
              try {
                await dialog.onConfirm();
                onClose();
              } finally {
                setSubmitting(false);
              }
            }}
            className={`min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg text-white transition-colors cursor-pointer disabled:opacity-50 ${
              dialog.destructive
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-sky-700 hover:bg-sky-800'
            }`}
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{dialog.confirmLabel || 'Confirm'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
  icon,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
}) {
  return (
    <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-8 sm:p-10 text-center">
      {icon && (
        <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center mx-auto mb-3.5">
          {icon}
        </div>
      )}
      <h3 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100 mb-1.5">
        <L>{title}</L>
      </h3>
      <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed mb-5">
        <L>{description}</L>
      </p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="min-h-[44px] sm:min-h-[40px] px-5 py-2 text-sm font-semibold rounded-lg bg-sky-700 hover:bg-sky-800 text-white transition-colors press-subtle cursor-pointer"
        >
          <L>{actionLabel}</L>
        </button>
      )}
    </div>
  );
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-label="Loading content" aria-busy="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-12 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse"
        />
      ))}
    </div>
  );
}

export function PerformanceLineChart({
  points,
  valueSuffix = '%',
  colorClass = 'stroke-sky-600 dark:stroke-sky-400',
}: {
  points: Array<{ label: string; value: number }>;
  valueSuffix?: string;
  colorClass?: string;
}) {
  const gradId = useId();
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <div className="h-48 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
        <L>No data recorded yet.</L>
      </div>
    );
  }

  const width = 560;
  const height = 196;
  const padX = 38;
  const padTop = 20;
  const padBottom = 26;
  const maxVal = Math.max(100, ...points.map((p) => p.value));
  const stepX = points.length > 1 ? (width - padX * 2) / (points.length - 1) : 0;
  const plotBottom = height - padBottom;
  const plotHeight = plotBottom - padTop;

  const coords = points.map((p, idx) => {
    const x = points.length > 1 ? padX + idx * stepX : width / 2;
    const y = plotBottom - (Math.max(0, p.value) / maxVal) * plotHeight;
    return { x, y, ...p };
  });

  const polylinePoints = coords.map((c) => `${c.x},${c.y}`).join(' ');
  const areaPoints =
    coords.length > 1
      ? `${coords[0].x},${plotBottom} ${polylinePoints} ${coords[coords.length - 1].x},${plotBottom}`
      : '';

  const focused = activeIdx !== null ? coords[activeIdx] : coords[coords.length - 1];
  const labelStep = points.length > 8 ? 2 : 1;

  return (
    <div className="w-full space-y-2">
      {focused && (
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>
            Selected: <strong className="font-mono text-slate-800 dark:text-slate-200">{focused.label}</strong>
          </span>
          <span className="font-mono tabular-nums font-semibold text-sky-700 dark:text-sky-400">
            {focused.value}
            {valueSuffix}
          </span>
        </div>
      )}
      <div className="w-full">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-48 select-none"
          role="img"
          aria-label="Performance trend chart"
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.16" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.01" />
            </linearGradient>
          </defs>
          {[0, 25, 50, 75, 100].map((tick) => {
            const y = plotBottom - (tick / maxVal) * plotHeight;
            return (
              <g key={tick}>
                <line
                  x1={padX}
                  x2={width - padX}
                  y1={y}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeDasharray="3 3"
                />
                <text
                  x={padX - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-slate-400 text-[10px] font-mono"
                >
                  {tick}
                </text>
              </g>
            );
          })}
          {areaPoints && (
            <polygon
              points={areaPoints}
              fill={`url(#${gradId})`}
              className="text-sky-600 dark:text-sky-400"
            />
          )}
          {coords.length > 1 && (
            <polyline
              fill="none"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={polylinePoints}
              className={colorClass}
            />
          )}
          {coords.map((c, idx) => {
            const isActive = activeIdx === idx;
            const showLabel = idx % labelStep === 0 || idx === coords.length - 1;
            return (
              <g
                key={idx}
                className="cursor-pointer"
                onMouseEnter={() => setActiveIdx(idx)}
                onMouseLeave={() => setActiveIdx(null)}
                onClick={() => setActiveIdx(idx)}
              >
                <circle cx={c.x} cy={c.y} r="12" fill="transparent" />
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={isActive ? '5.5' : '4'}
                  className="fill-sky-700 dark:fill-sky-400 stroke-white dark:stroke-slate-900 transition-all"
                  strokeWidth="2"
                >
                  <title>{`${c.label}: ${c.value}${valueSuffix}`}</title>
                </circle>
                {showLabel && (
                  <text
                    x={c.x}
                    y={height - 6}
                    textAnchor="middle"
                    className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                  >
                    {c.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function SubjectBarChart({
  items,
}: {
  items: Array<{ label: string; value: number; subtitle?: string }>;
}) {
  if (items.length === 0) {
    return (
      <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
        Complete an exam to populate subject breakdown metrics.
      </div>
    );
  }
  return (
    <div className="space-y-3.5">
      {items.map((item, idx) => {
        const clamped = Math.min(100, Math.max(0, item.value));
        const tone =
          clamped >= 75
            ? 'bg-emerald-600 dark:bg-emerald-400'
            : clamped >= 50
            ? 'bg-sky-700 dark:bg-sky-400'
            : 'bg-amber-600 dark:bg-amber-400';
        return (
          <div key={idx} className="space-y-1.5">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                {item.label}
              </span>
              <span className="font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400 shrink-0">
                {item.subtitle ? `${item.subtitle} · ` : ''}
                {clamped}%
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full w-full rounded-full origin-left transition-transform duration-300 ease-out ${tone}`}
                style={{ transform: `scaleX(${clamped / 100})` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function SafeImage({
  src,
  alt,
  className = '',
  fallbackTitle,
  priority = false,
}: {
  src?: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
  priority?: boolean;
}) {
  const [failed, setFailed] = React.useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900 text-slate-500 dark:text-slate-400 ${className}`}
      >
        <span className="text-xs font-medium px-3 text-center">{fallbackTitle || alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
