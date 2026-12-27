// Notifications carry web paths (they are shared with the web app and emails).
// These map them to screens in the mobile app.

const STUDENT_ROUTES = [
  ['/student/dashboard', '/student'],
  ['/student/membership', '/student/membership'],
  ['/student/payments', '/student/payments'],
  ['/student/attendance', '/student/attendance'],
  ['/student/study-hours', '/student/attendance'],
  ['/student/streak', '/student/streak'],
  ['/student/leaderboard', '/student/leaderboard'],
  ['/student/seat', '/student/seat'],
  ['/student/locker', '/student/locker'],
  ['/student/library', '/student/library'],
  ['/student/notifications', '/student/notifications'],
  ['/student/announcements', '/student/announcements'],
  ['/student/profile', '/student/profile'],
  ['/student/id-card', '/student/id-card'],
];

const LIBRARIAN_ROUTES = [
  ['/librarian/dashboard', '/librarian'],
  ['/librarian/payments', '/librarian/payments'],
  ['/librarian/payments/verification', '/librarian/verification'],
  ['/librarian/attendance', '/librarian/inside-now'],
  ['/librarian/students', '/librarian/students'],
  ['/librarian/notifications', '/librarian/notifications'],
  ['/librarian/seats', '/librarian/seats'],
  ['/librarian/lockers', '/librarian/lockers'],
  ['/librarian/reports', '/librarian/reports'],
  ['/librarian/announcements', '/librarian/announcements'],
  ['/librarian/settings', '/librarian/settings'],
  ['/librarian/verify', '/librarian/verify'],
];

const ADMIN_ROUTES = [
  ['/admin/libraries', '/admin'],
  ['/admin/notifications', '/admin/notifications'],
  ['/admin/account', '/admin/profile'],
];

/** Returns the app route for a notification link, or null when it has no matching screen. */
export function appRouteFor(link, role) {
  if (!link || typeof link !== 'string') return null;
  const path = link.split(/[?#]/)[0].replace(/\/+$/, '');
  if (role === 'librarian') {
    const student = path.match(/^\/librarian\/students\/([a-f\d]{24})$/i);
    if (student) return `/librarian/student/${student[1]}`;
    if (path === '/librarian/memberships') {
      const tab = link.match(/[?&]tab=([\w-]+)/)?.[1];
      if (tab === 'requests') return '/librarian/requests';
      if (tab === 'plans') return '/librarian/shifts';
      return tab === 'expiring' ? '/librarian/memberships?status=expiring' : '/librarian/memberships';
    }
  }
  const table = role === 'student' ? STUDENT_ROUTES : role === 'librarian' ? LIBRARIAN_ROUTES : role === 'admin' ? ADMIN_ROUTES : [];
  const hit = table.find(([prefix]) => path === prefix);
  return hit ? hit[1] : null;
}

/** Keeps a QR scanner from acting on the same code twice in a row. */
export function createScanGate(windowMs = 5000, now = () => Date.now()) {
  let last = { code: null, at: 0 };
  return (code) => {
    const t = now();
    if (code === last.code && t - last.at < windowMs) return false;
    last = { code, at: t };
    return true;
  };
}

/** Pulls the token out of a pasted password-reset link (".../reset-password?token=...") or a bare token. */
export function tokenFromResetLink(value) {
  const text = String(value || '').trim();
  const match = text.match(/[?&]token=([A-Za-z0-9_-]+)/);
  if (match) return match[1];
  return /^[A-Za-z0-9_-]{20,}$/.test(text) ? text : '';
}
