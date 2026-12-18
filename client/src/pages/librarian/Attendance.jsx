import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, LogIn, LogOut, RefreshCw, TriangleAlert, UserCheck, XCircle } from 'lucide-react';
import api, { getErrorCode, getErrorMessage } from '../../services/api.js';
import { useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import QrScanner from '../../components/QrScanner.jsx';
import StudentPicker from '../../components/StudentPicker.jsx';
import FingerprintPanel from '../../components/FingerprintPanel.jsx';
import { Avatar, Badge, Button, Card, DataTable, EmptyState, ExportButtons, PageHeader, Pagination, Select, StatusBadge, Tabs } from '../../components/ui/index.js';
import { formatDayKey, formatMinutes, formatTime, todayKey } from '../../utils/format.js';

const METHOD_LABELS = { qr: 'QR', manual: 'Manual', fingerprint: 'Fingerprint', system: 'Auto' };
const AUTO_REASON = { shift_end: 'shift ended', plan_hours_end: 'plan hours ended', max_session: 'session too long' };
/** "QR", "Fingerprint" ... for the check-in, plus how the check-out happened when it differs. */
function attendanceSource(a) {
  const inVia = METHOD_LABELS[a.method] || 'Manual';
  if (a.status !== 'out' || !a.checkOutMethod || a.checkOutMethod === a.method) return inVia;
  return `${inVia} / out: ${METHOD_LABELS[a.checkOutMethod] || a.checkOutMethod}`;
}
const autoNote = (a) => (a.autoClosed || a.checkOutMethod === 'system' ? ` (auto${a.autoCheckoutReason ? `: ${AUTO_REASON[a.autoCheckoutReason] || a.autoCheckoutReason}` : ''})` : '');

const MODES = [
  { key: 'auto', label: 'Auto' },
  { key: 'check-in', label: 'Check-in only' },
  { key: 'check-out', label: 'Check-out only' },
];

function ScanResult({ result }) {
  if (!result) {
    return <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-sm text-slate-500">Scan results appear here.</p>;
  }
  if (result.error) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4" role="alert">
        <XCircle className="mt-0.5 size-5 shrink-0 text-danger" />
        <div>
          <p className="font-medium text-red-900">{result.code === 'DUPLICATE_SCAN' ? 'Already recorded' : result.code === 'CARD_INVALID' ? 'ID card not valid - entry not recorded' : 'Entry not recorded'}</p>
          <p className="text-sm text-red-800">{result.error}</p>
        </div>
      </div>
    );
  }
  const d = result.data;
  const isIn = d.action === 'check-in';
  return (
    <div className={`rounded-lg border p-4 ${isIn ? 'border-green-200 bg-green-50' : 'border-blue-200 bg-blue-50'}`} role="status">
      <div className="flex items-center gap-3">
        <Avatar src={d.student.avatar} name={d.student.name} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-slate-900">{d.student.name}</p>
          <p className="text-xs text-slate-600">Member no. {d.student.memberNo}</p>
        </div>
        <Badge tone={isIn ? 'green' : 'blue'} dot>
          {isIn ? 'Checked in' : 'Checked out'}
        </Badge>
      </div>
      <p className="mt-3 flex items-center gap-2 text-sm text-slate-700">
        <CheckCircle2 className={`size-4 ${isIn ? 'text-success' : 'text-primary'}`} />
        {result.message}
      </p>
      {d.seat?.number && isIn && <p className="mt-1 text-sm font-medium text-slate-900">Seat {d.seat.number}{d.seat.room ? ` · ${d.seat.floor} / ${d.seat.room}` : ''}</p>}
      {d.warning && (
        <p className="mt-2 flex items-center gap-2 text-sm text-amber-800">
          <TriangleAlert className="size-4" /> {d.warning}
        </p>
      )}
    </div>
  );
}

function LiveDuration({ since }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  return <span className="tabular">{formatMinutes((Date.now() - new Date(since)) / 60000)}</span>;
}

