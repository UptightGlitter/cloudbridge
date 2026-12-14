import React, { useEffect } from 'react';
import { X, Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'icon';
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', loading, disabled, children, ...props }, ref) => {
    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={cn(
          'inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer select-none',
          variant === 'primary' &&
            'bg-[var(--accent-ink)] text-[var(--accent-ink-fg)] enabled:hover:bg-[var(--accent-ink-hover)] enabled:active:scale-[0.99]',
          variant === 'secondary' &&
            'bg-[var(--bg-subtle)] text-[var(--text-primary)] border border-[var(--border-subtle)] enabled:hover:bg-[var(--bg-hover)] enabled:hover:border-[var(--border-strong)]',
          variant === 'outline' &&
            'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] enabled:hover:bg-[var(--bg-hover)] enabled:hover:border-[var(--border-strong)]',
          variant === 'ghost' &&
            'text-[var(--text-secondary)] enabled:hover:bg-[var(--bg-hover)] enabled:hover:text-[var(--text-primary)]',
          variant === 'danger' &&
            'bg-red-600 text-white enabled:hover:bg-red-700 enabled:active:bg-red-800',
          size === 'xs' && 'h-7 px-2.5 text-xs',
          size === 'sm' && 'h-8 px-3 text-xs',
          size === 'md' && 'h-9 px-3.5 text-[13px]',
          size === 'lg' && 'h-10 px-4 text-sm',
          size === 'icon' && 'h-8 w-8 p-0',
          className
        )}
        {...props}
      >
        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {children}
      </button>
    );
  }
);
Button.displayName = 'Button';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'flex h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors',
        'hover:border-[var(--border-strong)] focus:border-[var(--text-primary)] focus:outline-none',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      {...props}
    />
  )
);
Input.displayName = 'Input';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'flex min-h-[84px] w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors',
      'hover:border-[var(--border-strong)] focus:border-[var(--text-primary)] focus:outline-none',
      'disabled:cursor-not-allowed disabled:opacity-50',
      className
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...props }, ref) => (
    <select
      ref={ref}
      className={cn(
        'flex h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[13px] text-[var(--text-primary)] transition-colors',
        'hover:border-[var(--border-strong)] focus:border-[var(--text-primary)] focus:outline-none',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      {...props}
    />
  )
);
Select.displayName = 'Select';

export function Badge({
  children,
  variant = 'neutral',
  className,
}: {
  children: React.ReactNode;
  variant?: 'neutral' | 'blue' | 'green' | 'amber' | 'red' | 'purple';
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium tracking-tight border',
        variant === 'neutral' &&
          'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]',
        variant === 'blue' &&
          'border-sky-500/25 bg-[var(--signal-info-bg)] text-[var(--signal-info)]',
        variant === 'green' &&
          'border-emerald-500/25 bg-[var(--signal-ok-bg)] text-[var(--signal-ok)]',
        variant === 'amber' &&
          'border-amber-500/25 bg-[var(--signal-warn-bg)] text-[var(--signal-warn)]',
        variant === 'red' &&
          'border-red-500/25 bg-[var(--signal-danger-bg)] text-[var(--signal-danger)]',
        variant === 'purple' &&
          'border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)] font-mono',
        className
      )}
    >
      {children}
    </span>
  );
}

export function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-1.5 font-mono text-[10px] font-medium text-[var(--text-secondary)]',
        className
      )}
    >
      {children}
    </kbd>
  );
}

export function StatusDot({
  state = 'ok',
  pulse = false,
}: {
  state?: 'ok' | 'active' | 'warn' | 'error' | 'idle';
  pulse?: boolean;
}) {
  return (
    <span className="relative inline-flex h-2 w-2 shrink-0">
      {pulse && (
        <span
          className={cn(
            'absolute inline-flex h-full w-full animate-ping rounded-full opacity-70',
            state === 'ok' && 'bg-emerald-500',
            state === 'active' && 'bg-sky-400',
            state === 'warn' && 'bg-amber-500',
            state === 'error' && 'bg-red-500',
            state === 'idle' && 'bg-zinc-500'
          )}
        />
      )}
      <span
        className={cn(
          'relative inline-flex h-2 w-2 rounded-full',
          state === 'ok' && 'bg-emerald-500',
          state === 'active' && 'bg-sky-400',
          state === 'warn' && 'bg-amber-500',
          state === 'error' && 'bg-red-500',
          state === 'idle' && 'bg-zinc-500'
        )}
      />
    </span>
  );
}

export function Card({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('cb-surface rounded-lg transition-colors', className)}>
      {children}
    </div>
  );
}

export function ProgressBar({
  value,
  color = 'blue',
  className,
}: {
  value: number;
  color?: 'blue' | 'green' | 'amber' | 'red';
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]', className)}>
      <div
        className={cn(
          'h-full rounded-full transition-all duration-300',
          color === 'blue' && 'bg-[var(--text-primary)]',
          color === 'green' && 'bg-emerald-500',
          color === 'amber' && 'bg-amber-500',
          color === 'red' && 'bg-red-500'
        )}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

export function SpeedSparkline({
  data,
  height = 56,
  className,
}: {
  data: number[];
  height?: number;
  className?: string;
}) {
  const width = 320;
  const maxVal = Math.max(...data, 1);
  const points = data.map((v, i) => {
    const x = (i / Math.max(1, data.length - 1)) * width;
    const y = height - 4 - (v / maxVal) * (height - 10);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const linePath = points.length > 0 ? `M ${points.join(' L ')}` : '';
  const areaPath = points.length > 0 ? `${linePath} L ${width},${height} L 0,${height} Z` : '';

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={cn('w-full overflow-visible', className)}
      style={{ height }}
    >
      <defs>
        <linearGradient id="cb-speed-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--signal-ok)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--signal-ok)" stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill="url(#cb-speed-grad)" />
      <path
        d={linePath}
        fill="none"
        stroke="var(--signal-ok)"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Switch({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 disabled:opacity-50',
        checked ? 'bg-emerald-500' : 'bg-[var(--bg-hover)] border-[var(--border-strong)]'
      )}
    >
      <span
        className={cn(
          'pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform',
          checked ? 'translate-x-4' : 'translate-x-0'
        )}
      />
    </button>
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  size = 'md',
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          'cb-surface flex max-h-[90vh] w-full flex-col overflow-hidden rounded-lg',
          size === 'sm' && 'max-w-md',
          size === 'md' && 'max-w-lg',
          size === 'lg' && 'max-w-2xl',
          size === 'xl' && 'max-w-4xl',
          size === '2xl' && 'max-w-5xl'
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
            {description && (
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = false,
  loading = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{description}</p>
    </Modal>
  );
}
