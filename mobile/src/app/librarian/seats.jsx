import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import api, { getErrorMessage, getFieldErrors } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useConfirm } from '../../context/ConfirmContext';
import { useToast } from '../../context/ToastContext';
import { useDebounce, useFetch } from '../../hooks/useFetch';
import { formatDate, formatTime } from '../../lib/format';
import { colors, radius, seatColors } from '../../theme';
import { ArmchairIcon, PencilIcon, PlusIcon, SearchIcon, Trash2Icon, UserPlusIcon, WrenchIcon } from '../../components/icons';
import { SeatSummaryBar } from '../../components/SeatSummaryBar';
import { ShiftFreeSeats } from '../../components/ShiftFreeSeats';
import { AppText, Avatar, Banner, Button, Card, Chips, EmptyState, ErrorState, KeyValue, Loading, Screen, Segmented, Sheet, StatusBadge, TextField } from '../../components/ui';

const STATUS_LABEL = { occupied: 'Occupied', reserved: 'Reserved', available: 'Available', maintenance: 'Maintenance' };
const STATUS_FILTERS = [
  { value: '', label: 'All' },
  { value: 'available', label: 'Available' },
  { value: 'occupied', label: 'Occupied' },
  { value: 'reserved', label: 'Reserved' },
  { value: 'maintenance', label: 'Maintenance' },
];

function SeatTile({ seat, onPress }) {
  const person = seat.currentOccupant?.name || seat.reservedFor?.name;
  const color = seatColors[seat.status] || seatColors.available;
  return (
    <Pressable
      onPress={() => onPress(seat)}
      accessibilityRole="button"
      accessibilityLabel={`Seat ${seat.number}, ${STATUS_LABEL[seat.status] || seat.status}${person ? `, ${person}` : ''}`}
      style={({ pressed }) => [styles.tile, { borderColor: color }, pressed && styles.pressed]}
    >
      <AppText weight="700" color={colors.ink} numberOfLines={1}>
        {seat.number}
      </AppText>
      <AppText variant="tiny" numberOfLines={1}>
        {STATUS_LABEL[seat.status] || seat.status}
      </AppText>
      {person ? (
        <AppText variant="tiny" numberOfLines={1}>
          {person}
        </AppText>
      ) : null}
    </Pressable>
  );
}

