import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import api, { getErrorMessage, getFieldErrors } from '../api/client';
import { useToast } from '../context/ToastContext';
import { useFetch } from '../hooks/useFetch';
import { formatDate } from '../lib/format';
import { ArrowLeftRightIcon, CalendarClockIcon, CircleCheckIcon, BanIcon } from './icons';
import { ReasonSheet } from './ReasonSheet';
import { ShiftPicker } from './ShiftPicker';
import { AppText, Banner, Button, Loading, Segmented, Sheet, TextField } from './ui';

const METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
];
const STATUSES = [
  { value: 'paid', label: 'Paid now' },
  { value: 'pending', label: 'Collect later' },
];
const BLANK_CHARGE = { amount: '', paymentMethod: 'cash', paymentStatus: 'paid' };

function ChargeFields({ form, set, errors, label = 'Amount charged (optional)' }) {
  return (
    <View style={styles.group}>
      <TextField label={label} value={form.amount} onChangeText={(v) => set('amount', v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" error={errors.amount} hint="Leave empty for no charge" />
      {Number(form.amount) > 0 ? (
        <>
          <Segmented options={STATUSES} value={form.paymentStatus} onChange={(v) => set('paymentStatus', v)} />
          <Segmented options={METHODS} value={form.paymentMethod} onChange={(v) => set('paymentMethod', v)} />
        </>
      ) : null}
    </View>
  );
}

const chargeBody = (form) => (Number(form.amount) > 0 ? { amount: Number(form.amount), paymentMethod: form.paymentMethod, paymentStatus: form.paymentStatus } : {});

/** Assign or change the shifts and seats of a membership (librarian). */
export function ChangeShiftsSheet({ membership, onClose, onDone }) {
  const toast = useToast();
  const open = Boolean(membership);
  const shifts = useFetch(open ? '/shifts' : null);
  const [choice, setChoice] = useState([]);
  const [form, setForm] = useState({ reason: '', ...BLANK_CHARGE });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!membership) return;
    setChoice((membership.shifts || []).map((s) => ({ shiftId: String(s.shift), seatId: s.seat ? String(s.seat) : undefined })));
    setForm({ reason: '', ...BLANK_CHARGE });
    setErrors({});
  }, [membership]);

  const held = (membership?.shifts || []).map((s) => String(s.shift));
  const list = (shifts.data?.shifts || []).filter((s) => s.status === 'active' || held.includes(s._id));

  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.put(`/memberships/${membership._id}/shifts`, { shifts: choice, ...(form.reason.trim() ? { reason: form.reason.trim() } : {}), ...chargeBody(form) });
      toast.success(data.message);
      onDone?.();
      onClose();
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      visible={open}
      onClose={onClose}
      title={held.length ? 'Change shift / seat' : 'Assign shift'}
      subtitle={membership ? `${membership.planSnapshot?.name || ''} · till ${formatDate(membership.endDate)}` : undefined}
      footer={
        <Button onPress={save} loading={busy} disabled={!choice.length}>
          Save
        </Button>
      }
    >
      {shifts.loading && !shifts.data ? (
        <Loading />
      ) : !list.length ? (
        <Banner tone="info" message="Create shifts first under More → Shift management." />
      ) : (
        <>
          <ShiftPicker
            shifts={list}
            allowMultiple={shifts.data?.settings?.allowMultipleShifts}
            value={choice}
            onChange={setChoice}
            priceKey="price"
            allowUnavailableIds={held}
            seatUrl={(id) => `/shifts/${id}/seats`}
            seatParams={{ membershipId: membership?._id }}
          />
          <AppText variant="tiny">Prices are per 30 days. The new booking runs from today until the membership ends; the old seat is released.</AppText>
          <TextField label="Reason (optional)" value={form.reason} onChangeText={(v) => set('reason', v)} multiline maxLength={300} />
          <ChargeFields form={form} set={set} errors={errors} label="Price difference (optional)" />
        </>
      )}
    </Sheet>
  );
}

