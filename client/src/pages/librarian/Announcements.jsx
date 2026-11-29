import { useState } from 'react';
import { Megaphone, Send, Trash2 } from 'lucide-react';
import api, { getErrorMessage, getFieldErrors } from '../../services/api.js';
import { useFetch, usePublicConfig } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Badge, Button, Card, ConfirmDialog, EmptyState, Input, PageHeader, Pagination, Select, Textarea, Toggle } from '../../components/ui/index.js';
import { formatDateTime } from '../../utils/format.js';

const TYPES = [
  { value: 'general', label: 'General' },
  { value: 'schedule_change', label: 'Schedule change' },
  { value: 'holiday', label: 'Holiday' },
  { value: 'urgent', label: 'Urgent' },
];
const TONE = { general: 'blue', schedule_change: 'violet', holiday: 'green', urgent: 'red' };

export default function Announcements() {
  const toast = useToast();
  const config = usePublicConfig();
  const [form, setForm] = useState({ title: '', message: '', type: 'general', sendEmail: false, sendSms: false });
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  const [page, setPage] = useState(1);
  const [deleting, setDeleting] = useState(null);
  const { data, pagination, refetch } = useFetch('/announcements', { page, limit: 10 });

  const submit = async (e) => {
    e.preventDefault();
    setSending(true);
    setErrors({});
    try {
      const { data: res } = await api.post('/announcements', form);
      toast.success(res.message);
      setForm({ title: '', message: '', type: 'general', sendEmail: false, sendSms: false });
      refetch();
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const remove = async () => {
    try {
      const { data: res } = await api.delete(`/announcements/${deleting._id}`);
      toast.success(res.message);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setDeleting(null);
    }
  };

  return (
    <>
      <PageHeader title="Announcements" description="Send notices to all active students of your library." />
      <div className="grid gap-5 lg:grid-cols-5">
        <Card title="New announcement" className="lg:col-span-2">
          <form onSubmit={submit} className="space-y-4">
            <Input label="Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} error={errors.title} required maxLength={150} />
            <Textarea label="Message" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} error={errors.message} required rows={5} maxLength={2000} />
            <Select label="Type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} options={TYPES} />
            <Toggle
              label="Also send by email"
              description={config?.integrations?.email ? 'Uses your library notification settings.' : 'Email is not configured on this server yet.'}
              checked={form.sendEmail}
              disabled={!config?.integrations?.email}
              onChange={(v) => setForm({ ...form, sendEmail: v })}
            />
            <Toggle
              label="Also send by SMS"
              description={config?.integrations?.sms ? 'Only if SMS is enabled in Settings.' : 'SMS is not configured on this server yet.'}
              checked={form.sendSms}
              disabled={!config?.integrations?.sms}
              onChange={(v) => setForm({ ...form, sendSms: v })}
            />
            <Button type="submit" icon={Send} loading={sending} className="w-full">
              Send to students
            </Button>
          </form>
        </Card>
        <Card title="Sent announcements" className="lg:col-span-3" flush>
          {data?.length ? (
            <ul className="divide-y divide-slate-100">
              {data.map((a) => (
                <li key={a._id} className="flex gap-3 px-5 py-4">
                  <Megaphone className="mt-0.5 size-4 shrink-0 text-slate-400" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium text-slate-900">{a.title}</p>
                      <Badge tone={TONE[a.type]}>{TYPES.find((t) => t.value === a.type)?.label}</Badge>
                    </div>
                    <p className="mt-1 text-sm whitespace-pre-line text-slate-600">{a.message}</p>
                    <p className="mt-1.5 text-xs text-slate-400">
                      {formatDateTime(a.createdAt)} · {a.recipientsCount} recipient(s){a.createdBy?.name ? ` · by ${a.createdBy.name}` : ''}
                    </p>
                  </div>
                  <Button size="icon" variant="ghost" icon={Trash2} onClick={() => setDeleting(a)} aria-label="Delete announcement" />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={Megaphone} title="No announcements yet" />
          )}
          <Pagination pagination={pagination} onPageChange={setPage} />
        </Card>
      </div>
      <ConfirmDialog open={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={remove} tone="danger" title="Delete this announcement?" message="It is removed from the list. Notifications already delivered stay in students' inboxes." confirmLabel="Delete" />
    </>
  );
}
