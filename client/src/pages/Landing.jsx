import { Link } from 'react-router-dom';
import {
  Armchair,
  BarChart3,
  BellRing,
  Building2,
  CheckCircle2,
  CreditCard,
  GraduationCap,
  IdCard,
  Mail,
  MapPin,
  Phone,
  QrCode,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '../components/ui/index.js';
import { SEAT_ORDER, SEAT_STATES, SUPPORT_EMAIL, SUPPORT_PHONE } from '../utils/constants.js';

const FEATURES = [
  { icon: MapPin, title: 'Location-based discovery', text: 'Students pick their state and district to find approved study libraries nearby.' },
  { icon: QrCode, title: 'QR entry & exit', text: 'A signed QR code per student. Scan at the desk to record check-in and check-out.' },
  { icon: Armchair, title: 'Seat management', text: 'Floors, rooms and numbered seats with fixed or flexible allocation.' },
  { icon: IdCard, title: 'Memberships', text: 'Daily to yearly plans, renewals, upgrades and automatic expiry.' },
  { icon: CreditCard, title: 'Payments & receipts', text: 'Cash and UPI tracking, pending dues, refunds and PDF receipts.' },
  { icon: BarChart3, title: 'Reports', text: 'Attendance, study hours, revenue and occupancy with PDF and Excel export.' },
  { icon: BellRing, title: 'Notifications', text: 'Expiry reminders, payment confirmations and library announcements.' },
  { icon: ShieldCheck, title: 'Secure & private', text: "Each library's records are isolated. Students only see their own data." },
];

const STUDENT_BENEFITS = ['Find libraries by state, district, PIN code and facilities', 'Compare seats, timings and membership prices', 'Track your attendance and study hours', 'See membership expiry, receipts and notices in one place'];
const LIBRARIAN_BENEFITS = ['Replace registers with QR-based entry and exit', 'Know who is inside and which seats are free, live', 'Collect fees and track pending payments easily', 'Get listed for students searching in your city'];

function SeatIllustration() {
  // Decorative seat map (no data) illustrating the four seat states.
  const pattern = 'aoaaroaoaaramoaoraaaooarmaoaaroaoaar';
  const map = { a: 'available', o: 'occupied', r: 'reserved', m: 'maintenance' };
  return (
    <div className="card p-5" aria-hidden>
      <div className="mb-4 flex items-center justify-between">
        <div>
          <p className="text-sm font-semibold text-slate-900">Main Hall</p>
          <p className="text-xs text-slate-500">Ground floor</p>
        </div>
        <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">Open now</span>
      </div>
      <div className="grid grid-cols-6 gap-2">
        {pattern.split('').map((c, i) => {
          const state = SEAT_STATES[map[c]];
          return <div key={i} className={`h-9 rounded-md border-2 ${state.border} ${state.tint}`} />;
        })}
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
        {SEAT_ORDER.map((k) => (
          <li key={k} className="flex items-center gap-1.5">
            <span className={`size-2.5 shrink-0 rounded-sm border-2 ${SEAT_STATES[k].border}`} />
            {SEAT_STATES[k].label}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Landing() {
  return (
    <>
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 md:grid-cols-2 md:py-20">
          <div>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-primary-soft px-3 py-1 text-xs font-medium text-primary">
              <Building2 className="size-3.5" /> For self-study libraries across India
            </p>
            <h1 className="text-3xl leading-tight font-semibold text-slate-900 sm:text-4xl">Find a study library near you. Run yours without registers.</h1>
            <p className="mt-4 max-w-lg text-slate-600">
              Smart Library connects students with study libraries and gives librarians one simple place for seats, memberships, entry and exit, and fees.
            </p>
            <div className="mt-8 grid gap-3 sm:grid-cols-2">
              <div className="card p-4">
                <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <GraduationCap className="size-4 text-primary" /> I&apos;m a student
                </p>
                <p className="mt-1 text-xs text-slate-500">Choose your city, then log in or join a library.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button as={Link} to="/libraries" size="sm">
                    Find a library
                  </Button>
                  <Button as={Link} to="/libraries" size="sm" variant="secondary">
                    Login / Signup
                  </Button>
                </div>
              </div>
              <div className="card p-4">
                <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Building2 className="size-4 text-primary" /> I&apos;m a librarian
                </p>
                <p className="mt-1 text-xs text-slate-500">Register your library and manage it from any device.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button as={Link} to="/librarian/signup" size="sm">
                    Register library
                  </Button>
                  <Button as={Link} to="/librarian/login" size="sm" variant="secondary">
                    Login
                  </Button>
                </div>
              </div>
            </div>
          </div>
          <SeatIllustration />
        </div>
      </section>

      <section id="how-it-works" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-14">
        <h2 className="text-2xl font-semibold text-slate-900">How it works</h2>
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          {[
            { who: 'Students', steps: ['Select your state and city/district', 'Compare libraries and pick one', 'Sign up, choose a plan and show your QR code at the entrance'] },
            { who: 'Librarians', steps: ['Register your library (it gets a unique Library ID and code)', 'Get approved by the platform team', 'Add seats and plans, then manage students, attendance and fees'] },
          ].map((block) => (
            <div key={block.who} className="card p-6">
              <p className="text-sm font-semibold text-primary">{block.who}</p>
              <ol className="mt-4 space-y-3">
                {block.steps.map((s, i) => (
                  <li key={s} className="flex gap-3 text-sm text-slate-700">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary">{i + 1}</span>
                    {s}
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </section>

      <section id="features" className="scroll-mt-20 border-y border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-14">
          <h2 className="text-2xl font-semibold text-slate-900">Everything a study library needs</h2>
          <p className="mt-2 text-slate-600">Simple tools that work on a phone at the front desk or a laptop at home.</p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f) => (
              <div key={f.title} className="rounded-xl border border-slate-200 p-5">
                <f.icon className="size-5 text-primary" />
                <p className="mt-3 font-medium text-slate-900">{f.title}</p>
                <p className="mt-1 text-sm text-slate-600">{f.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-6 px-4 py-14 md:grid-cols-2">
        {[
          { title: 'Benefits for students', items: STUDENT_BENEFITS },
          { title: 'Benefits for librarians', items: LIBRARIAN_BENEFITS },
        ].map((b) => (
          <div key={b.title} className="card p-6">
            <h3 className="text-lg font-semibold text-slate-900">{b.title}</h3>
            <ul className="mt-4 space-y-2.5">
              {b.items.map((item) => (
                <li key={item} className="flex gap-2.5 text-sm text-slate-700">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> {item}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section id="contact" className="scroll-mt-20 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-4 py-12 md:flex-row md:items-center">
          <div>
            <h2 className="text-2xl font-semibold text-slate-900">Questions? We&apos;re here to help</h2>
            <p className="mt-2 text-slate-600">Write to us for onboarding help, approvals or support.</p>
            <div className="mt-4 flex flex-wrap gap-4 text-sm text-slate-700">
              <span className="inline-flex items-center gap-2">
                <Mail className="size-4 text-slate-400" /> {SUPPORT_EMAIL}
              </span>
              {SUPPORT_PHONE && (
                <span className="inline-flex items-center gap-2">
                  <Phone className="size-4 text-slate-400" /> {SUPPORT_PHONE}
                </span>
              )}
            </div>
          </div>
          <Button as="a" href={`mailto:${SUPPORT_EMAIL}?subject=Smart%20Library%20enquiry`} icon={Mail}>
            Email us
          </Button>
        </div>
      </section>
    </>
  );
}
