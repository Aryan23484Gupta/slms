import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from 'lucide-react';
import { assetUrl } from '../../services/api.js';
import { capitalize, initials } from '../../utils/format.js';
import { Skeleton } from './Feedback.jsx';

const TONES = {
  green: 'bg-green-50 text-green-700 ring-green-600/20',
  red: 'bg-red-50 text-red-700 ring-red-600/20',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/25',
  blue: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  violet: 'bg-violet-50 text-violet-700 ring-violet-600/20',
  slate: 'bg-slate-100 text-slate-600 ring-slate-500/20',
};

const STATUS_TONES = {
  active: 'green',
  approved: 'green',
  paid: 'green',
  available: 'green',
  in: 'green',
  inside: 'green',
  pending: 'amber',
  partially_refunded: 'amber',
  reserved: 'amber',
  expiring: 'amber',
  upcoming: 'blue',
  occupied: 'blue',
  out: 'slate',
  expired: 'red',
  rejected: 'red',
  suspended: 'red',
  failed: 'red',
  inactive: 'slate',
  cancelled: 'slate',
  refunded: 'slate',
  none: 'slate',
  maintenance: 'violet',
  pending_verification: 'amber',
  awaiting_payment: 'amber',
  removed: 'red',
  booked: 'blue',
  present: 'green',
  left: 'slate',
  absent: 'red',
};

const STATUS_LABELS = {
  none: 'No plan',
  in: 'Inside',
  out: 'Left',
  partially_refunded: 'Part refunded',
  pending_verification: 'Pending verification',
  awaiting_payment: 'Awaiting payment',
  removed: 'Removed',
  booked: 'Booked',
  present: 'Present',
  left: 'Left',
  absent: 'Absent',
};