function AddSeatsSheet({ visible, onClose, onDone, floors, rooms }) {
  const toast = useToast();
  const [form, setForm] = useState({});
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (visible) {
      setErrors({});
      setForm({ mode: 'bulk', number: '', prefix: 'A', start: '1', count: '20', floor: floors[0] || 'Ground Floor', room: rooms[0] || 'Main Hall', notes: '' });
    }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const count = Number(form.count);
  const preview = form.mode === 'bulk' && count > 0 ? `${form.prefix}${form.start} … ${form.prefix}${Number(form.start) + count - 1}` : '';
  const submit = async () => {
    setBusy(true);
    try {
      const body =
        form.mode === 'bulk'
          ? { mode: 'bulk', prefix: form.prefix, start: Number(form.start), count, floor: form.floor, room: form.room }
          : { mode: 'single', number: form.number, floor: form.floor, room: form.room, notes: form.notes || undefined };
      const { data } = await api.post('/seats', body);
      toast.success(data.message);
      onDone();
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
      title="Add seats"
      footer={
        <Button onPress={submit} loading={busy}>
          Add seats
        </Button>
      }
    >
      <Segmented
        options={[
          { value: 'bulk', label: 'Several seats' },
          { value: 'single', label: 'One seat' },
        ]}
        value={form.mode}
        onChange={set('mode')}
      />
      {form.mode === 'bulk' ? (
        <>
          <View style={styles.three}>
            <TextField label="Prefix" value={form.prefix} onChangeText={set('prefix')} maxLength={10} error={errors.prefix} style={styles.flex} autoCapitalize="characters" />
            <TextField label="Start no." value={form.start} onChangeText={set('start')} keyboardType="number-pad" error={errors.start} style={styles.flex} />
            <TextField label="How many" value={form.count} onChangeText={set('count')} keyboardType="number-pad" error={errors.count} style={styles.flex} />
          </View>
          {preview ? <AppText variant="tiny">Creates seats {preview}. Existing numbers are skipped.</AppText> : null}
        </>
      ) : (
        <TextField label="Seat number" required value={form.number} onChangeText={set('number')} error={errors.number} maxLength={20} placeholder="e.g. A25" autoCapitalize="characters" />
      )}
      <TextField label="Floor" value={form.floor} onChangeText={set('floor')} error={errors.floor} maxLength={40} />
      {floors.length ? <Chips options={floors.map((f) => ({ value: f, label: f }))} value={form.floor} onChange={set('floor')} /> : null}
      <TextField label="Room / section" value={form.room} onChangeText={set('room')} error={errors.room} maxLength={40} />
      {rooms.length ? <Chips options={rooms.map((r) => ({ value: r, label: r }))} value={form.room} onChange={set('room')} /> : null}
      {form.mode === 'single' ? <TextField label="Notes (optional)" value={form.notes} onChangeText={set('notes')} multiline maxLength={200} /> : null}
    </Sheet>
  );
}

function EditSeatSheet({ seat, onClose, onDone }) {
  const toast = useToast();
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (seat) setForm({ number: seat.number, floor: seat.floor, room: seat.room, notes: seat.notes || '' });
  }, [seat]);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const submit = async () => {
    setBusy(true);
    try {
      const { data } = await api.put(`/seats/${seat._id}`, form);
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
      visible={Boolean(seat)}
      onClose={onClose}
      title={`Edit seat ${seat?.number || ''}`}
      footer={
        <Button onPress={submit} loading={busy}>
          Save
        </Button>
      }
    >
      <TextField label="Seat number" required value={form.number} onChangeText={set('number')} maxLength={20} />
      <TextField label="Floor" value={form.floor} onChangeText={set('floor')} maxLength={40} />
      <TextField label="Room / section" value={form.room} onChangeText={set('room')} maxLength={40} />
      <TextField label="Notes" value={form.notes} onChangeText={set('notes')} multiline maxLength={200} />
    </Sheet>
  );
}

