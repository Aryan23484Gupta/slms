import { useEffect, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import api from '../services/api.js';
import { useDebounce } from '../hooks/useFetch.js';
import { Avatar, Field, StatusBadge } from './ui/index.js';

/** Async student search for the librarian (name, mobile, member no. or student ID). */
export default function StudentPicker({ value, onChange, label = 'Student', placeholder = 'Search name, mobile or member no.', error, autoFocus = false, required }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const debounced = useDebounce(query, 250);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!debounced.trim()) {
      setResults([]);
      return undefined;
    }
    let alive = true;
    setLoading(true);
    api
      .get('/students/search', { params: { q: debounced.trim() } })
      .then(({ data }) => alive && setResults(data.data))
      .catch(() => alive && setResults([]))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [debounced]);

  useEffect(() => {
    const onDoc = (e) => !rootRef.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  useEffect(() => setActive(0), [results]);

  const choose = (student) => {
    onChange(student);
    setQuery('');
    setOpen(false);
  };

  if (value) {
    return (
      <Field label={label} required={required}>
        <div className="flex items-center gap-3 rounded-lg border border-slate-300 bg-white px-3 py-2">
          <Avatar src={value.avatar} name={value.name} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-slate-900">{value.name}</p>
            <p className="truncate text-xs text-slate-500">
              #{value.memberNo} · {value.mobile}
            </p>
          </div>
          <button type="button" onClick={() => onChange(null)} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Clear student">
            <X className="size-4" />
          </button>
        </div>
      </Field>
    );
  }

  return (
    <Field label={label} error={error} required={required}>
      <div ref={rootRef} className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
        <input
          value={query}
          autoFocus={autoFocus}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((i) => Math.min(results.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter' && results[active]) {
              e.preventDefault();
              choose(results[active]);
            }
          }}
          placeholder={placeholder}
          className={`control pl-9 ${error ? 'control-error' : ''}`}
          aria-label={label}
          autoComplete="off"
        />
        {loading && <Loader2 className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-slate-400" />}
        {open && query.trim() && (
          <ul className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
            {!loading && results.length === 0 && <li className="px-3 py-4 text-center text-sm text-slate-500">No students found</li>}
            {results.map((s, i) => (
              <li key={s._id}>
                <button type="button" onMouseEnter={() => setActive(i)} onClick={() => choose(s)} className={`flex w-full items-center gap-3 px-3 py-2 text-left ${i === active ? 'bg-slate-100' : ''}`}>
                  <Avatar src={s.avatar} name={s.name} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900">{s.name}</span>
                    <span className="block truncate text-xs text-slate-500">
                      #{s.memberNo} · {s.mobile}
                      {s.isPresent ? ' · inside now' : ''}
                    </span>
                  </span>
                  <StatusBadge status={s.membership?.status || 'none'} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Field>
  );
}
