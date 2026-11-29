import { Link } from 'react-router-dom';
import { Armchair, Clock, IndianRupee, MapPin, Phone } from 'lucide-react';
import { assetUrl } from '../services/api.js';
import { formatCurrency, initials, todaysHours } from '../utils/format.js';
import { Badge, Button } from './ui/index.js';

export function LibraryImage({ library, className = 'h-36' }) {
  const src = assetUrl(library.image || library.images?.[0] || library.logo);
  if (src) return <img src={src} alt={library.name} className={`${className} w-full object-cover`} loading="lazy" />;
  return (
    <div className={`${className} flex w-full items-center justify-center bg-blue-50`}>
      <span className="text-3xl font-semibold text-primary/70">{initials(library.name)}</span>
    </div>
  );
}

export default function LibraryCard({ library }) {
  const seats = library.seatSummary || {};
  const price = library.planSummary?.minPrice;
  return (
    <article className="card flex flex-col overflow-hidden">
      <Link to={`/libraries/${library._id}`} className="relative block">
        <LibraryImage library={library} />
        <span className="absolute top-2 left-2">
          <Badge tone={library.isOpenNow ? 'green' : 'slate'} dot className="bg-white/95">
            {library.isOpenNow ? 'Open now' : 'Closed now'}
          </Badge>
        </span>
      </Link>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start gap-3">
          {library.logo && <img src={assetUrl(library.logo)} alt="" className="size-10 shrink-0 rounded-lg object-cover ring-1 ring-slate-200" />}
          <div className="min-w-0">
            <h3 className="truncate font-semibold text-slate-900">
              <Link to={`/libraries/${library._id}`} className="hover:text-primary">
                {library.name}
              </Link>
            </h3>
            <p className="flex items-center gap-1 text-xs text-slate-500">
              <MapPin className="size-3.5 shrink-0" />
              <span className="truncate">
                {[library.city?.name, library.state?.name].filter(Boolean).join(', ')}
              </span>
            </p>
          </div>
        </div>
        <p className="mt-2 line-clamp-2 text-sm text-slate-600">
          {library.address}, {library.pincode}
        </p>

        <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-lg bg-slate-50 px-3 py-2">
            <dt className="flex items-center gap-1 text-xs text-slate-500">
              <Armchair className="size-3.5" /> Seats
            </dt>
            <dd className="tabular font-medium text-slate-900">
              {seats.available ?? 0} free <span className="font-normal text-slate-500">/ {seats.total ?? 0}</span>
            </dd>
          </div>
          <div className="rounded-lg bg-slate-50 px-3 py-2">
            <dt className="flex items-center gap-1 text-xs text-slate-500">
              <IndianRupee className="size-3.5" /> Plans from
            </dt>
            <dd className="font-medium text-slate-900">{price !== null && price !== undefined ? formatCurrency(price) : 'Ask library'}</dd>
          </div>
        </dl>

        <div className="mt-3 space-y-1 text-xs text-slate-600">
          <p className="flex items-center gap-1.5">
            <Clock className="size-3.5 text-slate-400" /> {todaysHours(library) || 'Hours not listed'}
          </p>
          <p className="flex items-center gap-1.5">
            <Phone className="size-3.5 text-slate-400" /> {library.contactNumber}
          </p>
        </div>

        {library.facilities?.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1">
            {library.facilities.slice(0, 4).map((f) => (
              <Badge key={f}>{f}</Badge>
            ))}
            {library.facilities.length > 4 && <Badge>+{library.facilities.length - 4}</Badge>}
          </div>
        )}

        <div className="mt-auto grid grid-cols-2 gap-2 pt-4">
          <Button as={Link} to={`/libraries/${library._id}`} variant="secondary" size="sm">
            View details
          </Button>
          {library.allowStudentSignup !== false ? (
            <Button as={Link} to={`/student/signup?library=${library._id}`} size="sm">
              Join library
            </Button>
          ) : (
            <Button as={Link} to={`/student/login?library=${library._id}`} size="sm">
              Student login
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}
