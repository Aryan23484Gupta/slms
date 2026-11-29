import { AlertCircle, CheckCircle2, Info, Loader2, TriangleAlert } from 'lucide-react';

export function Spinner({ className = 'size-5' }) {
  return <Loader2 className={`animate-spin text-primary ${className}`} aria-label="Loading" />;
}

export function PageLoader({ label = 'Loading...' }) {
  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-sm text-slate-500">
      <Spinner className="size-6" />
      {label}
    </div>
  );
}

export function Skeleton({ className = 'h-4 w-full' }) {
  return <div className={`animate-pulse rounded bg-slate-200/70 ${className}`} />;
}

export function EmptyState({ icon: Icon = Info, title, description, action, className = '' }) {
  return (
    <div className={`flex flex-col items-center justify-center px-6 py-12 text-center ${className}`}>
      <div className="mb-3 rounded-full bg-slate-100 p-3">
        <Icon className="size-6 text-slate-400" />
      </div>
      <p className="font-medium text-slate-800">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-slate-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

const ALERTS = {
  info: { icon: Info, className: 'border-blue-200 bg-blue-50 text-blue-900', iconClass: 'text-primary' },
  success: { icon: CheckCircle2, className: 'border-green-200 bg-green-50 text-green-900', iconClass: 'text-success' },
  warning: { icon: TriangleAlert, className: 'border-amber-200 bg-amber-50 text-amber-900', iconClass: 'text-amber-600' },
  error: { icon: AlertCircle, className: 'border-red-200 bg-red-50 text-red-900', iconClass: 'text-danger' },
};

export function Alert({ tone = 'info', title, children, action, className = '' }) {
  const style = ALERTS[tone];
  const Icon = style.icon;
  return (
    <div className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-sm ${style.className} ${className}`} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon className={`mt-0.5 size-4 shrink-0 ${style.iconClass}`} />
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className={title ? 'mt-0.5 opacity-90' : ''}>{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  return (
    <Alert
      tone="error"
      title="Could not load data"
      action={
        onRetry && (
          <button type="button" onClick={onRetry} className="text-sm font-medium underline">
            Retry
          </button>
        )
      }
    >
      {message}
    </Alert>
  );
}
