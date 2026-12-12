import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, Mail, Menu, Moon, Phone, Sun, UserCog } from 'lucide-react';
import { assetUrl } from '../services/api.js';
import { initials } from '../utils/format.js';
import { APP_NAME } from '../utils/constants.js';
import { useTheme } from '../utils/theme.js';
import NotificationBell from '../components/NotificationBell.jsx';
import AnnouncementButton from '../components/AnnouncementButton.jsx';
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

/** Library logo (or its initials) - librarians show this instead of a personal photo. */
function LibraryLogo({ library, size = 'size-10' }) {
  const url = assetUrl(library?.logo);
  if (url) return <img src={url} alt={library?.name || 'Library logo'} className={`${size} shrink-0 rounded-full object-cover ring-1 ring-slate-200`} />;
  return (
    <span className={`${size} inline-flex shrink-0 items-center justify-center rounded-full bg-blue-50 text-sm font-semibold text-primary ring-1 ring-blue-100`} aria-hidden>
      {initials(library?.name) || 'L'}
    </span>
  );
}

/** Avatar (librarians: library logo) + name in the top bar; opens the profile/settings page. */
function UserChip({ profilePath }) {
  const { user, library } = useAuth();
  const body = (
    <>
      {user?.role === 'librarian' && library ? <LibraryLogo library={library} size="size-8" /> : <Avatar src={user?.avatar} name={user?.name} size="sm" />}
      <span className="max-w-28 truncate text-sm font-medium text-slate-700 sm:max-w-40">{user?.name}</span>
    </>
  );
  if (!profilePath) return <div className="flex items-center gap-2 p-1 pr-2">{body}</div>;
  return (
    <Link to={profilePath} className="flex min-w-0 items-center gap-2 rounded-lg p-1 pr-2 hover:bg-slate-100" title="Profile & settings">
      {body}
    </Link>
  );
}

/**
 * Picks the one nav item that best matches the current URL: same path (or a nested path under it,
 * unless `end`), every query param the item sets must match, and the longest/most specific match wins.
 * `match` lists extra parent paths that belong to the item (for example revenue under payments).
 */
function activeItemKey(nav, location) {
  const here = new URLSearchParams(location.search);
  let best = null;
  let bestScore = -1;
  nav.forEach((item) => {
    const [path, query = ''] = item.to.split('?');
    const paths = [path, ...(item.match || [])];
    const pathHit = paths.find((p) => location.pathname === p || (!item.end && location.pathname.startsWith(`${p}/`)));
    if (!pathHit) return;
    const wanted = [...new URLSearchParams(query).entries()];
    if (!wanted.every(([k, v]) => here.get(k) === v)) return;
    const score = (pathHit === path ? 1000 : 0) + pathHit.length * 10 + wanted.length;
    if (score > bestScore) {
      best = item.to;
      bestScore = score;
    }
  });
  return best;
}

/** Sidebar colours. In dark mode the global dark palette (index.css) turns these dark. */
const t = {
  aside: 'bg-white text-slate-900 border-r border-slate-200',
  ringOffset: 'ring-offset-white',
  name: 'text-slate-900',
  meta: 'text-slate-500',
  faint: 'text-slate-400',
  divider: 'border-slate-200',
  close: 'text-slate-500 hover:bg-slate-100 hover:text-slate-800',
  outline: 'border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50',
  item: 'text-slate-700 hover:bg-slate-100 hover:text-slate-900',
  logout: 'text-slate-600 hover:bg-red-50 hover:text-danger',
};

