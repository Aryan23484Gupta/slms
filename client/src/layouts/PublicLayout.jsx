import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import Logo from '../components/Logo.jsx';
import { Button } from '../components/ui/index.js';
import { homeFor, useAuth } from '../context/AuthContext.jsx';
import { APP_NAME, SUPPORT_EMAIL, SUPPORT_PHONE } from '../utils/constants.js';

const LINKS = [
  { to: '/#how-it-works', label: 'How it works' },
  { to: '/#features', label: 'Features' },
  { to: '/libraries', label: 'Find a library' },
  { to: '/#contact', label: 'Contact' },
];

export function PublicNavbar() {
  const [open, setOpen] = useState(false);
  const { user } = useAuth();
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname, location.hash]);

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
        <Logo />
        <nav className="hidden items-center gap-6 text-sm text-slate-600 md:flex">
          {LINKS.map((l) => (
            <NavLink key={l.to} to={l.to} className="hover:text-slate-900">
              {l.label}
            </NavLink>
          ))}
        </nav>
        <div className="hidden items-center gap-2 md:flex">
          {user ? (
            <Button as={Link} to={homeFor(user.role)} size="sm">
              Go to dashboard
            </Button>
          ) : (
            <>
              <Button as={Link} to="/librarian/login" variant="ghost" size="sm">
                Librarian login
              </Button>
              <Button as={Link} to="/libraries" size="sm">
                Student login
              </Button>
            </>
          )}
        </div>
        <button type="button" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 md:hidden" onClick={() => setOpen((o) => !o)} aria-label="Toggle menu" aria-expanded={open}>
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>
      {open && (
        <div className="border-t border-slate-100 bg-white px-4 py-3 md:hidden">
          <nav className="flex flex-col gap-1 text-sm">
            {LINKS.map((l) => (
              <Link key={l.to} to={l.to} className="rounded-lg px-3 py-2 text-slate-700 hover:bg-slate-50">
                {l.label}
              </Link>
            ))}
          </nav>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {user ? (
              <Button as={Link} to={homeFor(user.role)} className="col-span-2">
                Go to dashboard
              </Button>
            ) : (
              <>
                <Button as={Link} to="/librarian/login" variant="secondary">
                  Librarian
                </Button>
                <Button as={Link} to="/libraries">
                  Student
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 text-sm sm:grid-cols-2 md:grid-cols-4">
        <div className="sm:col-span-2">
          <Logo />
          <p className="mt-3 max-w-sm text-slate-500">A simple platform for self-study libraries across India: discovery, memberships, seats, attendance and payments in one place.</p>
        </div>
        <div>
          <p className="font-semibold text-slate-900">Students</p>
          <ul className="mt-2 space-y-1.5 text-slate-500">
            <li>
              <Link to="/libraries" className="hover:text-slate-900">
                Find a library
              </Link>
            </li>
            <li>
              <Link to="/libraries" className="hover:text-slate-900">
                Student login
              </Link>
            </li>
          </ul>
        </div>
        <div>
          <p className="font-semibold text-slate-900">Librarians</p>
          <ul className="mt-2 space-y-1.5 text-slate-500">
            <li>
              <Link to="/librarian/signup" className="hover:text-slate-900">
                Register your library
              </Link>
            </li>
            <li>
              <Link to="/librarian/login" className="hover:text-slate-900">
                Librarian login
              </Link>
            </li>
            <li>
              <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-slate-900">
                {SUPPORT_EMAIL}
              </a>
            </li>
            {SUPPORT_PHONE && <li>{SUPPORT_PHONE}</li>}
          </ul>
        </div>
      </div>
      <div className="border-t border-slate-100 py-4 text-center text-xs text-slate-400">
        <div className="mb-1 flex justify-center gap-4">
          <Link to="/privacy" className="hover:text-slate-700">
            Privacy Policy
          </Link>
          <Link to="/delete-account" className="hover:text-slate-700">
            Delete account
          </Link>
        </div>
        © {new Date().getFullYear()} {APP_NAME}. All rights reserved.
      </div>
    </footer>
  );
}

export default function PublicLayout() {
  const { hash, pathname } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth' });
    else window.scrollTo(0, 0);
  }, [hash, pathname]);
  return (
    <div className="flex min-h-screen flex-col">
      <PublicNavbar />
      <main className="flex-1">
        <Outlet />
      </main>
      <PublicFooter />
    </div>
  );
}