export default function AttendanceDesk() {
  const toast = useToast();
  const [mode, setMode] = useState('auto');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [student, setStudent] = useState(null);
  const [seatId, setSeatId] = useState('');
  const [tab, setTab] = useState('present');
  // Sidebar "Inside" opens this page with ?view=inside: show the "Currently inside" list.
  const [params] = useSearchParams();
  const insideRef = useRef(null);
  const view = params.get('view');
  useEffect(() => {
    if (view !== 'inside' && view !== 'fingerprint') return;
    setTab(view === 'inside' ? 'present' : 'fingerprint');
    insideRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [view]);
  const [logDate, setLogDate] = useState(todayKey());
  const [page, setPage] = useState(1);
  const busyRef = useRef(false);

  const present = useFetch('/attendance/present');
  const seats = useFetch('/seats', { status: 'available' });
  const log = useFetch(tab === 'log' ? '/attendance' : null, { date: logDate, page, limit: 25 });
  const refreshAll = useCallback(() => {
    present.refetch();
    seats.refetch();
    if (tab === 'log') log.refetch();
  }, [present, seats, log, tab]);

  useEffect(() => {
    const t = setInterval(() => present.refetch(), 60_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleScan = async (qrData) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const { data } = await api.post('/attendance/scan-qr', { qrData, action: mode });
      setResult({ data: data.data, message: data.message });
      if (navigator.vibrate) navigator.vibrate(80);
      refreshAll();
    } catch (err) {
      setResult({ error: getErrorMessage(err), code: getErrorCode(err) });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const manual = async (action, target = student) => {
    setBusy(true);
    try {
      const { data } = await api.post(`/attendance/${action}`, { studentId: target._id, seatId: action === 'check-in' && seatId ? seatId : undefined });
      setResult({ data: data.data, message: data.message });
      toast.success(data.message);
      if (target === student) {
        setStudent(null);
        setSeatId('');
      }
      refreshAll();
    } catch (err) {
      toast.error(getErrorMessage(err));
      setResult({ error: getErrorMessage(err), code: getErrorCode(err) });
    } finally {
      setBusy(false);
    }
  };

  const presentRows = present.data || [];
  const presentColumns = [
    {
      key: 'student',
      header: 'Student',
      render: (a) => (
        <div className="flex items-center gap-3">
          <Avatar src={a.student?.avatar} name={a.student?.name} size="sm" />
          <div className="min-w-0">
            <Link to={`/librarian/students/${a.student?._id}`} className="block truncate font-medium text-slate-900 hover:text-primary">
              {a.student?.name}
            </Link>
            <p className="text-xs text-slate-500">#{a.student?.memberNo}</p>
          </div>
        </div>
      ),
    },
    { key: 'in', header: 'Checked in', render: (a) => <span>{formatTime(a.checkIn)} <span className="text-xs text-slate-500">· {METHOD_LABELS[a.method] || 'Manual'}</span></span> },
    { key: 'duration', header: 'Inside for', render: (a) => <LiveDuration since={a.checkIn} /> },
    { key: 'seat', header: 'Seat', render: (a) => a.seatNumber || <span className="text-slate-400">No seat</span> },
    { key: 'membership', header: 'Membership', render: (a) => <StatusBadge status={a.student?.membership?.status || 'none'} /> },
    {
      key: 'action',
      header: '',
      render: (a) => (
        <Button size="xs" variant="secondary" icon={LogOut} disabled={busy} onClick={() => manual('check-out', a.student)}>
          Check out
        </Button>
      ),
    },
  ];
  const logColumns = [
    { key: 'student', header: 'Student', render: (a) => <span className="font-medium text-slate-900">{a.student?.name}</span> },
    { key: 'in', header: 'In', render: (a) => formatTime(a.checkIn) },
    { key: 'out', header: 'Out', render: (a) => (a.status === 'in' ? <Badge tone="green" dot>Inside</Badge> : `${formatTime(a.checkOut)}${autoNote(a)}`) },
    { key: 'duration', header: 'Duration', render: (a) => (a.status === 'out' ? formatMinutes(a.durationMinutes) : '-') },
    { key: 'seat', header: 'Seat', render: (a) => a.seatNumber || '-' },
    { key: 'method', header: 'Method', render: (a) => attendanceSource(a) },
  ];

  return (
    <>
      <PageHeader
        title="Entry & exit"
        description="Scan a student's entry QR code or ID card, use the fingerprint machine, or check students in and out manually."
        actions={
          <Button variant="secondary" icon={RefreshCw} onClick={refreshAll}>
            Refresh
          </Button>
        }
      />
      <div className="grid gap-5 lg:grid-cols-5">
        <Card title="QR scanner" className="lg:col-span-3" description="Keep this page open at the entrance. Auto mode checks students in or out based on their status.">
          <div className="mb-4 flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
            {MODES.map((m) => (
              <button key={m.key} type="button" onClick={() => setMode(m.key)} className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium ${mode === m.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`} aria-pressed={mode === m.key}>
                {m.label}
              </button>
            ))}
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            <QrScanner onScan={handleScan} busy={busy} />
            <ScanResult result={result} />
          </div>
        </Card>
        <Card title="Manual check-in / check-out" className="lg:col-span-2">
          <div className="space-y-4">
            <StudentPicker value={student} onChange={setStudent} />
            {student && (
              <>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <StatusBadge status={student.membership?.status || 'none'} />
                  {student.isPresent ? <Badge tone="green" dot>Inside now</Badge> : <Badge>Outside</Badge>}
                </div>
                {!student.isPresent && (
                  <Select
                    label="Seat"
                    value={seatId}
                    onChange={(e) => setSeatId(e.target.value)}
                    placeholder="Automatic / reserved seat"
                    options={(seats.data?.seats || []).map((s) => ({ value: s._id, label: `${s.number} · ${s.floor} / ${s.room}` }))}
                    hint="Leave on automatic to use the student's fixed seat or the next free seat."
                  />
                )}
                <div className="grid grid-cols-2 gap-2">
                  <Button icon={LogIn} disabled={busy || student.isPresent} onClick={() => manual('check-in')}>
                    Check in
                  </Button>
                  <Button variant="secondary" icon={LogOut} disabled={busy || !student.isPresent} onClick={() => manual('check-out')}>
                    Check out
                  </Button>
                </div>
              </>
            )}
            <p className="text-xs text-slate-500">Entry is allowed only with an active membership (and inside plan hours for shift plans). A student cannot be checked in twice. Students still inside when their shift ends are checked out automatically.</p>
          </div>
        </Card>
      </div>

      <div ref={insideRef} className="mt-6 scroll-mt-20">
        <Tabs
          value={tab}
          onChange={(t) => {
            setTab(t);
            setPage(1);
          }}
          tabs={[
            { key: 'present', label: 'Currently inside', count: presentRows.length },
            { key: 'log', label: 'Daily log' },
            { key: 'fingerprint', label: 'Fingerprint' },
          ]}
        />
        {tab === 'fingerprint' ? (
          <FingerprintPanel />
        ) : tab === 'present' ? (
          <Card flush>
            <DataTable columns={presentColumns} rows={presentRows} loading={present.loading} minWidth={760} empty={<EmptyState icon={UserCheck} title="Nobody is inside right now" />} />
          </Card>
        ) : (
          <Card
            flush
            title={`Entry & exit log · ${formatDayKey(logDate)}`}
            actions={
              <>
                <input type="date" value={logDate} max={todayKey()} onChange={(e) => e.target.value && (setLogDate(e.target.value), setPage(1))} className="control h-8 w-40 py-1" aria-label="Log date" />
                <ExportButtons url="/attendance" params={{ date: logDate }} filename={`attendance-${logDate}`} />
              </>
            }
          >
            <DataTable columns={logColumns} rows={log.data || []} loading={log.loading} minWidth={680} empty={<EmptyState title="No entries on this day" />} />
            <Pagination pagination={log.pagination} onPageChange={setPage} />
          </Card>
        )}
      </div>
    </>
  );
}
