import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import api, { getErrorCode, getErrorMessage, getFieldErrors } from '../../api/client';
import { useConfirm } from '../../context/ConfirmContext';
import { useToast } from '../../context/ToastContext';
import { useDebounce, useFetch } from '../../hooks/useFetch';
import { useLibrarySettings } from '../../hooks/useLibrarySettings';
import { formatCurrency, formatDate, formatDateTime, formatMinutes, formatTime, rangeFor, todayKey } from '../../lib/format';
import { scanErrorTitle } from '../../lib/scanMessages';
import { colors } from '../../theme';
import { ArmchairIcon, CalendarClockIcon, ClockIcon, LogInIcon, LogOutIcon, PencilIcon, PlusIcon, SearchIcon, UsersIcon } from '../../components/icons';
import { BarChart } from '../../components/BarChart';
import { ExportButtons } from '../../components/ExportButtons';
import { ReasonSheet } from '../../components/ReasonSheet';
import { ShiftSeatField, shiftTime } from '../../components/ShiftPicker';
import { MembershipShiftActions } from '../../components/MembershipShiftSheets';
import { FingerprintPanel } from '../../components/FingerprintPanel';
import { AppText, Avatar, Badge, Banner, Button, Card, Chips, EmptyState, ErrorState, Loading, Screen, Segmented, SelectField, Sheet, Stat, StatGrid, StatusBadge, TextField, Toggle } from '../../components/ui';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const TABS = [
  { value: 'shifts', label: 'Shifts' },
  { value: 'requests', label: 'Requests' },
  { value: 'stats', label: 'Analytics' },
];
const BLANK = { name: '', description: '', startTime: '06:00', endTime: '12:00', capacity: '', price: '', status: 'active', sortOrder: '0' };

// ---------------------------------------------------------------- create / edit