/** Sidebar + top bar shell shared by the librarian, student and admin portals. */
export default function DashboardLayout({ nav, notificationsPath, profilePath, showLibraryBanner = false }) {
  const { user, library, signOut } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => setMobileOpen(false), [location.pathname, location.search]);
  useEffect(() => {
    if (!mobileOpen) return undefined;
    const onKey = (e) => e.key === 'Escape' && setMobileOpen(false);
    document.addEventListener('keydown', onKey);
    // Stop the page behind the open drawer from scrolling on phones.
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [mobileOpen]);

  const [theme, setTheme] = useTheme();
  const isLibrarian = user?.role === 'librarian' && Boolean(library);
  // Librarians: the library (logo + name) comes first, the owner's name under it.
  const headline = isLibrarian ? library.name : user?.name;
  const activeKey = activeItemKey(nav, location);
  const title = library?.name || APP_NAME;

  const logout = async () => {
    await signOut();
    navigate('/', { replace: true });
  };

  return (
    <div className="min-h-screen overflow-x-hidden lg:pl-72">
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 max-w-[85vw] flex-col ${t.aside} shadow-2xl transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform motion-reduce:transition-none lg:translate-x-0 lg:shadow-none ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}
        aria-label="Main navigation"
      >
        {/* Theme switch: one icon in the corner (moon = switch to dark, sun = switch to light). */}
        <button
          type="button"
          className={`absolute top-3 right-3 rounded-lg p-1.5 transition-colors ${t.close}`}
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
        >
          {theme === 'dark' ? <Sun className="size-5" /> : <Moon className="size-5" />}
        </button>
        <div className={`border-b px-5 pt-6 pb-5 ${t.divider}`}>
          <div className="flex items-center gap-3 pr-8">
            <span className={`rounded-full ring-2 ring-primary/70 ring-offset-2 ${t.ringOffset}`}>
              {isLibrarian ? <LibraryLogo library={library} /> : <Avatar src={user?.avatar} name={user?.name} size="md" />}
            </span>
            <div className="min-w-0">
              <p className={`truncate text-sm font-semibold ${t.name}`} title={headline}>
                {headline}
              </p>
              {isLibrarian && user?.name && (
                <p className={`truncate text-xs font-medium ${t.meta}`} title={user.name}>
                  {user.name}
                </p>
              )}
              {user?.email && (
                <p className={`flex items-center gap-1.5 truncate text-xs ${t.meta}`} title={user.email}>
                  <Mail className="size-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{user.email}</span>
                </p>
              )}
              {user?.mobile && (
                <p className={`flex items-center gap-1.5 truncate text-xs ${t.meta}`}>
                  <Phone className="size-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{user.mobile}</span>
                </p>
              )}
            </div>
          </div>
          {profilePath && (
            <Link to={profilePath} className={`mt-4 flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${t.outline}`}>
              <UserCog className="size-4" aria-hidden /> Profile & settings
            </Link>
          )}
          {library && !isLibrarian && (
            <p className={`mt-3 truncate text-[11px] ${t.faint}`} title={library.name}>
              {library.name}
              {library.libraryId ? ` · ${library.libraryId}` : ''}
            </p>
          )}
        </div>
        <nav className="flex-1 space-y-1 overflow-x-hidden overflow-y-auto overscroll-contain px-3 py-4">
          {nav.map((item) => {
            const active = item.to === activeKey;
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${active ? 'bg-primary text-white shadow-sm' : t.item}`}
              >
                <item.icon className="size-5 shrink-0" strokeWidth={1.75} aria-hidden />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="p-3">
          <button type="button" onClick={logout} className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${t.logout}`}>
            <LogOut className="size-5" strokeWidth={1.75} /> Logout
          </button>
        </div>
      </aside>
      <div
        className={`fixed inset-0 z-30 bg-slate-900/50 transition-opacity duration-300 lg:hidden ${mobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
        onClick={() => setMobileOpen(false)}
        aria-hidden
      />

      <div className="flex min-h-screen flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b border-slate-200 bg-white/95 px-3 backdrop-blur sm:gap-3 sm:px-4 lg:px-8">
          <button type="button" className="rounded-lg p-2 text-slate-700 hover:bg-slate-100 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu" aria-expanded={mobileOpen}>
            <Menu className="size-6" />
          </button>
          <Link to={homeFor(user?.role)} className="min-w-0 flex-1 truncate text-base font-semibold text-slate-900" title={title}>
            {title}
          </Link>
          {/* Library announcements (megaphone) sit left of the bell; the bell shows everything else. */}
          <AnnouncementButton role={user?.role} />
          <NotificationBell pagePath={notificationsPath} />
          <UserChip profilePath={profilePath} />
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 lg:px-8">
          {showLibraryBanner && <LibraryStatusBanner library={library} />}
          <Outlet />
        </main>
      </div>
      {/* Students: today's new library announcements, shown once each when the portal opens. */}
      {user?.role === 'student' && <AnnouncementPopup />}
    </div>
  );
}
