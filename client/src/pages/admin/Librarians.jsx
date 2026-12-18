import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Mail, Phone, Search, UserCog } from 'lucide-react';
import { useDebounce, useFetch } from '../../hooks/useFetch.js';
import { Avatar, Badge, Card, DataTable, EmptyState, ErrorState, Input, KeyValue, PageHeader, Pagination, Select, StatCard, StatusBadge } from '../../components/ui/index.js';
import { AdVisibilitySwitches, adPlanBadge } from './Libraries.jsx';
import { formatDate, formatDateTime } from '../../utils/format.js';

const STATUS_OPTIONS = [
  { value: '', label: 'All librarians' },
  { value: 'active', label: 'Active accounts' },
  { value: 'inactive', label: 'Disabled accounts' },
];
const place = (lib) => [lib?.city?.name, lib?.state?.name].filter(Boolean).join(', ');
const roleBadge = (u) => <Badge tone={u.isOwner ? 'blue' : 'slate'}>{u.isOwner ? 'Owner' : 'Staff'}</Badge>;
const accountBadge = (u) => <Badge tone={u.isActive === false ? 'red' : 'green'}>{u.isActive === false ? 'Disabled' : 'Active'}</Badge>;

/** Every librarian on the platform, with their library. Opened from the Librarians card on Library approvals. */
export default function AdminLibrarians() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const debounced = useDebounce(search);
  useEffect(() => setPage(1), [debounced, status]);
  const { data, pagination, loading, error, refetch } = useFetch('/admin/librarians', { search: debounced || undefined, status: status || undefined, page, limit: 20 });
  const open = (u) => navigate(`/admin/librarians/${u._id}`);
  const rows = data || [];
  return (
    <>
      <PageHeader title="Librarians" description="Everyone who manages a library on SLMS. Open a librarian to see their library and contact details." />
      <Card flush>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row">
          <Input className="flex-1" icon={Search} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email or mobile" aria-label="Search librarians" />
          <Select className="sm:w-56" aria-label="Account status" value={status} onChange={(e) => setStatus(e.target.value)} options={STATUS_OPTIONS} />
        </div>
        {error ? (
          <ErrorState message={error} onRetry={refetch} />
        ) : (
          <>
            <div className="hidden md:block">
              <DataTable
                columns={[
                  {
                    key: 'name',
                    header: 'Librarian',
                    render: (u) => (
                      <div className="flex items-center gap-3">
                        <Avatar src={u.avatar} name={u.name} size="sm" />
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900">{u.name}</p>
                          <p className="truncate text-xs text-slate-500">{u.email}</p>
                        </div>
                      </div>
                    ),
                  },
                  { key: 'mobile', header: 'Mobile', render: (u) => u.mobile || '-' },
                  { key: 'library', header: 'Library', render: (u) => (u.library ? <div><p>{u.library.name}</p><p className="text-xs text-slate-500">{u.library.libraryId} · {place(u.library)}</p></div> : '-') },
                  { key: 'role', header: 'Role', render: roleBadge },
                  { key: 'status', header: 'Account', render: accountBadge },
                  { key: 'lastLoginAt', header: 'Last login', render: (u) => (u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Never') },
                  { key: 'createdAt', header: 'Joined', render: (u) => formatDate(u.createdAt) },
                ]}
                rows={rows}
                loading={loading}
                onRowClick={open}
                minWidth={980}
                empty={<EmptyState icon={UserCog} title="No librarians found" />}
              />
            </div>
            <ul className="divide-y divide-slate-100 md:hidden">
              {loading && !rows.length && <li className="p-4"><div className="h-14 animate-pulse rounded bg-slate-100" /></li>}
              {!loading && !rows.length && <li><EmptyState icon={UserCog} title="No librarians found" /></li>}
              {rows.map((u) => (
                <li key={u._id}>
                  <Link to={`/admin/librarians/${u._id}`} className="flex items-center gap-3 p-4 hover:bg-slate-50">
                    <Avatar src={u.avatar} name={u.name} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-slate-900">{u.name}</p>
                      <p className="truncate text-xs text-slate-500">{u.library?.name || 'No library'}{u.library ? ` · ${place(u.library)}` : ''}</p>
                      <p className="text-xs text-slate-500">{u.mobile}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      {roleBadge(u)}
                      {u.isActive === false && accountBadge(u)}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
        <Pagination pagination={pagination} onPageChange={setPage} />
      </Card>
    </>
  );
}

/** One librarian: account, contact, their library and its numbers, and the library's ad switches. */
export function AdminLibrarianDetails() {
  const { id } = useParams();
  const { data: u, loading, error, refetch } = useFetch(`/admin/librarians/${id}`);
  const lib = u?.library;
  const plan = lib ? adPlanBadge(lib) : null;
  return (
    <>
      <Link to="/admin/librarians" className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
        <ArrowLeft className="size-4" /> All librarians
      </Link>
      {error ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : loading || !u ? (
        <div className="h-72 animate-pulse rounded-xl bg-slate-100" />
      ) : (
        <div className="space-y-5">
          <Card>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <Avatar src={u.avatar} name={u.name} size="lg" />
              <div className="min-w-0 flex-1">
                <h1 className="text-xl font-semibold text-slate-900">{u.name}</h1>
                <div className="mt-1 flex flex-wrap gap-2">
                  {roleBadge(u)}
                  {accountBadge(u)}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {u.mobile && (
                  <a href={`tel:${u.mobile}`} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                    <Phone className="size-4" /> Call
                  </a>
                )}
                {u.email && (
                  <a href={`mailto:${u.email}`} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                    <Mail className="size-4" /> Email
                  </a>
                )}
              </div>
            </div>
            <KeyValue
              className="mt-5"
              items={[
                { label: 'Email', value: u.email },
                { label: 'Mobile', value: u.mobile },
                { label: 'Joined', value: formatDate(u.createdAt) },
                { label: 'Last login', value: u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Never' },
              ]}
            />
          </Card>
          {lib ? (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatCard label="Students" value={u.counts?.students ?? 0} />
                <StatCard label="Active members" value={u.counts?.activeStudents ?? 0} tone="green" />
                <StatCard label="Librarians in library" value={u.counts?.staff ?? 0} tone="slate" />
                <StatCard label="Seats" value={lib.seatSummary?.total ?? '-'} tone="violet" />
              </div>
              <Card title="Library" actions={<StatusBadge status={lib.status} />}>
                <KeyValue
                  items={[
                    { label: 'Name', value: lib.name },
                    { label: 'Library ID / join code', value: `${lib.libraryId} / ${lib.code}` },
                    { label: 'Address', value: [lib.address, lib.city?.name, lib.state?.name, lib.pincode].filter(Boolean).join(', ') },
                    { label: 'Library contact', value: [lib.contactNumber, lib.email].filter(Boolean).join(' · ') },
                    { label: 'Registered', value: formatDate(lib.createdAt) },
                    { label: 'Approved', value: lib.approvedAt ? formatDate(lib.approvedAt) : 'Not yet' },
                    lib.statusReason ? { label: 'Status reason', value: lib.statusReason } : null,
                  ]}
                />
              </Card>
              <Card title="Ads for this library" actions={plan && <Badge tone={plan.tone}>{plan.label}</Badge>} description="Change the ad-free plan and ad source from Library approvals.">
                <AdVisibilitySwitches lib={lib} onSaved={refetch} />
              </Card>
            </>
          ) : (
            <Card>
              <p className="text-sm text-slate-500">This librarian has no library yet.</p>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
