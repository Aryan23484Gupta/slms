import { useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, FileText, ImagePlus, X } from 'lucide-react';
import Button from './Button.jsx';
import { downloadFile, getErrorMessage } from '../../services/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { monthStartKey, previousMonthRange, todayKey } from '../../utils/format.js';
import { prepareImage } from '../../utils/images.js';

const PRESETS = [
  { key: 'today', label: 'Today', range: () => ({ from: todayKey(), to: todayKey() }) },
  { key: '7d', label: 'Last 7 days', range: () => ({ from: todayKey(-6), to: todayKey() }) },
  { key: '30d', label: 'Last 30 days', range: () => ({ from: todayKey(-29), to: todayKey() }) },
  { key: 'month', label: 'This month', range: () => ({ from: monthStartKey(), to: todayKey() }) },
  { key: 'lastMonth', label: 'Last month', range: previousMonthRange },
  { key: '90d', label: 'Last 90 days', range: () => ({ from: todayKey(-89), to: todayKey() }) },
];

export const rangeFor = (key) => PRESETS.find((p) => p.key === key)?.range() || PRESETS[2].range();

/** Date-range control: preset buttons + custom from/to. value = { preset, from, to } */
export function DateRangeFilter({ value, onChange, presets = ['today', '7d', '30d', 'month', 'lastMonth'] }) {
  const options = PRESETS.filter((p) => presets.includes(p.key));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1">
        {options.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => onChange({ preset: p.key, ...p.range() })}
            className={`rounded-md px-2.5 py-1 text-xs font-medium ${value.preset === p.key ? 'bg-primary text-white' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1.5 text-sm">
        <input type="date" aria-label="From date" value={value.from} max={value.to} onChange={(e) => e.target.value && onChange({ preset: 'custom', from: e.target.value, to: value.to })} className="control h-9 w-36 py-1" />
        <span className="text-slate-400">to</span>
        <input type="date" aria-label="To date" value={value.to} min={value.from} max={todayKey()} onChange={(e) => e.target.value && onChange({ preset: 'custom', from: value.from, to: e.target.value })} className="control h-9 w-36 py-1" />
      </div>
    </div>
  );
}

/** PDF / Excel download buttons for an export-capable endpoint (adds ?format=pdf|xlsx). */
export function ExportButtons({ url, params = {}, filename = 'report', size = 'sm' }) {
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const run = async (format) => {
    setBusy(format);
    try {
      await downloadFile(url, { ...params, format, page: undefined, limit: undefined }, `${filename}.${format}`);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Export failed'));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="flex gap-2">
      <Button variant="secondary" size={size} icon={FileText} loading={busy === 'pdf'} onClick={() => run('pdf')}>
        PDF
      </Button>
      <Button variant="secondary" size={size} icon={FileSpreadsheet} loading={busy === 'xlsx'} onClick={() => run('xlsx')}>
        Excel
      </Button>
    </div>
  );
}

const MAX_MB = 2;

/** Image picker with preview and client-side size/type checks (the server re-validates). */
export function ImageInput({ label = 'Image', value, onChange, existingUrl, hint = `JPG, PNG or WEBP up to ${MAX_MB} MB`, error }) {
  const [localError, setLocalError] = useState('');
  const preview = useMemo(() => (value ? URL.createObjectURL(value) : existingUrl || null), [value, existingUrl]);
  useEffect(() => () => value && URL.revokeObjectURL(preview), [value, preview]);

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return setLocalError('Choose a JPG, PNG or WEBP image');
    try {
      // Large phone photos are resized in the browser so they fit the 2 MB upload limit.
      const ready = file.size > MAX_MB * 1024 * 1024 ? await prepareImage(file, { keepTransparency: file.type === 'image/png' }) : file;
      setLocalError('');
      onChange(ready);
    } catch (err) {
      setLocalError(err.message || `Image must be smaller than ${MAX_MB} MB`);
    }
  };

  return (
    <div>
      <span className="label">{label}</span>
      <div className="flex items-center gap-3">
        <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-slate-300 bg-slate-50">
          {preview ? <img src={preview} alt="" className="size-full object-cover" /> : <ImagePlus className="size-5 text-slate-400" />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
            {preview ? 'Change' : 'Upload'}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={pick} />
          </label>
          {value && (
            <button type="button" onClick={() => onChange(null)} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-danger">
              <X className="size-4" /> Remove
            </button>
          )}
        </div>
      </div>
      <p className={`mt-1 text-xs ${localError || error ? 'text-danger' : 'text-slate-500'}`}>{localError || error || hint}</p>
    </div>
  );
}