function ShiftSheet({ shift, visible, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(BLANK);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!visible) return;
    setErrors({});
    setForm(shift ? { name: shift.name, description: shift.description || '', startTime: shift.startTime, endTime: shift.endTime, capacity: String(shift.capacity), price: String(shift.price), status: shift.status, sortOrder: String(shift.sortOrder || 0) } : BLANK);
  }, [visible, shift]);

  const save = async () => {
    const found = {};
    if (!form.name.trim()) found.name = 'Enter a shift name';
    if (!TIME.test(form.startTime)) found.startTime = 'Use 24-hour time like 06:00';
    if (!TIME.test(form.endTime)) found.endTime = 'Use 24-hour time like 12:00';
    if (form.startTime === form.endTime) found.endTime = 'Start and end time cannot be the same';
    if (!(Number(form.capacity) >= 1)) found.capacity = 'Enter the number of students';
    if (form.price === '' || Number(form.price) < 0) found.price = 'Enter the price';
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    const body = {
      name: form.name.trim(),
      description: form.description.trim(),
      startTime: form.startTime,
      endTime: form.endTime,
      capacity: Number(form.capacity),
      price: Number(form.price),
      status: form.status,
      sortOrder: Number(form.sortOrder) || 0,
    };
    try {
      const { data } = shift ? await api.put(`/shifts/${shift._id}`, body) : await api.post('/shifts', body);
      toast.success(data.message);
      onSaved();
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
      visible={visible}
      onClose={onClose}
      title={shift ? `Edit ${shift.name}` : 'New shift'}
      footer={
        <Button onPress={save} loading={busy}>
          {shift ? 'Save changes' : 'Create shift'}
        </Button>
      }
    >
      <TextField label="Shift name" required value={form.name} onChangeText={set('name')} error={errors.name} maxLength={60} placeholder="Morning" />
      <View style={styles.row}>
        <TextField label="Start (HH:MM)" required value={form.startTime} onChangeText={set('startTime')} error={errors.startTime} maxLength={5} style={styles.flex} />
        <TextField label="End (HH:MM)" required value={form.endTime} onChangeText={set('endTime')} error={errors.endTime} maxLength={5} style={styles.flex} />
      </View>
      {TIME.test(form.startTime) && TIME.test(form.endTime) && form.endTime < form.startTime ? <AppText variant="tiny">Overnight shift: ends the next morning.</AppText> : null}
      <View style={styles.row}>
        <TextField label="Capacity (students)" required value={form.capacity} onChangeText={(v) => set('capacity')(v.replace(/\D/g, ''))} keyboardType="number-pad" error={errors.capacity} style={styles.flex} />
        <TextField label="Price per month (₹)" required value={form.price} onChangeText={(v) => set('price')(v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" error={errors.price} style={styles.flex} />
      </View>
      <TextField label="Description" value={form.description} onChangeText={set('description')} multiline maxLength={300} />
      <TextField label="Display order" value={form.sortOrder} onChangeText={(v) => set('sortOrder')(v.replace(/\D/g, ''))} keyboardType="number-pad" />
      <AppText variant="label">Status</AppText>
      <Segmented
        options={[
          { value: 'active', label: 'Active' },
          { value: 'inactive', label: 'Inactive' },
        ]}
        value={form.status}
        onChange={set('status')}
      />
      <AppText variant="tiny">Plans of other lengths are priced pro-rata. Every seat can be booked in every shift; restrict seats per shift on the website if needed.</AppText>
    </Sheet>
  );
}

function StudentsSheet({ shift, onClose }) {
  const { data, loading, error, refetch } = useFetch(shift ? `/shifts/${shift._id}/students` : null);
  const rows = data?.students || [];
  return (
    <Sheet visible={Boolean(shift)} onClose={onClose} title={shift ? `${shift.name} students` : ''} subtitle={shift ? shiftTime(shift) : undefined}>
      {loading && !data ? (
        <Loading />
      ) : error ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : !rows.length ? (
        <EmptyState icon={UsersIcon} title="No students in this shift" />
      ) : (
        rows.map((r) => (
          <View key={String(r.membershipId)} style={styles.studentRow}>
            <Pressable
              onPress={() => {
                onClose();
                router.push(`/librarian/student/${r.student._id}`);
              }}
              style={styles.identity}
              accessibilityRole="button"
            >
              <Avatar uri={r.student.avatar} name={r.student.name} size={38} />
              <View style={styles.flex}>
                <AppText variant="subheading" numberOfLines={1}>
                  {r.student.name}
                </AppText>
                <AppText variant="tiny">
                  {r.student.membershipId} · {r.seatNumber ? `Seat ${r.seatNumber}` : 'No seat'} · till {formatDate(r.endDate)}
                </AppText>
              </View>
              <StatusBadge status={r.status} />
            </Pressable>
            <MembershipShiftActions membership={{ _id: r.membershipId, status: r.status, endDate: r.endDate, planSnapshot: { name: r.planName }, shifts: r.shifts }} onChanged={refetch} />
          </View>
        ))
      )}
    </Sheet>
  );
}

function SeatsSheet({ shift, onClose }) {
  const { data, loading, error, refetch } = useFetch(shift ? `/shifts/${shift._id}/seats` : null);
  const seats = data?.seats || [];
  const tone = { available: 'green', booked: 'blue', reserved: 'amber' };
  return (
    <Sheet visible={Boolean(shift)} onClose={onClose} title={shift ? `${shift.name} seats` : ''} subtitle="Bookings for the next 30 days">
      {loading && !data ? (
        <Loading />
      ) : error ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : !seats.length ? (
        <EmptyState icon={ArmchairIcon} title="No seats set up" />
      ) : (
        <View style={styles.seatGrid}>
          {seats.map((s) => (
            <Badge key={s._id} tone={tone[s.state] || 'gray'}>
              {`${s.number}${s.bookedByName ? ` · ${s.bookedByName.split(' ')[0]}` : ''}`}
            </Badge>
          ))}
        </View>
      )}
    </Sheet>
  );
}

const MONTH_OPTIONS = Array.from({ length: 36 }, (_, i) => ({ value: String(i + 1), label: `${i + 1} month${i ? 's' : ''}` }));
const activeDurations = (list) => (list || []).filter((d) => d.status === 'active').map((d) => ({ months: String(d.months), discountPercent: String(d.discountPercent || 0) }));

/** The month options students choose from; price = shift price per month x months, less the discount. */
function Durations({ durations, shifts, onSaved }) {
  const toast = useToast();
  const { readOnly } = useLibrarySettings();
  const [rows, setRows] = useState(() => activeDurations(durations));
  const [saving, setSaving] = useState(false);
  useEffect(() => setRows(activeDurations(durations)), [durations]);
  const setRow = (i, k, v) => setRows((list) => list.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const used = new Set(rows.map((r) => r.months));
  const duplicate = used.size !== rows.length;
  const dirty = JSON.stringify(rows) !== JSON.stringify(activeDurations(durations));
  const sample = (shifts || []).find((x) => x.status === 'active');
  const save = async () => {
    setSaving(true);
    try {
      const { data } = await api.put('/shifts/durations', { durations: rows.map((r) => ({ months: Number(r.months), discountPercent: Math.min(90, Number(r.discountPercent) || 0) })) });
      toast.success(data.message);
      onSaved();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card title="Membership durations" subtitle="How many months a student can choose">
      {readOnly ? <Banner tone="info" message="Only the library owner can change these." /> : null}
      {rows.map((r, i) => (
        <View key={i} style={styles.durationRow}>
          <SelectField label={i === 0 ? 'Months' : undefined} value={r.months} options={MONTH_OPTIONS} onChange={(v) => setRow(i, 'months', v)} disabled={readOnly} style={styles.flex} />
          <TextField label={i === 0 ? 'Discount %' : undefined} value={r.discountPercent} onChangeText={(v) => setRow(i, 'discountPercent', v.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" editable={!readOnly} style={styles.discount} />
          {!readOnly ? (
            <Button size="sm" variant="ghost" onPress={() => setRows((list) => list.filter((_, j) => j !== i))} disabled={rows.length === 1}>
              Remove
            </Button>
          ) : null}
        </View>
      ))}
      {duplicate ? <AppText variant="small" color={colors.danger}>Each number of months can be listed once.</AppText> : null}
      {sample && rows.length ? (
        <AppText variant="tiny">
          {`Example for ${sample.name} (${formatCurrency(sample.price)}/month): `}
          {rows.map((r) => `${r.months} mo = ${formatCurrency(Math.round(sample.price * Number(r.months) * (1 - (Number(r.discountPercent) || 0) / 100)))}`).join(', ')}
        </AppText>
      ) : null}
      {!readOnly ? (
        <View style={styles.row}>
          <Button
            size="sm"
            variant="secondary"
            disabled={rows.length >= 12}
            onPress={() => {
              const next = MONTH_OPTIONS.find((o) => !used.has(o.value));
              if (next) setRows((list) => [...list, { months: next.value, discountPercent: '0' }]);
            }}
          >
            Add duration
          </Button>
          <Button size="sm" variant="soft" loading={saving} disabled={!dirty || duplicate || !rows.length} onPress={save}>
            Save durations
          </Button>
        </View>
      ) : null}
    </Card>
  );
}

function ShiftRules({ settings, onSaved }) {
  const { readOnly, save, saving } = useLibrarySettings();
  const [values, setValues] = useState(settings);
  useEffect(() => setValues(settings), [settings]);
  const dirty = JSON.stringify(values) !== JSON.stringify(settings);
  return (
    <Card title="Shift rules">
      {readOnly ? <Banner tone="info" message="Only the library owner can change these." /> : null}
      <Toggle label="Allow combined shifts" description="Students may book several non-overlapping shifts in one membership." value={values.allowMultipleShifts} onValueChange={(v) => setValues((s) => ({ ...s, allowMultipleShifts: v }))} disabled={readOnly} />
      <Toggle label="Enforce shift timings at entry" description="Check-in only during the student's shift." value={values.enforceShiftTimings} onValueChange={(v) => setValues((s) => ({ ...s, enforceShiftTimings: v }))} disabled={readOnly} />
      <TextField label="Early entry grace (minutes)" value={String(values.shiftEntryGraceMinutes ?? '')} onChangeText={(v) => setValues((s) => ({ ...s, shiftEntryGraceMinutes: v.replace(/\D/g, '') }))} keyboardType="number-pad" editable={!readOnly && values.enforceShiftTimings} />
      {!readOnly ? (
        <Button
          size="sm"
          variant="soft"
          loading={saving}
          disabled={!dirty}
          onPress={async () => {
            if (await save({ settings: { allowMultipleShifts: values.allowMultipleShifts, enforceShiftTimings: values.enforceShiftTimings, shiftEntryGraceMinutes: Math.min(120, Number(values.shiftEntryGraceMinutes) || 0) } })) onSaved();
          }}
        >
          Save rules
        </Button>
      ) : null}
    </Card>
  );
}

function ShiftsTab({ list }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(undefined);
  const [students, setStudents] = useState(null);
  const [seats, setSeats] = useState(null);
  const body = list.data;
  const shifts = body?.shifts || [];

  const toggle = async (s) => {
    const activating = s.status !== 'active';
    const ok = await confirm({
      title: `${activating ? 'Activate' : 'Deactivate'} ${s.name}?`,
      message: activating ? 'Students will be able to enroll in this shift again.' : 'Students can no longer enroll or move into this shift. Current students keep their bookings until expiry.',
      confirmLabel: activating ? 'Activate' : 'Deactivate',
      tone: activating ? 'primary' : 'danger',
    });
    if (!ok) return;
    try {
      const { data } = await api.patch(`/shifts/${s._id}/status`, { status: activating ? 'active' : 'inactive' });
      toast.success(data.message);
      list.refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };
  const remove = async (s) => {
    if (!(await confirm({ title: `Delete ${s.name}?`, message: 'This cannot be undone. Only shifts no student has used can be deleted.', confirmLabel: 'Delete', tone: 'danger' }))) return;
    try {
      const { data } = await api.delete(`/shifts/${s._id}`);
      toast.success(data.message);
      list.refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <>
      <Button icon={PlusIcon} onPress={() => setEditing(null)}>
        New shift
      </Button>
      {!shifts.length ? (
        <EmptyState icon={CalendarClockIcon} title="No shifts yet" message="Create shifts like Morning (06:00 - 12:00) or Evening (16:00 - 22:00). Until then memberships cover the whole day." />
      ) : (
        shifts.map((s) => (
          <Card key={s._id} title={s.name} subtitle={shiftTime(s)} action={<StatusBadge status={s.status} />}>
            <View style={styles.badges}>
              <Badge tone="blue">{`${formatCurrency(s.price)} / month`}</Badge>
              <Badge tone={s.capacityLeft > 0 ? 'green' : 'red'}>{`${s.enrolled}/${s.capacity} enrolled`}</Badge>
              {s.seatsTotal ? <Badge>{`${s.seatsAvailable}/${s.seatsTotal} seats free`}</Badge> : null}
            </View>
            <AppText variant="tiny" style={styles.gapTop}>
              {s.members.active} active · {s.members.upcoming} upcoming · {s.members.pending} pending{s.members.suspended ? ` · ${s.members.suspended} suspended` : ''} · {s.today.present} visited today
            </AppText>
            <View style={styles.actions}>
              <Button size="sm" variant="soft" icon={UsersIcon} onPress={() => setStudents(s)}>
                Students
              </Button>
              <Button size="sm" variant="secondary" icon={ArmchairIcon} onPress={() => setSeats(s)}>
                Seats
              </Button>
              <Button size="sm" variant="ghost" icon={PencilIcon} onPress={() => setEditing(s)}>
                Edit
              </Button>
              <Button size="sm" variant="ghost" onPress={() => toggle(s)}>
                {s.status === 'active' ? 'Deactivate' : 'Activate'}
              </Button>
              <Button size="sm" variant="danger-outline" onPress={() => remove(s)}>
                Delete
              </Button>
            </View>
          </Card>
        ))
      )}
      {body?.durations ? <Durations durations={body.durations} shifts={body.shifts} onSaved={list.refetch} /> : null}
      {body?.settings ? <ShiftRules settings={body.settings} onSaved={list.refetch} /> : null}
      <ShiftSheet visible={editing !== undefined} shift={editing} onClose={() => setEditing(undefined)} onSaved={list.refetch} />
      <StudentsSheet shift={students} onClose={() => setStudents(null)} />
      <SeatsSheet shift={seats} onClose={() => setSeats(null)} />
    </>
  );
}

// ---------------------------------------------------------------- attendance

function AttendanceTab({ shifts }) {
  const toast = useToast();
  const [shift, setShift] = useState('');
  const [query, setQuery] = useState('');
  const search = useDebounce(query.trim(), 350);
  const [busy, setBusy] = useState(null);
  const date = todayKey();
  const params = useMemo(() => ({ date, shift: shift || undefined, search: search || undefined }), [date, shift, search]);
  const { data: attendance, loading, error, refetch } = useFetch('/attendance/shifts', params);
  const data = attendance?.shifts;

  const mark = async (action, row, shiftId) => {
    setBusy(`${row.student._id}:${shiftId}`);
    try {
      const { data: res } = await api.post(`/attendance/${action}`, { studentId: row.student._id, ...(action === 'check-in' ? { shiftId } : {}) });
      toast.success(res.message);
      refetch();
    } catch (err) {
      toast.error(`${scanErrorTitle(getErrorCode(err))}: ${getErrorMessage(err)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <TextField value={query} onChangeText={setQuery} placeholder="Name, membership ID or mobile" icon={SearchIcon} autoCorrect={false} accessibilityLabel="Search students" />
      <Chips options={[{ value: '', label: 'All shifts' }, ...shifts.map((s) => ({ value: s._id, label: s.name }))]} value={shift} onChange={setShift} />
      <ExportButtons url="/attendance/shifts" params={params} filename={`shift-attendance-${date}`} />
      <AppText variant="tiny">Today, {formatDate(new Date())}. QR scans are recorded against the student&apos;s current shift automatically.</AppText>
      {loading && !data ? (
        <Loading />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : !data?.length ? (
        <EmptyState icon={CalendarClockIcon} title="No shifts" />
      ) : (
        data.map((g) => (
          <Card key={g.shift._id} title={`${g.shift.name} · ${g.shift.timeText}`} subtitle={`${g.present}/${g.enrolled} present · ${g.inside} inside · ${g.absent} absent`} flush>
            {!g.rows.length ? (
              <AppText variant="small" style={styles.padded}>
                {search ? 'No matching students.' : 'No students enrolled.'}
              </AppText>
            ) : (
              g.rows.map((r, i) => (
                <View key={String(r.student._id)} style={[styles.attRow, i > 0 && styles.divided]}>
                  <Avatar uri={r.student.avatar} name={r.student.name} size={36} />
                  <View style={styles.flex}>
                    <AppText variant="subheading" numberOfLines={1}>
                      {r.student.name || 'Unknown'}
                    </AppText>
                    <AppText variant="tiny">
                      {r.seatNumber ? `Seat ${r.seatNumber}` : 'No seat'}
                      {r.checkIn ? ` · in ${formatTime(r.checkIn)}` : ''}
                      {r.checkOut && r.status !== 'present' ? ` · out ${formatTime(r.checkOut)}` : ''}
                      {r.durationMinutes ? ` · ${formatMinutes(r.durationMinutes)}` : ''}
                      {r.notEnrolled ? ' · not enrolled' : ''}
                    </AppText>
                    <StatusBadge status={r.status} />
                  </View>
                  {r.status === 'present' ? (
                    <Button size="sm" variant="secondary" icon={LogOutIcon} loading={busy === `${r.student._id}:${g.shift._id}`} onPress={() => mark('check-out', r, g.shift._id)}>
                      Out
                    </Button>
                  ) : !r.notEnrolled && r.membershipStatus === 'active' ? (
                    <Button size="sm" icon={LogInIcon} loading={busy === `${r.student._id}:${g.shift._id}`} onPress={() => mark('check-in', r, g.shift._id)}>
                      In
                    </Button>
                  ) : null}
                </View>
              ))
            )}
          </Card>
        ))
      )}
    </>
  );
}

// ---------------------------------------------------------------- requests

function ApproveSheet({ request, onClose, onDone }) {
  const toast = useToast();
  const [seatId, setSeatId] = useState();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setSeatId(request?.preferredSeat ? String(request.preferredSeat) : undefined);
    setNote('');
  }, [request]);
  const approve = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/shifts/requests/${request._id}/approve`, { ...(seatId ? { seatId } : {}), ...(note.trim() ? { note: note.trim() } : {}) });
      toast.success(data.message);
      onDone();
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      visible={Boolean(request)}
      onClose={onClose}
      title="Approve shift change"
      subtitle={request ? `${request.student?.name}: ${request.fromShiftName || 'No shift'} → ${request.toShiftName}` : undefined}
      footer={
        <Button variant="success" onPress={approve} loading={busy}>
          Approve
        </Button>
      }
    >
      {request?.availability && !request.availability.isAvailable ? <Banner tone="warning" message={`The ${request.toShiftName} shift looks full for this period. Approval will fail unless a place frees up.`} /> : null}
      {request ? <ShiftSeatField shift={{ name: request.toShiftName }} url={`/shifts/${request.toShift}/seats`} params={{ membershipId: request.membership?._id }} value={seatId} onChange={setSeatId} /> : null}
      <TextField label="Note to student (optional)" value={note} onChangeText={setNote} multiline maxLength={300} />
      <AppText variant="tiny">The old shift seat is released and the new booking runs until the membership ends.</AppText>
    </Sheet>
  );
}

function RequestsTab({ onChanged }) {
  const toast = useToast();
  const [status, setStatus] = useState('pending');
  const { data, loading, error, refetch } = useFetch('/shifts/requests', { status, limit: 50 });
  const [approving, setApproving] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const done = () => {
    refetch();
    onChanged();
  };
  const reject = async (reason) => {
    try {
      const { data: res } = await api.post(`/shifts/requests/${rejecting._id}/reject`, { reason });
      toast.success(res.message);
      setRejecting(null);
      done();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };
  return (
    <>
      <Chips
        options={[
          { value: 'pending', label: 'Pending' },
          { value: 'approved', label: 'Approved' },
          { value: 'rejected', label: 'Rejected' },
          { value: 'all', label: 'All' },
        ]}
        value={status}
        onChange={setStatus}
      />
      {loading && !data ? (
        <Loading />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : !data?.length ? (
        <EmptyState icon={ClockIcon} title="No shift change requests" />
      ) : (
        data.map((r) => (
          <Card key={r._id} title={r.student?.name} subtitle={`${r.fromShiftName || 'No shift'} → ${r.toShiftName}${r.toShiftTime ? ` (${r.toShiftTime})` : ''}`} action={<StatusBadge status={r.status} />}>
            <AppText variant="small">{r.reason}</AppText>
            <AppText variant="tiny" style={styles.gapTop}>
              Requested {formatDateTime(r.createdAt)}
              {r.assignedSeatNumber ? ` · seat ${r.assignedSeatNumber}` : ''}
              {r.reviewNote ? ` · ${r.reviewNote}` : ''}
            </AppText>
            {r.status === 'pending' ? (
              <>
                {r.availability ? <Badge tone={r.availability.isAvailable ? 'green' : 'red'} style={styles.gapTop}>{r.availability.isAvailable ? `${r.availability.capacityLeft} place(s) left` : 'Shift full'}</Badge> : null}
                <View style={styles.actions}>
                  <Button size="sm" variant="success" onPress={() => setApproving(r)} style={styles.flex}>
                    Approve
                  </Button>
                  <Button size="sm" variant="danger-outline" onPress={() => setRejecting(r)} style={styles.flex}>
                    Reject
                  </Button>
                </View>
              </>
            ) : null}
          </Card>
        ))
      )}
      <ApproveSheet request={approving} onClose={() => setApproving(null)} onDone={done} />
      <ReasonSheet visible={Boolean(rejecting)} title="Reject this request?" message={rejecting ? `${rejecting.student?.name} stays in their current shift.` : ''} label="Reason (sent to the student)" confirmLabel="Reject" onConfirm={reject} onClose={() => setRejecting(null)} />
    </>
  );
}

// ---------------------------------------------------------------- analytics

const RANGES = [
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: 'month', label: 'This month' },
];
const STATUS_FILTER = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'pending', label: 'Pending' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'expired', label: 'Expired' },
];

function StatsTab({ shifts }) {
  const [preset, setPreset] = useState('month');
  const [shift, setShift] = useState('');
  const [status, setStatus] = useState('all');
  const range = useMemo(() => rangeFor(preset), [preset]);
  const { data, loading, error, refetch } = useFetch('/shifts/stats', { from: range.from, to: range.to, shift: shift || undefined, status });
  const t = data?.totals;
  const rows = data?.shifts || [];
  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorState message={error} onRetry={refetch} />;
  return (
    <>
      <Segmented options={RANGES} value={preset} onChange={setPreset} />
      <Chips options={[{ value: '', label: 'All shifts' }, ...shifts.map((s) => ({ value: s._id, label: s.name }))]} value={shift} onChange={setShift} />
      <Chips options={STATUS_FILTER} value={status} onChange={setStatus} />
      <StatGrid>
        <Stat label="Students in shifts" value={String(t.enrolledStudents)} hint={`${t.activeMemberships} active memberships`} tone="violet" />
        <Stat label="Shifts" value={`${t.activeShifts}/${t.shifts}`} hint="active / total" />
        <Stat label="Seats booked" value={String(t.occupiedSeats)} hint={`${t.availableSeats} free across shifts`} tone="amber" />
        <Stat label="Shift revenue" value={formatCurrency(t.revenue)} hint={`${t.todayAttendance} visits today · ${t.pendingRequests} requests`} tone="green" />
      </StatGrid>
      <Card title={status === 'all' ? 'Students per shift' : `Students per shift (${status})`}>
        <BarChart data={rows.map((s) => ({ label: s.name, value: status === 'all' ? s.enrolledStudents : s.matching }))} />
      </Card>
      <Card title="Revenue per shift" subtitle={`${formatDate(range.from)} - ${formatDate(range.to)}`}>
        <BarChart data={rows.map((s) => ({ label: s.name, value: s.revenue }))} formatValue={(v) => formatCurrency(v)} />
      </Card>
      <Card title="Capacity used (%)">
        <BarChart data={rows.map((s) => ({ label: s.name, value: s.utilization }))} formatValue={(v) => `${v}%`} />
      </Card>
      {rows.map((s) => (
        <Card key={s._id} title={s.name} subtitle={s.timeText} action={<StatusBadge status={s.status} />}>
          <AppText variant="small">
            {s.enrolledStudents} students · {s.enrolled}/{s.capacity} capacity · {s.seatsBooked} seats booked · {s.todayPresent} present today
          </AppText>
          <AppText variant="tiny">
            Active {s.memberships.active} · upcoming {s.memberships.upcoming} · pending {s.memberships.pending} · suspended {s.memberships.suspended} · expired {s.memberships.expired} · revenue {formatCurrency(s.revenue)}
          </AppText>
        </Card>
      ))}
    </>
  );
}

// ---------------------------------------------------------------- screens

/** Bottom "Attendance" tab: only the shift-wise attendance view of this page. */
const ATTENDANCE_VIEWS = [
  { value: 'shifts', label: 'Shift-wise' },
  { value: 'fingerprint', label: 'Fingerprint' },
];

export function ShiftAttendanceScreen() {
  const params = useLocalSearchParams();
  const [view, setView] = useState(params.view === 'fingerprint' ? 'fingerprint' : 'shifts');
  const list = useFetch('/shifts', null, { refetchOnFocus: true });
  const shifts = list.data?.shifts || [];
  if (list.loading && !list.data) return <Loading />;
  if (list.error && !list.data) return <ErrorState message={list.error} onRetry={list.refresh} />;
  return (
    <Screen onRefresh={list.refresh} refreshing={list.refreshing} keyboard>
      <Segmented options={ATTENDANCE_VIEWS} value={view} onChange={setView} />
      {view === 'fingerprint' ? <FingerprintPanel /> : <AttendanceTab shifts={shifts} />}
    </Screen>
  );
}

export default function ShiftManagement() {
  const params = useLocalSearchParams();
  const [tab, setTab] = useState(TABS.some((t) => t.value === params.tab) ? params.tab : 'shifts');
  const list = useFetch('/shifts', null, { refetchOnFocus: true });
  const shifts = list.data?.shifts || [];
  const pending = list.data?.pendingRequests || 0;

  if (list.loading && !list.data) return <Loading />;
  if (list.error && !list.data) return <ErrorState message={list.error} onRetry={list.refresh} />;

  return (
    <Screen onRefresh={list.refresh} refreshing={list.refreshing} keyboard>
      <Segmented options={TABS.map((t) => (t.value === 'requests' && pending ? { ...t, label: `Requests (${pending})` } : t))} value={tab} onChange={setTab} />
      {tab === 'shifts' ? <ShiftsTab list={list} /> : null}
      {tab === 'requests' ? <RequestsTab onChanged={list.refetch} /> : null}
      {tab === 'stats' ? <StatsTab shifts={shifts} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  durationRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  discount: { width: 96 },
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', gap: 10 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  gapTop: { marginTop: 8 },
  padded: { padding: 16 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  studentRow: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.divider },
  seatGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  attRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10 },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
});