export function ExtendSheet({ membership, onClose, onDone }) {
  const toast = useToast();
  const [form, setForm] = useState({ days: '7', reason: '', ...BLANK_CHARGE });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  useEffect(() => {
    if (membership) {
      setForm({ days: '7', reason: '', ...BLANK_CHARGE });
      setErrors({});
    }
  }, [membership]);
  const days = Number(form.days);
  const newEnd = membership && days > 0 ? new Date(new Date(membership.endDate).getTime() + days * 86_400_000) : null;
  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/memberships/${membership._id}/extend`, { days, ...(form.reason.trim() ? { reason: form.reason.trim() } : {}), ...chargeBody(form) });
      toast.success(data.message);
      onDone?.();
      onClose();
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      visible={Boolean(membership)}
      onClose={onClose}
      title="Extend membership"
      subtitle={membership ? `Valid till ${formatDate(membership.endDate)}` : undefined}
      footer={
        <Button onPress={save} loading={busy} disabled={!(days > 0)}>
          Extend
        </Button>
      }
    >
      <TextField label="Extend by (days)" required value={form.days} onChangeText={(v) => set('days', v.replace(/\D/g, ''))} keyboardType="number-pad" error={errors.days} hint={newEnd ? `New expiry: ${formatDate(newEnd)}` : undefined} />
      {membership?.shifts?.length ? <AppText variant="tiny">The student keeps the same shift and seat. If that seat is booked by someone else in the extra days, change the seat first.</AppText> : null}
      <TextField label="Reason (optional)" value={form.reason} onChangeText={(v) => set('reason', v)} multiline maxLength={300} />
      <ChargeFields form={form} set={set} errors={errors} />
    </Sheet>
  );
}

/**
 * Shift / extend / suspend / resume buttons for one membership. Cancel stays with the existing
 * cancel flow of the screen that shows the membership.
 */
export function MembershipShiftActions({ membership, onChanged }) {
  const toast = useToast();
  const [dialog, setDialog] = useState(null);
  const status = membership.status;
  if (!['active', 'upcoming', 'suspended'].includes(status)) return null;

  const post = async (path, body) => {
    try {
      const { data } = await api.post(`/memberships/${membership._id}/${path}`, body);
      toast.success(data.message);
      setDialog(null);
      onChanged?.();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <>
      <View style={styles.actions}>
        <Button size="sm" variant="soft" icon={ArrowLeftRightIcon} onPress={() => setDialog('shifts')}>
          {membership.shifts?.length ? 'Shift / seat' : 'Assign shift'}
        </Button>
        <Button size="sm" variant="secondary" icon={CalendarClockIcon} onPress={() => setDialog('extend')}>
          Extend
        </Button>
        {status === 'suspended' ? (
          <Button size="sm" variant="success" icon={CircleCheckIcon} onPress={() => setDialog('resume')}>
            Resume
          </Button>
        ) : (
          <Button size="sm" variant="danger-outline" icon={BanIcon} onPress={() => setDialog('suspend')}>
            Suspend
          </Button>
        )}
      </View>
      <ChangeShiftsSheet membership={dialog === 'shifts' ? membership : null} onClose={() => setDialog(null)} onDone={onChanged} />
      <ExtendSheet membership={dialog === 'extend' ? membership : null} onClose={() => setDialog(null)} onDone={onChanged} />
      <ReasonSheet
        visible={dialog === 'suspend'}
        title="Suspend this membership?"
        message="The student cannot check in until you resume it. Their shift and seat stay booked."
        label="Reason (sent to the student)"
        confirmLabel="Suspend"
        onConfirm={(reason) => post('suspend', { reason })}
        onClose={() => setDialog(null)}
      />
      <ReasonSheet
        visible={dialog === 'resume'}
        tone="primary"
        optional
        title="Resume this membership?"
        message="The student can use the library again until the expiry date."
        label="Note (optional)"
        confirmLabel="Resume"
        onConfirm={(reason) => post('resume', reason ? { reason } : {})}
        onClose={() => setDialog(null)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
});
