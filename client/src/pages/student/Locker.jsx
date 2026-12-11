import { useState } from 'react';
import { Lock } from 'lucide-react';
import api, { getErrorMessage } from '../../services/api.js';
import { useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Alert, Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, PageHeader, PageLoader, Textarea } from '../../components/ui/index.js';
import { formatCurrency, formatDate } from '../../utils/format.js';

/** Student: ask for a locker, see the request or the locker number and how long it is valid. */
export default function StudentLocker() {
  const toast = useToast();
  const { data: d, loading, error, refetch } = useFetch('/me/locker');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  if (loading && !d) return <PageLoader />;
  if (error && !d) return <ErrorState message={error} onRetry={refetch} />;

  const request = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.post('/me/locker/request', { note: note.trim() || undefined });
      toast.success(res.data.message);
      setNote('');
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    try {
      const res = await api.delete(`/me/locker/request/${d.locker._id}`);
      toast.success(res.data.message);
      setCancelling(false);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const l = d.locker;
  return (
    <>
      <PageHeader title="Locker" description="Lockers are free with Full Day and Full Night memberships." />
      {!d.enabled && !l ? (
        <Card>
          <EmptyState icon={Lock} title="No lockers" description="Your library does not offer lockers online yet. Ask at the desk." />
        </Card>
      ) : (
        <div className="grid max-w-3xl gap-5">
          {l?.status === 'active' && (
            <Card title="Your locker">
              <div className="flex items-center gap-4">
                <div className="flex size-16 items-center justify-center rounded-xl bg-blue-50 text-2xl font-semibold text-primary">{l.lockerNumber}</div>
                <div className="flex-1">
                  <p className="font-medium text-slate-900">Locker {l.lockerNumber}</p>
                  <p className="text-sm text-slate-500">Valid till {formatDate(l.validUntil)}</p>
                </div>
                <Badge tone={l.free ? 'green' : 'blue'}>{l.free ? 'Free' : formatCurrency(l.amount)}</Badge>
              </div>
            </Card>
          )}
          {l?.status === 'pending' && (
            <Card title="Locker requested" description={`Sent on ${formatDate(l.createdAt)}. The librarian will give you a locker number.`} actions={<Button size="sm" variant="secondary" onClick={() => setCancelling(true)}>Cancel request</Button>}>
              {l.note ? <p className="text-sm text-slate-600">"{l.note}"</p> : <p className="text-sm text-slate-500">Waiting for the librarian.</p>}
            </Card>
          )}
          {!l && (
            <Card title="Get a locker" description={`${d.available} of ${d.total} lockers free right now.`}>
              <form onSubmit={request} className="space-y-4">
                {d.free ? (
                  <Alert tone="success" title="Free for you">Lockers are free with your Full Day / Full Night membership.</Alert>
                ) : (
                  <Alert tone="info" title={`${formatCurrency(d.price)} per month`}>
                    Lockers are free only with Full Day or Full Night plans. Pay at the desk when the librarian gives you a locker.
                  </Alert>
                )}
                {d.last?.status === 'rejected' && <p className="text-sm text-red-700">Your last request was declined{d.last.rejectReason ? `: ${d.last.rejectReason}` : '.'}</p>}
                <Textarea label="Note for the librarian (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="e.g. Need it for books and charger" />
                <Button type="submit" loading={busy}>
                  Request a locker
                </Button>
              </form>
            </Card>
          )}
        </div>
      )}
      <ConfirmDialog open={cancelling} onClose={() => setCancelling(false)} onConfirm={cancel} title="Cancel locker request?" confirmLabel="Cancel request" tone="danger" loading={busy} />
    </>
  );
}