function AssignSeatSheet({ seat, onClose, onDone }) {
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [student, setStudent] = useState(null);
  const [mode, setMode] = useState('occupy');
  const [busy, setBusy] = useState(false);
  const q = useDebounce(query.trim(), 300);
  const { data: results, loading } = useFetch(seat && !student ? '/students/search' : null, { q });
  useEffect(() => {
    if (seat) {
      setStudent(null);
      setQuery('');
      setMode('occupy');
    }
  }, [seat]);
  const submit = async () => {
    setBusy(true);
    try {
      const { data } = await api.post('/seats/assign', { seatId: seat._id, studentId: student._id, mode });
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
      visible={Boolean(seat)}
      onClose={onClose}
      title={`Assign seat ${seat?.number || ''}`}
      footer={
        <Button onPress={submit} loading={busy} disabled={!student}>
          Assign seat
        </Button>
      }
    >
      <Segmented
        options={[
          { value: 'occupy', label: 'This visit' },
          { value: 'reserve', label: 'Fixed seat' },
        ]}
        value={mode}
        onChange={setMode}
      />
      <AppText variant="tiny">
        {mode === 'occupy' ? 'Moves a checked-in student to this seat. Their previous seat (if any) is freed.' : 'Keeps this seat for the student until their membership ends. Others cannot take it.'}
      </AppText>
      {student ? (
        <View style={styles.pickRow}>
          <Avatar uri={student.avatar} name={student.name} size={40} />
          <View style={styles.flex}>
            <AppText variant="subheading">{student.name}</AppText>
            <AppText variant="small">
              #{student.memberNo} · {student.mobile}
            </AppText>
          </View>
          <Button size="sm" variant="ghost" onPress={() => setStudent(null)}>
            Change
          </Button>
        </View>
      ) : (
        <>
          <TextField value={query} onChangeText={setQuery} placeholder="Name, member no. or mobile" icon={SearchIcon} autoCorrect={false} accessibilityLabel="Search students" />
          {loading && !results ? <ActivityIndicator color={colors.primary} /> : null}
          {results?.length === 0 ? <AppText variant="small">No active students match.</AppText> : null}
          {(results || []).map((s) => (
            <Pressable key={s._id} onPress={() => setStudent(s)} accessibilityRole="button" style={({ pressed }) => [styles.pickRow, pressed && styles.pressed]}>
              <Avatar uri={s.avatar} name={s.name} size={36} />
              <View style={styles.flex}>
                <AppText variant="subheading" numberOfLines={1}>
                  {s.name}
                </AppText>
                <AppText variant="small" numberOfLines={1}>
                  #{s.memberNo} · {s.mobile}
                </AppText>
              </View>
              <StatusBadge status={s.isPresent ? 'in' : s.membership?.status || 'none'} />
            </Pressable>
          ))}
        </>
      )}
    </Sheet>
  );
}

function SeatSheet({ seat, onClose, onAction, onEdit, onAssign, busy }) {
  const confirm = useConfirm();
  if (!seat) return null;
  const s = seat;
  const release = async () => {
    const ok = await confirm({
      title: `Release seat ${s.number}?`,
      message: s.currentOccupant ? 'The student stays checked in but without a seat. A fixed reservation (if any) is also removed.' : 'The fixed-seat reservation is removed and the seat becomes available.',
      confirmLabel: 'Release',
    });
    if (ok) onAction(() => api.post('/seats/release', { seatId: s._id, type: 'all' }));
  };
  const remove = async () => {
    const ok = await confirm({ title: `Delete seat ${s.number}?`, message: 'Past attendance keeps the seat number for history.', confirmLabel: 'Delete seat', tone: 'danger' });
    if (ok) onAction(() => api.delete(`/seats/${s._id}`), true);
  };
  return (
    <Sheet visible onClose={onClose} title={`Seat ${s.number}`} subtitle={`${s.floor} / ${s.room}`}>
      <KeyValue
        items={[
          { label: 'Status', value: <StatusBadge status={s.status} /> },
          s.currentOccupant ? { label: 'Occupied by', value: `${s.currentOccupant.name} (#${s.currentOccupant.memberNo}) since ${formatTime(s.occupiedSince)}` } : null,
          s.reservedFor ? { label: 'Reserved for', value: `${s.reservedFor.name} (#${s.reservedFor.memberNo}) until ${formatDate(s.reservedUntil)}` } : null,
          s.notes ? { label: 'Notes', value: s.notes } : null,
        ]}
      />
      {s.status === 'available' ? (
        <Button icon={UserPlusIcon} onPress={onAssign}>
          Assign to student
        </Button>
      ) : null}
      {s.currentOccupant || s.reservedFor ? (
        <Button variant="secondary" onPress={release} loading={busy}>
          Release seat
        </Button>
      ) : null}
      {s.status === 'available' ? (
        <Button variant="secondary" icon={WrenchIcon} loading={busy} onPress={() => onAction(() => api.put(`/seats/${s._id}`, { status: 'maintenance' }))}>
          Mark under maintenance
        </Button>
      ) : null}
      {s.status === 'maintenance' ? (
        <Button variant="success" loading={busy} onPress={() => onAction(() => api.put(`/seats/${s._id}`, { status: 'available' }))}>
          Mark available
        </Button>
      ) : null}
      <View style={styles.two}>
        <Button variant="secondary" icon={PencilIcon} onPress={onEdit} style={styles.flex}>
          Edit
        </Button>
        <Button variant="danger-outline" icon={Trash2Icon} disabled={['occupied', 'reserved'].includes(s.status)} onPress={remove} style={styles.flex}>
          Delete
        </Button>
      </View>
    </Sheet>
  );
}

/** Seat layout, availability and assignments (same features as the web Seats page). */
export default function Seats() {
  const toast = useToast();
  const { library } = useAuth();
  const [status, setStatus] = useState('');
  const [floor, setFloor] = useState('');
  const { data, loading, error, refresh, refreshing, refetch } = useFetch('/seats', { status: status || undefined, floor: floor || undefined }, { refetchOnFocus: true });
  const [selectedId, setSelectedId] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);

  const seats = data?.seats || [];
  const selected = seats.find((s) => s._id === selectedId) || null;
  const groups = useMemo(() => {
    const out = [];
    const index = new Map();
    for (const seat of seats) {
      const key = `${seat.floor}|${seat.room}`;
      if (!index.has(key)) {
        index.set(key, { key, floor: seat.floor, room: seat.room, seats: [] });
        out.push(index.get(key));
      }
      index.get(key).seats.push(seat);
    }
    return out;
  }, [seats]);

  const action = async (fn, closeAfter = false) => {
    setBusy(true);
    try {
      const { data: res } = await fn();
      toast.success(res.message);
      if (closeAfter) setSelectedId(null);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorState message={error} onRetry={refresh} />;

  const filtered = Boolean(status || floor);
  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <Card title="Occupancy now">
        <SeatSummaryBar summary={data?.summary} />
      </Card>
      <ShiftFreeSeats />
      {data?.summary?.total > 0 && data.summary.available === 0 ? <Banner tone="warning" message="All seats are taken or unavailable right now." /> : null}
      <Button icon={PlusIcon} onPress={() => setDialog('add')}>
        Add seats
      </Button>
      <Chips options={STATUS_FILTERS} value={status} onChange={setStatus} />
      {(data?.floors || []).length > 1 ? <Chips options={[{ value: '', label: 'All floors' }, ...data.floors.map((f) => ({ value: f, label: f }))]} value={floor} onChange={setFloor} /> : null}
      {groups.length ? (
        groups.map((g) => (
          <Card key={g.key} title={`${g.floor} / ${g.room}`} subtitle={`${g.seats.filter((s) => s.status === 'available').length} of ${g.seats.length} available`}>
            <View style={styles.grid}>
              {g.seats.map((seat) => (
                <SeatTile key={seat._id} seat={seat} onPress={(s) => setSelectedId(s._id)} />
              ))}
            </View>
          </Card>
        ))
      ) : (
        <EmptyState icon={ArmchairIcon} title={filtered ? 'No seats match these filters' : 'No seats yet'} message="Add numbered seats floor by floor and room by room." />
      )}
      <Card title="Seating rules">
        <AppText variant="small">
          Default for new plans: <AppText variant="small" weight="600" color={colors.ink}>{library?.settings?.defaultSeatType === 'fixed' ? 'Fixed seats' : 'Flexible seats'}</AppText>
        </AppText>
        <AppText variant="small">
          Auto-allocate a free seat at check-in: <AppText variant="small" weight="600" color={colors.ink}>{library?.settings?.autoAllocateSeat === false ? 'Off' : 'On'}</AppText>
        </AppText>
        <Button variant="ghost" size="sm" onPress={() => router.push({ pathname: '/librarian/rules', params: { section: 'seating' } })} style={styles.left}>
          Change seating settings
        </Button>
      </Card>

      <SeatSheet seat={dialog ? null : selected} onClose={() => setSelectedId(null)} onAction={action} busy={busy} onEdit={() => setDialog('edit')} onAssign={() => setDialog('assign')} />
      <AddSeatsSheet visible={dialog === 'add'} onClose={() => setDialog(null)} onDone={refetch} floors={data?.floors || []} rooms={data?.rooms || []} />
      <EditSeatSheet seat={dialog === 'edit' ? selected : null} onClose={() => setDialog(null)} onDone={refetch} />
      <AssignSeatSheet seat={dialog === 'assign' ? selected : null} onClose={() => setDialog(null)} onDone={refetch} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { width: '23%', minWidth: 70, flexGrow: 1, maxWidth: '25%', borderWidth: 2, borderRadius: radius.md, paddingHorizontal: 8, paddingVertical: 6, backgroundColor: colors.surface, gap: 1 },
  pressed: { opacity: 0.7 },
  three: { flexDirection: 'row', gap: 8 },
  two: { flexDirection: 'row', gap: 8 },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  left: { alignSelf: 'flex-start', marginTop: 6 },
});
