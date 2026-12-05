import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BadgeCheck, CircleAlert, ShieldX } from 'lucide-react';
import api, { assetUrl, getErrorMessage } from '../../services/api.js';
import QrScanner from '../../components/QrScanner.jsx';
import { Alert, Button, Card, PageLoader, StatusBadge } from '../../components/ui/index.js';
import { formatDateTime } from '../../utils/format.js';

const TOKEN = /^[A-Za-z0-9_-]{32}$/;

/** Accepts a full verify URL (from the ID card QR) or a bare token. */
export function tokenFromScan(text) {
  const value = String(text || '').trim();
  if (TOKEN.test(value)) return value;
  const match = value.match(/\/verify\/([A-Za-z0-9_-]{32})(?:[/?#]|$)/);
  return match ? match[1] : null;
}

const TONE = {
  active: { icon: BadgeCheck, box: 'border-green-200 bg-green-50', text: 'text-green-800', title: 'Valid membership' },
  expired: { icon: CircleAlert, box: 'border-red-200 bg-red-50', text: 'text-red-800', title: 'Membership expired' },
  cancelled: { icon: ShieldX, box: 'border-slate-300 bg-slate-50', text: 'text-slate-800', title: 'Membership cancelled' },
  inactive: { icon: CircleAlert, box: 'border-amber-200 bg-amber-50', text: 'text-amber-900', title: 'Membership not active' },
};

function Result({ data }) {
  const tone = TONE[data.status] || TONE.inactive;
  const Icon = tone.icon;
  return (
    <div className={`rounded-2xl border p-5 ${tone.box}`} role="status" aria-live="polite">
      <div className={`flex items-center gap-3 ${tone.text}`}>
        <Icon className="size-8 shrink-0" aria-hidden />
        <div>
          <p className="text-lg font-semibold">{tone.title}</p>
          <p className="text-xs opacity-80">Checked {formatDateTime(data.checkedAt)} against the library's live records</p>
        </div>
      </div>
      <dl className="mt-5 grid gap-3 rounded-xl bg-white p-4 text-sm sm:grid-cols-2">
        <div className="flex items-center gap-3 sm:col-span-2">
          {data.libraryLogo && <img src={assetUrl(data.libraryLogo)} alt="" className="size-10 rounded-lg object-cover ring-1 ring-slate-200" />}
          <div>
            <dt className="text-xs text-slate-500">Library</dt>
            <dd className="font-semibold text-slate-900">{data.libraryName}</dd>
          </div>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Student</dt>
          <dd className="font-medium text-slate-900">{data.studentName}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Membership ID</dt>
          <dd className="font-medium text-slate-900">{data.membershipId}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Status</dt>
          <dd>
            <StatusBadge status={data.status} />
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">{data.status === 'expired' ? 'Expired on' : 'Valid till'}</dt>
          <dd className="font-medium text-slate-900">{data.expiryDateText || '-'}</dd>
        </div>
      </dl>
    </div>
  );
}

/** Librarian page opened by the QR code on a student ID card (own library only); without a token it offers a scanner. */
export default function VerifyCard() {
  const { token } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState({ loading: Boolean(token), data: null, error: null });
  const [scanError, setScanError] = useState('');

  useEffect(() => {
    if (!token) return undefined;
    let alive = true;
    setState({ loading: true, data: null, error: null });
    api
      .get(`/verify/${encodeURIComponent(token)}`)
      .then(({ data }) => alive && setState({ loading: false, data: data.data, error: null }))
      .catch((err) => alive && setState({ loading: false, data: null, error: getErrorMessage(err) }));
    return () => {
      alive = false;
    };
  }, [token]);

  const onScan = (text) => {
    const t = tokenFromScan(text);
    if (!t) {
      setScanError('This is not a Smart Library ID card QR code.');
      return;
    }
    setScanError('');
    navigate(`/librarian/verify/${t}`);
  };

  return (
    <div className="mx-auto max-w-xl">
      <h1 className="text-xl font-semibold text-slate-900">Verify a student ID card</h1>
      <p className="mt-1 text-sm text-slate-500">Only cards of your library's students can be verified. The result comes from the library's records right now, so a cancelled or expired card can never show as valid. To record entry or exit, scan the card on Entry &amp; Exit.</p>
      <div className="mt-6 space-y-5">
        {token && state.loading && <PageLoader label="Checking card..." />}
        {token && state.error && (
          <Alert tone="error" title="Card not verified">
            {state.error}
          </Alert>
        )}
        {state.data && <Result data={state.data} />}
        <Card title={token ? 'Scan another card' : 'Scan the QR code on the card'}>
          {scanError && (
            <Alert tone="warning" className="mb-3">
              {scanError}
            </Alert>
          )}
          <QrScanner onScan={onScan} />
        </Card>
        {token && (
          <div className="text-center">
            <Button variant="link" onClick={() => navigate('/librarian/verify')}>
              Clear result
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
