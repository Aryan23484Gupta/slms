import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, LogOut, Menu, X } from 'lucide-react';
import Logo from '../components/Logo.jsx';
import NotificationBell from '../components/NotificationBell.jsx';
import AnnouncementPopup from '../components/AnnouncementPopup.jsx';
import { Alert, Avatar } from '../components/ui/index.js';
import { homeFor, useAuth } from '../context/AuthContext.jsx';

function LibraryStatusBanner({ library }) {
  if (!library?.status || library.status === 'approved') return null;
  const copy = {
    pending: { tone: 'warning', title: 'Your library is awaiting approval', body: 'Students cannot find or join your library until the platform admin approves it. Meanwhile you can add seats, plans and settings.' },
    rejected: { tone: 'error', title: 'Your library registration was not approved', body: `${library.statusReason ? `Reason: ${library.statusReason}. ` : ''}Update your details in Settings to resubmit.` },
    suspended: { tone: 'error', title: 'Your library is suspended', body: `${library.statusReason ? `Reason: ${library.statusReason}. ` : ''}Changes are disabled. Please contact platform support.` },
  }[library.status];
  if (!copy) return null;
  return (
    <Alert tone={copy.tone} title={copy.title} className="mb-5">
      {copy.body}
    </Alert>
  );
}

function UserMenu({ profilePath }) {
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const navigate = useNavigate();
  useEffect(() => {
    const onDoc = (e) => !ref.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  const logout = async () => {
    await signOut();
    navigate('/', { replace: true });
  };
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 rounded-lg p-1 pr-2 hover:bg-slate-100" aria-expanded={open}>
        <Avatar src={user?.avatar} name={user?.name} size="sm" />
        <span className="hidden max-w-36 truncate text-sm font-medium text-slate-700 sm:block">{user?.name}</span>
        <ChevronDown className="hidden size-4 text-slate-400 sm:block" />
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-56 rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
          <div className="border-b border-slate-100 px-4 py-2.5">
            <p className="truncate text-sm font-medium text-slate-900">{user?.name}</p>
            <p className="truncate text-xs text-slate-500">{user?.email}</p>
          </div>
          {profilePath && (
            <Link to={profilePath} onClick={() => setOpen(false)} className="block px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
              Profile & password
            </Link>
          )}
          <button type="button" onClick={logout} className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-danger hover:bg-red-50">
            <LogOut className="size-4" /> Log out
          </button>
        </div>
      )}
    </div>
  );
}

/** Sidebar + top bar shell shared by the librarian, student and admin portals. */
export default function DashboardLayout({ nav, notificationsPath, profilePath, showLibraryBanner = false }) {
  const { user, library, signOut } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => setMobileOpen(false), [location.pathname]);

  const logout = async () => {
    await signOut();
    navigate('/', { replace: true });
  };

  return (
    <div className="min-h-screen lg:pl-64">
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform duration-200 lg:translate-x-0 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}
        aria-label="Main navigation"
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-100 px-5">
          <Logo to={homeFor(user?.role)} />
          <button type="button" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden" onClick={() => setMobileOpen(false)} aria-label="Close menu">
            <X className="size-5" />
          </button>
        </div>
        {library && (
          <div className="border-b border-slate-100 px-5 py-3">
            <p className="text-[11px] font-medium tracking-wide text-slate-400 uppercase">Library</p>
            <p className="truncate text-sm font-medium text-slate-800" title={library.name}>
              {library.name}
            </p>
            {library.libraryId && <p className="text-xs text-slate-400">{library.libraryId}</p>}
          </div>
        )}
        <nav className="flex-1 space-y-0.5 overflow-y-auto p-3">
          {nav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${isActive ? 'bg-primary-soft text-primary' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'}`
              }
            >
              <item.icon className="size-4.5 shrink-0" aria-hidden />
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-100 p-3">
          <button type="button" onClick={logout} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-red-50 hover:text-danger">
            <LogOut className="size-4.5" /> Logout
          </button>
        </div>
      </aside>
      {mobileOpen && <div className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden" onClick={() => setMobileOpen(false)} aria-hidden />}

      <div className="flex min-h-screen flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur lg:px-8">
          <button type="button" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu className="size-5" />
          </button>
          <div className="min-w-0 flex-1 truncate text-sm text-slate-500 lg:hidden">{library?.name}</div>
          <div className="hidden flex-1 lg:block" />
          <NotificationBell pagePath={notificationsPath} />
          <UserMenu profilePath={profilePath} />
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 lg:px-8">
          {showLibraryBanner && <LibraryStatusBanner library={library} />}
          <Outlet />
        </main>
      </div>
      {/* Students: today's new library announcements, shown once each when the portal opens. */}
      {user?.role === 'student' && <AnnouncementPopup notificationsPath={notificationsPath} />}
    </div>
  );
}
