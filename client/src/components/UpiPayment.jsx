import { useEffect, useState } from 'react';
import { Copy, ExternalLink, ImagePlus, ShieldCheck, Smartphone, X } from 'lucide-react';
import api, { getErrorMessage, getFieldErrors } from '../services/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { formatCurrency, normalizeUtr, utrError } from '../utils/format.js';
import { Alert, Button, Input } from './ui/index.js';

const MAX_MB = 2;

/** The library's UPI ID, a dynamic QR for the exact amount and a "pay with UPI app" link. */
export function UpiPayPanel({ upi }) {
  const toast = useToast();
  if (!upi) return null;
  const copy = (text, label) => navigator.clipboard?.writeText(text).then(() => toast.success(`${label} copied`));
  return (
    <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-start">
      <div className="mx-auto rounded-xl border border-slate-200 bg-white p-2">
        <img src={upi.qr} alt={`UPI QR code to pay ${formatCurrency(upi.amount)} to ${upi.upiId}`} className="size-44" />
      </div>
      <div className="space-y-3 text-sm">
        <div>
          <p className="text-xs text-slate-500">Pay to UPI ID</p>
          <div className="flex items-center gap-2">
            <p className="font-semibold break-all text-slate-900">{upi.upiId}</p>
            <button type="button" className="rounded p-1 text-slate-500 hover:bg-slate-100" onClick={() => copy(upi.upiId, 'UPI ID')} aria-label="Copy UPI ID">
              <Copy className="size-4" />
            </button>
          </div>
          <p className="text-xs text-slate-500">{upi.payeeName}</p>
        </div>
        <div className="flex gap-6">
          <div>
            <p className="text-xs text-slate-500">Amount</p>
            <p className="text-lg font-semibold text-slate-900">{formatCurrency(upi.amount, { decimals: upi.amount % 1 ? 2 : 0 })}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Note / reference</p>
            <p className="font-medium text-slate-800">{upi.note}</p>
          </div>
        </div>
        <Button as="a" href={upi.link} size="sm" icon={Smartphone} iconRight={ExternalLink} className="sm:hidden">
          Pay with a UPI app
        </Button>
        <ol className="list-decimal space-y-1 pl-4 text-xs text-slate-600">
          <li>Scan the QR with any UPI app (GPay, PhonePe, Paytm, BHIM…) or tap “Pay with a UPI app” on your phone.</li>
          <li>Check that the payee and amount are correct, then pay.</li>
          <li>Copy the 12-digit UTR / UPI reference number from the payment receipt in your UPI app.</li>
          <li>Enter it below. Your membership starts after the librarian verifies the payment.</li>
        </ol>
        {upi.instructions && <p className="rounded-lg bg-slate-50 p-2 text-xs whitespace-pre-line text-slate-600">{upi.instructions}</p>}
      </div>
    </div>
  );
}

/**
 * Mandatory UTR + amount (+ optional/required screenshot). By default it submits the UTR for an
 * existing pending UPI payment; with `endpoint` + `extraFields` it sends a new membership request
 * (plan + method + UTR + amount in one call).
 */
export function UtrForm({ paymentId, amount, requireScreenshot = false, rejectedReason, onSubmitted, endpoint, extraFields, submitLabel = 'Submit UTR for verification' }) {
  const toast = useToast();
  const [utr, setUtr] = useState('');
  const [paid, setPaid] = useState('');
  const [file, setFile] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const preview = file ? URL.createObjectURL(file) : null;
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview]);

  const pick = (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) return setErrors((x) => ({ ...x, screenshot: 'Choose a JPG, PNG or WEBP image' }));
    if (f.size > MAX_MB * 1024 * 1024) return setErrors((x) => ({ ...x, screenshot: `Image must be smaller than ${MAX_MB} MB` }));
    setErrors((x) => ({ ...x, screenshot: undefined }));
    setFile(f);
  };

  const submit = async (e) => {
    e.preventDefault();
    const next = {};
    const utrProblem = utrError(utr);
    if (utrProblem) next.utr = utrProblem;
    if (!paid) next.amount = 'Enter the amount you paid';
    else if (Number(paid) !== Number(amount)) next.amount = `The amount must match the membership price of ${formatCurrency(amount)}`;
    if (requireScreenshot && !file) next.screenshot = 'This library requires a payment screenshot';
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      const body = new FormData();
      for (const [k, v] of Object.entries(extraFields || {})) body.append(k, v);
      body.append('utr', normalizeUtr(utr));
      body.append('amount', String(Number(paid)));
      if (file) body.append('screenshot', file);
      const { data } = await api.post(endpoint || `/me/payments/${paymentId}/utr`, body);
      toast.success(data.message);
      onSubmitted?.(data.data);
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {rejectedReason && (
        <Alert tone="error" title="Your previous UTR was rejected">
          {rejectedReason}. Check the reference in your UPI app and submit it again.
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="UTR / UPI transaction reference"
          value={utr}
          onChange={(e) => setUtr(e.target.value)}
          error={errors.utr}
          hint="12-digit number in your UPI app's payment details"
          inputMode="text"
          autoComplete="off"
          maxLength={30}
          required
        />
        <Input label="Amount paid (₹)" type="number" min="0" step="0.01" value={paid} onChange={(e) => setPaid(e.target.value)} error={errors.amount} hint={`Membership price: ${formatCurrency(amount)}`} required />
      </div>
      <div>
        <span className="label">
          Payment screenshot {requireScreenshot ? <span className="text-danger">*</span> : <span className="font-normal text-slate-400">(optional)</span>}
        </span>
        <div className="flex items-center gap-3">
          <div className="flex size-16 items-center justify-center overflow-hidden rounded-lg border border-dashed border-slate-300 bg-slate-50">
            {preview ? <img src={preview} alt="Payment screenshot preview" className="size-full object-cover" /> : <ImagePlus className="size-5 text-slate-400" />}
          </div>
          <label className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
            {file ? 'Change' : 'Attach'}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={pick} />
          </label>
          {file && (
            <button type="button" onClick={() => setFile(null)} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-danger">
              <X className="size-4" /> Remove
            </button>
          )}
        </div>
        <p className={`mt-1 text-xs ${errors.screenshot ? 'text-danger' : 'text-slate-500'}`}>{errors.screenshot || 'Only the library staff can see it.'}</p>
      </div>
      <Alert tone="info" title="Your payment is not confirmed yet">
        <span className="inline-flex items-start gap-1">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" /> Entering a UTR does not activate the membership. The librarian checks it against the bank statement first.
        </span>
      </Alert>
      <div className="flex justify-end">
        <Button type="submit" loading={saving}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
