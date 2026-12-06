import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import api, { getErrorMessage, getFieldErrors } from '../../api/client';
import { useConfirm } from '../../context/ConfirmContext';
import { useToast } from '../../context/ToastContext';
import { usePagedList, usePublicConfig } from '../../hooks/useFetch';
import { formatDateTime } from '../../lib/format';
import { colors } from '../../theme';
import { MegaphoneIcon, SendIcon, Trash2Icon } from '../../components/icons';
import { GroupedList } from '../../components/GroupedList';
import { AppText, Badge, Button, Card, EmptyState, IconButton, Page, SelectField, TextField, Toggle } from '../../components/ui';

const TYPES = [
  { value: 'general', label: 'General' },
  { value: 'schedule_change', label: 'Schedule change' },
  { value: 'holiday', label: 'Holiday' },
  { value: 'urgent', label: 'Urgent' },
];
const TONE = { general: 'blue', schedule_change: 'violet', holiday: 'green', urgent: 'red' };
const BLANK = { title: '', message: '', type: 'general', sendEmail: false, sendSms: false };

/** Send notices to all active students and see what was sent. */
export default function Announcements() {
  const toast = useToast();
  const confirm = useConfirm();
  const config = usePublicConfig();
  const list = usePagedList('/announcements', null, { limit: 10 });
  const [form, setForm] = useState(BLANK);
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    const next = {};
    if (!form.title.trim()) next.title = 'Title is required';
    if (!form.message.trim()) next.message = 'Message is required';
    setErrors(next);
    if (Object.keys(next).length) return;
    setSending(true);
    try {
      const { data } = await api.post('/announcements', { ...form, title: form.title.trim(), message: form.message.trim() });
      toast.success(data.message);
      setForm(BLANK);
      list.refresh();
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const remove = async (a) => {
    const ok = await confirm({ title: 'Delete this announcement?', message: "It is removed from the list. Notifications already delivered stay in students' inboxes.", confirmLabel: 'Delete', tone: 'danger' });
    if (!ok) return;
    try {
      const { data } = await api.delete(`/announcements/${a._id}`);
      toast.success(data.message);
      list.setItems((items) => items.filter((x) => x._id !== a._id));
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Page>
      <GroupedList
        list={list}
        header={
          <>
            <Card title="New announcement" subtitle="Sent to all active students of your library.">
              <View style={styles.form}>
                <TextField label="Title" required value={form.title} onChangeText={set('title')} error={errors.title} maxLength={150} />
                <TextField label="Message" required value={form.message} onChangeText={set('message')} error={errors.message} multiline maxLength={2000} />
                <SelectField label="Type" value={form.type} options={TYPES} onChange={set('type')} />
                <Toggle label="Also send by email" description={config?.integrations?.email ? 'Uses your library notification settings.' : 'Email is not configured on this server yet.'} value={form.sendEmail} onValueChange={set('sendEmail')} disabled={!config?.integrations?.email} />
                <Toggle label="Also send by SMS" description={config?.integrations?.sms ? 'Only if SMS is enabled in settings.' : 'SMS is not configured on this server yet.'} value={form.sendSms} onValueChange={set('sendSms')} disabled={!config?.integrations?.sms} />
                <Button icon={SendIcon} onPress={submit} loading={sending}>
                  Send to students
                </Button>
              </View>
            </Card>
            <AppText variant="label">Sent announcements</AppText>
          </>
        }
        renderRow={(a) => (
          <View style={styles.row}>
            <MegaphoneIcon color={colors.faint} size={18} style={styles.icon} />
            <View style={styles.flex}>
              <View style={styles.titleRow}>
                <AppText variant="subheading">{a.title}</AppText>
                <Badge tone={TONE[a.type]}>{TYPES.find((t) => t.value === a.type)?.label || a.type}</Badge>
              </View>
              <AppText variant="small">{a.message}</AppText>
              <AppText variant="tiny">
                {formatDateTime(a.createdAt)} · {a.recipientsCount ?? 0} recipient(s){a.createdBy?.name ? ` · by ${a.createdBy.name}` : ''}
              </AppText>
            </View>
            <IconButton icon={Trash2Icon} onPress={() => remove(a)} accessibilityLabel="Delete announcement" color={colors.muted} />
          </View>
        )}
        empty={<EmptyState icon={MegaphoneIcon} title="No announcements yet" />}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 4 },
  form: { gap: 12 },
  row: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.surface },
  icon: { marginTop: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
});
