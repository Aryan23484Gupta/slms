import { useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export function Field({ label, htmlFor, error, hint, required, className = '', children }) {
  return (
    <div className={className}>
      {label && (
        <label htmlFor={htmlFor} className="label">
          {label}
          {required && <span className="ml-0.5 text-danger">*</span>}
        </label>
      )}
      {children}
      {error ? (
        <p className="mt-1 text-xs text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-xs text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

export function Input({ label, error, hint, icon: Icon, className = '', inputClassName = '', id, required, ref, ...props }) {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <Field label={label} htmlFor={inputId} error={error} hint={hint} required={required} className={className}>
      <div className="relative">
        {Icon && <Icon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />}
        <input
          ref={ref}
          id={inputId}
          required={required}
          aria-invalid={Boolean(error)}
          className={`control ${Icon ? 'pl-9' : ''} ${error ? 'control-error' : ''} ${inputClassName}`}
          {...props}
        />
      </div>
    </Field>
  );
}

export function PasswordInput({ label = 'Password', error, hint, className = '', id, required, ...props }) {
  const autoId = useId();
  const inputId = id || autoId;
  const [visible, setVisible] = useState(false);
  return (
    <Field label={label} htmlFor={inputId} error={error} hint={hint} required={required} className={className}>
      <div className="relative">
        <input id={inputId} type={visible ? 'text' : 'password'} required={required} aria-invalid={Boolean(error)} className={`control pr-10 ${error ? 'control-error' : ''}`} {...props} />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
          aria-label={visible ? 'Hide password' : 'Show password'}
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
    </Field>
  );
}

export function Select({ label, error, hint, options = [], placeholder, className = '', id, required, ...props }) {
  const autoId = useId();
  const selectId = id || autoId;
  return (
    <Field label={label} htmlFor={selectId} error={error} hint={hint} required={required} className={className}>
      <select id={selectId} required={required} aria-invalid={Boolean(error)} className={`control pr-8 ${error ? 'control-error' : ''}`} {...props}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function Textarea({ label, error, hint, className = '', id, required, rows = 3, ...props }) {
  const autoId = useId();
  const textId = id || autoId;
  return (
    <Field label={label} htmlFor={textId} error={error} hint={hint} required={required} className={className}>
      <textarea id={textId} rows={rows} required={required} aria-invalid={Boolean(error)} className={`control ${error ? 'control-error' : ''}`} {...props} />
    </Field>
  );
}

export function Checkbox({ label, description, className = '', id, ...props }) {
  const autoId = useId();
  const boxId = id || autoId;
  return (
    <label htmlFor={boxId} className={`flex cursor-pointer items-start gap-2.5 ${className}`}>
      <input id={boxId} type="checkbox" className="mt-0.5 size-4 rounded border-slate-300 accent-primary" {...props} />
      <span>
        <span className="block text-sm text-slate-800">{label}</span>
        {description && <span className="block text-xs text-slate-500">{description}</span>}
      </span>
    </label>
  );
}

/** Accessible switch for on/off settings. */
export function Toggle({ label, description, checked, onChange, disabled, className = '' }) {
  const id = useId();
  return (
    <div className={`flex items-start justify-between gap-4 ${className}`}>
      <label htmlFor={id} className="cursor-pointer">
        <span className="block text-sm font-medium text-slate-800">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-slate-500">{description}</span>}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={Boolean(checked)}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${checked ? 'bg-primary' : 'bg-slate-300'}`}
      >
        <span className={`inline-block size-5 transform rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : 'translate-x-0.5'}`} />
      </button>
    </div>
  );
}
