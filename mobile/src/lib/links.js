// Notifications carry web paths (they are shared with the web app and emails).
// These map them to screens in the mobile app.

const STUDENT_ROUTES = [
  ['/student/dashboard', '/student'],
  ['/student/membership', '/student/membership'],
  ['/student/payments', '/student/payments'],
  ['/student/attendance', '/student/attendance'],
  ['/student/study-hours', '/student/attendance'],
  ['/student/seat', '/student/seat'],
  ['/student/library', '/student/library'],
  ['/student/notifications', '/student/notifications'],
  ['/student/profile', '/student/profile'],
  ['/student/id-card', '/student/id-card'],
];

const LIBRARIAN_ROUTES = [
  ['/librarian/dashboard', '/librarian'],
  ['/librarian/payments', '/librarian/payments'],
  ['/librarian/payments/verification', '/librarian/verification'],
  ['/librarian/memberships', '/librarian/requests'],
  ['/librarian/attendance', '/librarian/inside'],
  ['/librarian/students', '/librarian/students'],
  ['/librarian/notifications', '/librarian/notifications'],
];

/** Returns the app route for a notification link, or null when the screen exists only on the web. */
export function appRouteFor(link, role) {
  if (!link || typeof link !== 'string') return null;
  const path = link.split(/[?#]/)[0].replace(/\/+$/, '');
  if (role === 'librarian') {
    const student = path.match(/^\/librarian\/students\/([a-f\d]{24})$/i);
    if (student) return `/librarian/student/${student[1]}`;
  }
  const table = role === 'student' ? STUDENT_ROUTES : role === 'librarian' ? LIBRARIAN_ROUTES : [];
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
