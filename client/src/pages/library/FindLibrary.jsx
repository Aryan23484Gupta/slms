import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Hash, MapPinned, Search, SlidersHorizontal, X } from 'lucide-react';
import api, { getErrorMessage } from '../../services/api.js';
import { useDebounce, useFetch, usePublicConfig } from '../../hooks/useFetch.js';
import LocationSelector from '../../components/LocationSelector.jsx';
import LibraryCard from '../../components/LibraryCard.jsx';
import { Button, EmptyState, ErrorState, Input, Pagination, Select, Skeleton } from '../../components/ui/index.js';
import { DEFAULT_FACILITIES, PLAN_DURATION_FILTERS } from '../../utils/constants.js';
import { useToast } from '../../context/ToastContext.jsx';

const LAST_LOCATION = 'slms_last_location';
const SORTS = [
  { value: '', label: 'Most seats available' },
  { value: 'name', label: 'Name (A-Z)' },
  { value: 'price', label: 'Lowest price' },
  { value: '-newest', label: 'Newest' },
];

function readSaved() {
  try {
    return JSON.parse(localStorage.getItem(LAST_LOCATION)) || {};
  } catch {
    return {};
  }
}

export default function FindLibrary() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const config = usePublicConfig();
  const facilitiesList = config?.facilities || DEFAULT_FACILITIES;

  const saved = useMemo(readSaved, []);
  const stateId = params.get('state') || '';
  const cityId = params.get('city') || '';
  const page = Number(params.get('page') || 1);
  const pincode = params.get('pincode') || '';
  const minSeats = params.get('minSeats') || '';
  const planDuration = params.get('plan') || '';
  const sort = params.get('sort') || '';
  const facilities = (params.get('facilities') || '').split(',').filter(Boolean);
  const [searchText, setSearchText] = useState(params.get('q') || '');
  const search = useDebounce(searchText, 400);
  const [showFilters, setShowFilters] = useState(Boolean(pincode || minSeats || planDuration || facilities.length));
  const [code, setCode] = useState('');
  const [codeBusy, setCodeBusy] = useState(false);

  const update = (changes, resetPage = true) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    if (resetPage) next.delete('page');
    setParams(next, { replace: true });
  };

  useEffect(() => {
    // Restore the last location once, when the page is opened without one in the URL.
    if (!params.get('state') && !params.get('q') && !params.get('pincode') && saved.stateId) update({ state: saved.stateId, city: saved.cityId }, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if ((params.get('q') || '') !== search) update({ q: search });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  useEffect(() => {
    if (stateId) localStorage.setItem(LAST_LOCATION, JSON.stringify({ stateId, cityId }));
  }, [stateId, cityId]);

  const ready = Boolean(stateId || pincode.length >= 3 || search.trim().length >= 2);
  const query = {
    stateId: stateId || undefined,
    cityId: cityId || undefined,
    search: search.trim() || undefined,
    pincode: pincode || undefined,
    minSeats: minSeats || undefined,
    planDuration: planDuration || undefined,
    facilities: facilities.length ? facilities.join(',') : undefined,
    sort: sort || undefined,
    page,
    limit: 12,
  };
  const { data, pagination, loading, error, refetch } = useFetch(ready ? '/libraries' : null, query);

  const toggleFacility = (f) => update({ facilities: (facilities.includes(f) ? facilities.filter((x) => x !== f) : [...facilities, f]).join(',') });

  const openByCode = async (e) => {
    e.preventDefault();
    if (!code.trim()) return;
    setCodeBusy(true);
    try {
      const { data: res } = await api.get(`/libraries/${encodeURIComponent(code.trim().toUpperCase())}`);
      navigate(`/libraries/${res.data._id}`);
    } catch (err) {
      toast.error(err.response?.status === 404 ? 'No library found with that code' : getErrorMessage(err));
    } finally {
      setCodeBusy(false);
    }
  };

  const activeFilterCount = [pincode, minSeats, planDuration].filter(Boolean).length + facilities.length;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Find your study library</h1>
          <p className="mt-1 text-sm text-slate-500">Select your location, choose a library, then log in or join it.</p>
        </div>
        <form onSubmit={openByCode} className="flex gap-2">
          <Input icon={Hash} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Have a library code?" aria-label="Library code" className="w-52" maxLength={20} />
          <Button type="submit" variant="secondary" loading={codeBusy}>
            Open
          </Button>
        </form>
      </div>

      <div className="card mt-6 p-4 sm:p-5">
        <LocationSelector stateId={stateId} cityId={cityId} onChange={(v) => update({ state: v.stateId, city: v.cityId })} cityOptional />
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <Input icon={Search} value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="Search by library name" aria-label="Search by library name" className="flex-1" />
          <Select value={sort} onChange={(e) => update({ sort: e.target.value })} options={SORTS} aria-label="Sort libraries" className="sm:w-56" />
          <Button variant="secondary" icon={SlidersHorizontal} onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters}>
            Filters{activeFilterCount ? ` (${activeFilterCount})` : ''}
          </Button>
        </div>
        {showFilters && (
          <div className="mt-4 border-t border-slate-100 pt-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <Input label="PIN code" inputMode="numeric" maxLength={6} value={pincode} onChange={(e) => update({ pincode: e.target.value.replace(/\D/g, '') })} placeholder="e.g. 500016" />
              <Select
                label="Available seats"
                value={minSeats}
                onChange={(e) => update({ minSeats: e.target.value })}
                options={[
                  { value: '', label: 'Any' },
                  { value: '1', label: 'At least 1 free' },
                  { value: '5', label: '5+ free' },
                  { value: '10', label: '10+ free' },
                  { value: '25', label: '25+ free' },
                ]}
              />
              <Select label="Membership plan" value={planDuration} onChange={(e) => update({ plan: e.target.value })} options={PLAN_DURATION_FILTERS} />
            </div>
            <div className="mt-4">
              <p className="label">Facilities</p>
              <div className="flex flex-wrap gap-2">
                {facilitiesList.map((f) => {
                  const on = facilities.includes(f);
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => toggleFacility(f)}
                      aria-pressed={on}
                      className={`rounded-full border px-3 py-1 text-xs font-medium ${on ? 'border-primary bg-primary-soft text-primary' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                    >
                      {f}
                    </button>
                  );
                })}
              </div>
            </div>
            {activeFilterCount > 0 && (
              <button type="button" onClick={() => update({ pincode: '', minSeats: '', plan: '', facilities: '' })} className="mt-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
                <X className="size-4" /> Clear filters
              </button>
            )}
          </div>
        )}
      </div>

      <div className="mt-6">
        {!ready ? (
          <div className="card">
            <EmptyState icon={MapPinned} title="Select your state to see libraries" description="You can also search by library name or PIN code." />
          </div>
        ) : error ? (
          <ErrorState message={error} onRetry={refetch} />
        ) : loading && !data ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="card overflow-hidden">
                <Skeleton className="h-36 w-full rounded-none" />
                <div className="space-y-2 p-4">
                  <Skeleton className="h-5 w-2/3" />
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="h-16 w-full" />
                </div>
              </div>
            ))}
          </div>
        ) : data?.length ? (
          <>
            <p className="mb-3 text-sm text-slate-500">
              {pagination.total} {pagination.total === 1 ? 'library' : 'libraries'} found
            </p>
            <div className={`grid gap-4 sm:grid-cols-2 lg:grid-cols-3 ${loading ? 'opacity-60' : ''}`}>
              {data.map((lib) => (
                <LibraryCard key={lib._id} library={lib} />
              ))}
            </div>
            <div className="card mt-4">
              <Pagination pagination={pagination} onPageChange={(p) => update({ page: String(p) }, false)} />
            </div>
          </>
        ) : (
          <div className="card">
            <EmptyState icon={Search} title="No libraries match your search" description="Try another district, remove some filters, or search by PIN code." />
          </div>
        )}
      </div>
    </div>
  );
}
