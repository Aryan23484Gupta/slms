import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Loader2, Search } from 'lucide-react';
import { Field } from './Form.jsx';

/**
 * Combobox with type-to-filter. options: [{ value, label, sublabel?, keywords?: string[] }]
 */
export default function SearchableSelect({
  label,
  options = [],
  value,
  onChange,
  placeholder = 'Select...',
  searchPlaceholder = 'Search...',
  emptyText = 'No matches',
  disabled = false,
  loading = false,
  error,
  hint,
  required,
  className = '',
  allowClear = false,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const id = useId();

  const selected = options.find((o) => String(o.value) === String(value));
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => [o.label, o.sublabel, ...(o.keywords || [])].filter(Boolean).some((t) => String(t).toLowerCase().includes(q)));
  }, [options, query]);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    setTimeout(() => inputRef.current?.focus(), 0);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  useEffect(() => setActive(0), [query, open]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const choose = (option) => {
    onChange(option ? option.value : '');
    setOpen(false);
    setQuery('');
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[active]) choose(filtered[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <Field label={label} htmlFor={id} error={error} hint={hint} required={required} className={className}>
      <div ref={rootRef} className="relative">
        <button
          id={id}
          type="button"
          disabled={disabled}
          onClick={() => setOpen((o) => !o)}
          aria-haspopup="listbox"
          aria-expanded={open}
          className={`control flex items-center justify-between gap-2 text-left ${error ? 'control-error' : ''}`}
        >
          <span className={`truncate ${selected ? 'text-slate-900' : 'text-slate-400'}`}>{selected ? selected.label : placeholder}</span>
          {loading ? <Loader2 className="size-4 shrink-0 animate-spin text-slate-400" /> : <ChevronDown className="size-4 shrink-0 text-slate-400" />}
        </button>
        {open && (
          <div className="absolute z-30 mt-1 w-full min-w-56 rounded-lg border border-slate-200 bg-white shadow-lg">
            <div className="relative border-b border-slate-100 p-2">
              <Search className="pointer-events-none absolute top-1/2 left-4.5 size-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={searchPlaceholder}
                className="w-full rounded-md border border-slate-200 py-1.5 pr-2 pl-8 text-sm focus:border-primary focus:outline-none"
                role="combobox"
                aria-controls={`${id}-list`}
                aria-expanded="true"
              />
            </div>
            <ul ref={listRef} id={`${id}-list`} role="listbox" className="max-h-64 overflow-y-auto py-1">
              {allowClear && selected && (
                <li>
                  <button type="button" onClick={() => choose(null)} className="w-full px-3 py-2 text-left text-sm text-slate-500 hover:bg-slate-50">
                    Clear selection
                  </button>
                </li>
              )}
              {filtered.length === 0 && <li className="px-3 py-6 text-center text-sm text-slate-500">{emptyText}</li>}
              {filtered.map((o, i) => {
                const isSelected = String(o.value) === String(value);
                return (
                  <li key={o.value} role="option" aria-selected={isSelected} data-index={i}>
                    <button
                      type="button"
                      onMouseEnter={() => setActive(i)}
                      onClick={() => choose(o)}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm ${i === active ? 'bg-slate-100' : ''}`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-slate-800">{o.label}</span>
                        {o.sublabel && <span className="block truncate text-xs text-slate-500">{o.sublabel}</span>}
                      </span>
                      {isSelected && <Check className="size-4 shrink-0 text-primary" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </Field>
  );
}
