import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import api, { getErrorMessage, getFieldErrors } from '../api/client';
import { useConfirm } from '../context/ConfirmContext';
import { useToast } from '../context/ToastContext';
import { useFetch } from '../hooks/useFetch';
import { formatDate } from '../lib/format';
import { ArrowLeftRightIcon } from './icons';
import { ShiftSeatField, shiftTime } from './ShiftPicker';
import { AppText, Banner, Button, Card, Loading, SelectField, Sheet, StatusBadge, TextField } from './ui';

function RequestSheet({ visible, onClose, data, onChanged }) {
  const toast = useToast();
  const held = (data.current || data.upcoming?.[0])?.shifts || [];
  const options = useFetch(visible ? '/me/shifts' : null);
  const [fromShiftId, setFrom] = useState('');
  const [toShiftId, setTo] = useState('');
  const [seatId, setSeat] = useState();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const heldIds = held.map((s) => String(s.shift));
  const choices = useMemo(() => (options.data?.shifts || []).filter((s) => !heldIds.includes(s._id)), [options.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const target = choices.find((s) => s._id === toShiftId);

  const close = () => {
    setFrom('');
    setTo('');
    setSeat(undefined);
    setReason('');
    setErrors({});
    onClose();
  };
  const submit = async () => {
    setBusy(true);
    try {
      const { data: res } = await api.post('/me/shift-requests', { toShiftId, ...(fromShiftId ? { fromShiftId } : {}), ...(seatId ? { seatId } : {}), reason: reason.trim() });
      toast.success(res.message);
      onChanged();
      close();
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={close}
      title="Request a shift change"
      subtitle="The librarian checks availability and approves or declines it."
      footer={
        <Button onPress={submit} loading={busy} disabled={!toShiftId || reason.trim().length < 3 || (held.length > 1 && !fromShiftId)}>
          Send request
        </Button>
      }
    >
      {options.loading && !options.data ? (
        <Loading />
      ) : (
        <>
          {held.length > 1 ? (
            <SelectField label="Shift to change" required value={fromShiftId} onChange={setFrom} placeholder="Select your current shift" options={held.map((s) => ({ value: String(s.shift), label: s.name, hint: s.seatNumber ? `Seat ${s.seatNumber}` : undefined }))} />
          ) : null}
          <SelectField
            label="Preferred shift"
            required
            value={toShiftId}
            onChange={(v) => {
              setTo(v);
              setSeat(undefined);
            }}
            placeholder="Select a shift"
            error={errors.toShiftId}
            options={choices.filter((s) => s.isAvailable).map((s) => ({ value: s._id, label: s.name, hint: `${shiftTime(s)} · ${s.capacityLeft} places left` }))}
          />
          {choices.some((s) => !s.isAvailable) ? <AppText variant="tiny">Full shifts: {choices.filter((s) => !s.isAvailable).map((s) => s.name).join(', ')}</AppText> : null}
          {target ? <ShiftSeatField shift={target} url={`/me/shifts/${target._id}/seats`} params={{ purpose: 'change' }} value={seatId} onChange={setSeat} label="Preferred seat (optional)" /> : null}
          <TextField label="Reason" required value={reason} onChangeText={setReason} multiline maxLength={300} error={errors.reason} hint="At least 3 characters" />
          {!choices.length ? <Banner tone="info" message="There are no other shifts to move to right now." /> : null}
        </>
      )}
    </Sheet>
  );
}

/** Student: shift change request and its status. */
export function ShiftChangeCard({ data, onChanged }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const requests = data.shiftRequests || [];
  const pending = requests.find((r) => r.status === 'pending');
  const latest = requests[0];

  const cancel = async () => {
    if (!(await confirm({ title: 'Cancel this shift change request?', confirmLabel: 'Cancel request', cancelLabel: 'Keep it', tone: 'danger' }))) return;
    try {
      const { data: res } = await api.delete(`/me/shift-requests/${pending._id}`);
      toast.success(res.message);
      onChanged();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Card
      title="Shift change"
      action={
        !pending ? (
          <Button size="sm" variant="ghost" icon={ArrowLeftRightIcon} onPress={() => setOpen(true)}>
            Request
          </Button>
        ) : null
      }
    >
      {pending ? (
        <View style={styles.gap}>
          <View style={styles.row}>
            <AppText variant="subheading" style={styles.flex}>
              {pending.fromShiftName} → {pending.toShiftName}
            </AppText>
            <StatusBadge status="pending" />
          </View>
          <AppText variant="small">
            Requested on {formatDate(pending.createdAt)} · {pending.reason}
          </AppText>
          <Button size="sm" variant="danger-outline" onPress={cancel}>
            Cancel request
          </Button>
        </View>
      ) : latest ? (
        <View style={styles.gap}>
          <View style={styles.row}>
            <AppText variant="subheading" style={styles.flex}>
              Last request: {latest.fromShiftName} → {latest.toShiftName}
            </AppText>
            <StatusBadge status={latest.status} />
          </View>
          {latest.status === 'approved' && latest.assignedSeatNumber ? <AppText variant="small">Seat {latest.assignedSeatNumber}</AppText> : null}
          {latest.status === 'rejected' && latest.reviewNote ? <AppText variant="small">Reason: {latest.reviewNote}</AppText> : null}
        </View>
      ) : (
        <AppText variant="small">Want a different timing? Send a request and the librarian will move you if a place is free.</AppText>
      )}
      <RequestSheet visible={open} onClose={() => setOpen(false)} data={data} onChanged={onChanged} />
    </Card>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
});