export function Badge({ tone = 'slate', children, dot = false, className = '' }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${TONES[tone]} ${className}`}>
      {dot && <span className="size-1.5 rounded-full bg-current" aria-hidden />}
      {children}
    </span>
  );
}

export function StatusBadge({ status, label }) {
  if (!status) return null;
  return (
    <Badge tone={STATUS_TONES[status] || 'slate'} dot>
      {label || STATUS_LABELS[status] || capitalize(status)}
    </Badge>
  );
}

export function Card({ title, description, actions, children, className = '', bodyClassName = 'p-5', flush = false }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold text-slate-900">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={flush ? '' : bodyClassName}>{children}</div>
    </section>
  );
}

/** A number on the dashboard. With `to` the whole card links to the matching page. */
export function StatCard({ label, value, icon: Icon, hint, tone = 'blue', loading, to }) {
  const iconTone = { blue: 'bg-blue-50 text-primary', green: 'bg-green-50 text-success', amber: 'bg-amber-50 text-amber-600', red: 'bg-red-50 text-danger', slate: 'bg-slate-100 text-slate-600', violet: 'bg-violet-50 text-violet-600' }[tone];
  const Box = to ? Link : 'div';
  return (
    <Box {...(to ? { to } : {})} className={`card flex items-start gap-3 p-4 ${to ? 'transition-colors hover:border-primary/40 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:outline-none' : ''}`}>
      {Icon && (
        <div className={`shrink-0 rounded-lg p-2 ${iconTone}`}>
          <Icon className="size-5" aria-hidden />
        </div>
      )}
      <div className="min-w-0">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        {loading ? <Skeleton className="mt-1.5 h-6 w-16" /> : <p className="mt-0.5 text-xl font-semibold text-slate-900">{value}</p>}
        {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
      </div>
    </Box>
  );
}

export function PageHeader({ title, description, actions, children }) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Tabs({ tabs, value, onChange, className = '' }) {
  return (
    <div className={`-mx-1 mb-4 overflow-x-auto ${className}`}>
      <div className="flex min-w-max gap-1 border-b border-slate-200 px-1" role="tablist">
        {tabs.map((t) => {
          const active = t.key === value;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(t.key)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors ${active ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              {t.label}
              {t.count !== undefined && <span className={`ml-1.5 rounded-full px-1.5 text-xs ${active ? 'bg-blue-50' : 'bg-slate-100'}`}>{t.count}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function Pagination({ pagination, onPageChange }) {
  if (!pagination || pagination.total === 0) return null;
  const { page, totalPages, total, limit } = pagination;
  const start = (page - 1) * limit + 1;
  const end = Math.min(total, page * limit);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
      <span className="tabular">
        {start}-{end} of {total.toLocaleString('en-IN')}
      </span>
      <div className="flex items-center gap-1">
        <button type="button" disabled={page <= 1} onClick={() => onPageChange(page - 1)} className="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-40" aria-label="Previous page">
          <ChevronLeft className="size-4" />
        </button>
        <span className="tabular px-2 text-slate-700">
          Page {page} of {totalPages}
        </span>
        <button type="button" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)} className="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-40" aria-label="Next page">
          <ChevronRight className="size-4" />
        </button>
      </div>
    </div>
  );
}

/**
 * columns: [{ key, header, render?(row), className?, sortKey? }]
 * sort: '-field' | 'field'; onSort(newSort)
 */
export function DataTable({ columns, rows = [], loading, empty, onRowClick, sort, onSort, rowKey = (r) => r._id, minWidth = 640 }) {
  const current = sort ? sort.replace(/^-/, '') : null;
  const desc = sort?.startsWith('-');
  return (
    <div className="overflow-x-auto">
      <table className="table-base w-full" style={{ minWidth }}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={c.headerClassName || ''} scope="col">
                {c.sortKey && onSort ? (
                  <button type="button" className="inline-flex items-center gap-1 uppercase hover:text-slate-800" onClick={() => onSort(current === c.sortKey && !desc ? `-${c.sortKey}` : c.sortKey)}>
                    {c.header}
                    {current === c.sortKey && (desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />)}
                  </button>
                ) : (
                  c.header
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading && !rows.length
            ? Array.from({ length: 5 }, (_, i) => (
                <tr key={i}>
                  {columns.map((c) => (
                    <td key={c.key}>
                      <Skeleton className="h-4 w-3/4" />
                    </td>
                  ))}
                </tr>
              ))
            : rows.map((row) => (
                <tr key={rowKey(row)} onClick={onRowClick ? () => onRowClick(row) : undefined} className={`${onRowClick ? 'cursor-pointer hover:bg-slate-50' : ''} ${loading ? 'opacity-60' : ''}`}>
                  {columns.map((c) => (
                    <td key={c.key} className={c.className || ''}>
                      {c.render ? c.render(row) : row[c.key] ?? '-'}
                    </td>
                  ))}
                </tr>
              ))}
        </tbody>
      </table>
      {!loading && rows.length === 0 && empty}
    </div>
  );
}

export function Avatar({ src, name, size = 'md' }) {
  const sizes = { sm: 'size-8 text-xs', md: 'size-10 text-sm', lg: 'size-16 text-lg', xl: 'size-24 text-2xl' };
  const url = assetUrl(src);
  if (url) return <img src={url} alt={name || 'Profile photo'} className={`${sizes[size]} shrink-0 rounded-full object-cover ring-1 ring-slate-200`} />;
  return (
    <span className={`${sizes[size]} inline-flex shrink-0 items-center justify-center rounded-full bg-blue-50 font-semibold text-primary ring-1 ring-blue-100`} aria-hidden>
      {initials(name) || '?'}
    </span>
  );
}

export function KeyValue({ items, cols = 2, className = '' }) {
  return (
    <dl className={`grid grid-cols-1 gap-x-6 gap-y-3 ${cols === 2 ? 'sm:grid-cols-2' : ''} ${className}`}>
      {items
        .filter((i) => i && i.value !== undefined)
        .map((i) => (
          <div key={i.label} className="min-w-0">
            <dt className="text-xs text-slate-500">{i.label}</dt>
            <dd className="mt-0.5 text-sm break-words text-slate-800">{i.value || '-'}</dd>
          </div>
        ))}
    </dl>
  );
}
