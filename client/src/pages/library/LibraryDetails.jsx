import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Armchair, ArrowLeft, Clock, ExternalLink, Mail, MapPin, Phone, ScrollText } from 'lucide-react';
import { assetUrl } from '../../services/api.js';
import { useFetch } from '../../hooks/useFetch.js';
import { LibraryImage } from '../../components/LibraryCard.jsx';
import SeatLayout, { SeatLegend } from '../../components/SeatLayout.jsx';
import { SeatSegmentedBar } from '../../components/charts/Charts.jsx';
import { Badge, Button, Card, EmptyState, ErrorState, PageLoader } from '../../components/ui/index.js';
import { WEEKDAYS, currentWeekday, durationLabel, formatClock, formatCurrency } from '../../utils/format.js';

function Schedule({ library }) {
  if (library.is24x7) return <p className="text-sm font-medium text-slate-800">Open 24 hours, 7 days a week</p>;
  const today = currentWeekday();
  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <table className="w-full text-sm">
      <tbody>
        {order.map((day) => {
          const d = library.schedule?.find((s) => s.day === day);
          return (
            <tr key={day} className={day === today ? 'font-semibold text-slate-900' : 'text-slate-600'}>
              <td className="py-1.5 pr-4">
                {WEEKDAYS[day]}
                {day === today && <span className="ml-2 text-xs font-normal text-primary">Today</span>}
              </td>
              <td className="tabular py-1.5 text-right">{d?.isOpen ? `${formatClock(d.open)} - ${formatClock(d.close)}` : <span className="text-danger">Closed</span>}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Plans({ plans }) {
  if (!plans?.length) return <p className="text-sm text-slate-500">This library hasn&apos;t published membership plans yet. Contact the library for prices.</p>;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {plans.map((p) => (
        <div key={p._id} className="rounded-xl border border-slate-200 p-4">
          <div className="flex items-start justify-between gap-2">
            <p className="font-medium text-slate-900">{p.name}</p>
            {p.seatType === 'fixed' && <Badge tone="amber">Fixed seat</Badge>}
          </div>
          <p className="mt-2 text-xl font-semibold text-slate-900">{formatCurrency(p.price)}</p>
          <p className="text-xs text-slate-500">{p.isShift ? 'per month' : durationLabel(p.durationDays)}</p>
          {p.accessRules?.fullDay === false && (
            <p className="mt-2 text-xs text-slate-600">
              Entry {formatClock(p.accessRules.startTime)} - {formatClock(p.accessRules.endTime)}
            </p>
          )}
          {p.description && <p className="mt-2 text-sm text-slate-600">{p.description}</p>}
          {p.benefits?.length > 0 && (
            <ul className="mt-2 list-inside list-disc space-y-0.5 text-sm text-slate-600">
              {p.benefits.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

/** Library information blocks - used on the public page and inside the student portal. */
export function LibraryInfo({ library, seats }) {
  const location = [library.address, library.city?.name, library.state?.name, library.pincode].filter(Boolean).join(', ');
  const [showLayout, setShowLayout] = useState(false);
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <div className="space-y-5 lg:col-span-2">
        {library.description && (
          <Card title="About">
            <p className="text-sm whitespace-pre-line text-slate-700">{library.description}</p>
          </Card>
        )}
        <Card title={library.offerMode === 'shifts' ? 'Shifts & prices' : 'Membership plans'}>
          <Plans plans={library.plans} />
          {library.payments && (
            <p className="mt-4 text-xs text-slate-500">
              Pay by: {[library.payments.cash && 'cash at the desk', library.payments.upi && 'UPI (verified by the library)', library.payments.online && 'online payment'].filter(Boolean).join(', ') || 'contact the library'}
            </p>
          )}
        </Card>
        <Card
          title="Seat availability"
          description={`${library.seatSummary?.available ?? 0} of ${library.seatSummary?.total ?? 0} seats free right now`}
          actions={
            seats?.seats?.length ? (
              <Button variant="ghost" size="sm" onClick={() => setShowLayout((s) => !s)}>
                {showLayout ? 'Hide layout' : 'Show layout'}
              </Button>
            ) : null
          }
        >
          <SeatSegmentedBar summary={library.seatSummary} />
          {showLayout && seats?.seats && (
            <div className="mt-5 border-t border-slate-100 pt-5">
              <div className="mb-4">
                <SeatLegend />
              </div>
              <SeatLayout seats={seats.seats} />
            </div>
          )}
        </Card>
        {library.images?.length > 0 && (
          <Card title="Photos">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {library.images.map((src) => (
                <a key={src} href={assetUrl(src)} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg">
                  <img src={assetUrl(src)} alt={`${library.name}`} className="aspect-[4/3] w-full object-cover transition hover:scale-[1.02]" loading="lazy" />
                </a>
              ))}
            </div>
          </Card>
        )}
        {(library.rules?.length > 0 || library.settings?.entryRules || library.settings?.membershipPolicy) && (
          <Card title="Rules & policies">
            {library.rules?.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
                {library.rules.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            )}
            {library.settings?.entryRules && (
              <div className="mt-4">
                <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Entry rules</p>
                <p className="mt-1 text-sm whitespace-pre-line text-slate-700">{library.settings.entryRules}</p>
              </div>
            )}
            {library.settings?.membershipPolicy && (
              <div className="mt-4">
                <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Membership policy</p>
                <p className="mt-1 text-sm whitespace-pre-line text-slate-700">{library.settings.membershipPolicy}</p>
              </div>
            )}
          </Card>
        )}
      </div>
      <div className="space-y-5">
        <Card title="Contact & address">
          <ul className="space-y-3 text-sm text-slate-700">
            <li className="flex gap-2.5">
              <MapPin className="mt-0.5 size-4 shrink-0 text-slate-400" />
              <span>{location}</span>
            </li>
            <li className="flex gap-2.5">
              <Phone className="mt-0.5 size-4 shrink-0 text-slate-400" />
              <a href={`tel:${library.contactNumber}`} className="hover:text-primary">
                {library.contactNumber}
              </a>
            </li>
            {library.email && (
              <li className="flex gap-2.5">
                <Mail className="mt-0.5 size-4 shrink-0 text-slate-400" />
                <a href={`mailto:${library.email}`} className="break-all hover:text-primary">
                  {library.email}
                </a>
              </li>
            )}
          </ul>
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${library.name}, ${location}`)}`}
            target="_blank"
            rel="noreferrer"
            className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            Open in Maps <ExternalLink className="size-3.5" />
          </a>
        </Card>
        <Card title="Opening hours">
          <Schedule library={library} />
        </Card>
        {library.facilities?.length > 0 && (
          <Card title="Facilities">
            <div className="flex flex-wrap gap-1.5">
              {library.facilities.map((f) => (
                <Badge key={f} tone="blue">
                  {f}
                </Badge>
              ))}
            </div>
          </Card>
        )}
        <Card title="Library identifiers">
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Library ID</dt>
              <dd className="font-medium text-slate-800">{library.libraryId}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Join code</dt>
              <dd className="font-medium text-slate-800">{library.code}</dd>
            </div>
          </dl>
        </Card>
      </div>
    </div>
  );
}

export default function LibraryDetails() {
  const { id } = useParams();
  const { data: library, loading, error, refetch } = useFetch(`/libraries/${id}`);
  const seats = useFetch(library ? `/libraries/${library._id}/seats` : null);

  if (loading && !library) return <PageLoader />;
  if (error && !library) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        {error.includes('not found') ? (
          <div className="card">
            <EmptyState icon={ScrollText} title="Library not found" description="It may have been removed or is not yet approved." action={<Button as={Link} to="/libraries">Find another library</Button>} />
          </div>
        ) : (
          <ErrorState message={error} onRetry={refetch} />
        )}
      </div>
    );
  }
  const unlisted = library.status && library.status !== 'approved';

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <Link to="/libraries" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" /> All libraries
      </Link>
      {unlisted && <p className="mt-3 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900">Preview: this library is {library.status} and not visible to students yet.</p>}
      <div className="card mt-3 overflow-hidden">
        <LibraryImage library={library} className="h-44 sm:h-56" />
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-start gap-4">
            {library.logo && <img src={assetUrl(library.logo)} alt="" className="size-14 rounded-xl object-cover ring-1 ring-slate-200" />}
            <div>
              <h1 className="text-2xl font-semibold text-slate-900">{library.name}</h1>
              <p className="mt-1 flex items-center gap-1 text-sm text-slate-500">
                <MapPin className="size-4" />
                {[library.city?.name, library.state?.name].filter(Boolean).join(', ')}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Badge tone={library.isOpenNow ? 'green' : 'slate'} dot>
                  {library.isOpenNow ? 'Open now' : 'Closed now'}
                </Badge>
                <Badge tone="blue">
                  <Armchair className="size-3" /> {library.seatSummary?.available ?? 0} seats free
                </Badge>
                {library.is24x7 && (
                  <Badge tone="violet">
                    <Clock className="size-3" /> 24x7
                  </Badge>
                )}
              </div>
            </div>
          </div>
          <div className="flex gap-2">
            <Button as={Link} to={`/student/login?library=${library._id}`} variant="secondary">
              Student login
            </Button>
            {library.settings?.allowStudentSignup !== false && (
              <Button as={Link} to={`/student/signup?library=${library._id}`}>
                Join library
              </Button>
            )}
          </div>
        </div>
      </div>
      <div className="mt-5">
        <LibraryInfo library={library} seats={seats.data} />
      </div>
    </div>
  );
}
