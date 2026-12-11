import { Fragment, lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import {
  BadgeCheck,
  Armchair,
  BarChart3,
  Bell,
  BookOpenCheck,
  Building2,
  CalendarCheck,
  CalendarClock,
  Clock,
  CreditCard,
  DoorOpen,
  Hourglass,
  House,
  IdCard,
  Lock,
  Megaphone,
  ScanLine,
  Settings,
  ShieldCheck,
  UserCheck,
  UserRound,
  Users,
} from 'lucide-react';
import PublicLayout from '../layouts/PublicLayout.jsx';
import AuthLayout, { GuestOnly } from '../layouts/AuthLayout.jsx';
import DashboardLayout from '../layouts/DashboardLayout.jsx';
import ProtectedRoute from './ProtectedRoute.jsx';
import { PageLoader } from '../components/ui/index.js';

const page = (loader) => lazy(loader);

const Landing = page(() => import('../pages/Landing.jsx'));
const NotFound = page(() => import('../pages/NotFound.jsx'));
const FindLibrary = page(() => import('../pages/library/FindLibrary.jsx'));
const LibraryDetails = page(() => import('../pages/library/LibraryDetails.jsx'));
const VerifyCard = page(() => import('../pages/verify/VerifyCard.jsx'));

const LibrarianLogin = page(() => import('../pages/auth/LibrarianLogin.jsx'));
const LibrarianSignup = page(() => import('../pages/auth/LibrarianSignup.jsx'));
const StudentLogin = page(() => import('../pages/auth/StudentLogin.jsx'));
const StudentSignup = page(() => import('../pages/auth/StudentSignup.jsx'));
const AdminLogin = page(() => import('../pages/auth/AdminLogin.jsx'));
const ForgotPassword = page(() => import('../pages/auth/ForgotPassword.jsx'));
const ResetPassword = page(() => import('../pages/auth/ResetPassword.jsx'));

const LibrarianDashboard = page(() => import('../pages/librarian/Dashboard.jsx'));
const Students = page(() => import('../pages/librarian/Students.jsx'));
const StudentProfile = page(() => import('../pages/librarian/StudentProfile.jsx'));
const AttendanceDesk = page(() => import('../pages/librarian/Attendance.jsx'));
const Seats = page(() => import('../pages/librarian/Seats.jsx'));
const Shifts = page(() => import('../pages/librarian/Shifts.jsx'));
const Lockers = page(() => import('../pages/librarian/Lockers.jsx'));
const Memberships = page(() => import('../pages/librarian/Memberships.jsx'));
const Payments = page(() => import('../pages/librarian/Payments.jsx'));
const Revenue = page(() => import('../pages/librarian/Revenue.jsx'));
const PaymentVerification = page(() => import('../pages/librarian/PaymentVerification.jsx'));
const Reports = page(() => import('../pages/librarian/Reports.jsx'));
const Announcements = page(() => import('../pages/librarian/Announcements.jsx'));
const LibrarySettings = page(() => import('../pages/librarian/Settings.jsx'));

const StudentDashboard = page(() => import('../pages/student/Dashboard.jsx'));
const StudentProfilePage = page(() => import('../pages/student/Profile.jsx'));
const StudentMembership = page(() => import('../pages/student/Membership.jsx'));
const StudentAttendance = page(() => import('../pages/student/Attendance.jsx'));
const StudentStudyHours = page(() => import('../pages/student/StudyHours.jsx'));
const StudentSeat = page(() => import('../pages/student/Seat.jsx'));
const StudentLocker = page(() => import('../pages/student/Locker.jsx'));
const StudentPayments = page(() => import('../pages/student/Payments.jsx'));
const StudentLibrary = page(() => import('../pages/student/LibraryInfo.jsx'));
const StudentIdCard = page(() => import('../pages/student/IdCard.jsx'));

const AdminLibraries = page(() => import('../pages/admin/Libraries.jsx'));
const Notifications = page(() => import('../pages/shared/Notifications.jsx'));
const Account = page(() => import('../pages/shared/Account.jsx'));

// Sidebar order: daily work first, then the rest of the existing pages.
// Free Locker is its own item (the existing lockers page), directly below Active Members.
const LIBRARIAN_NAV = [
  { to: '/librarian/dashboard', label: 'Home', icon: House, end: true },
  { to: '/librarian/attendance', label: 'Scan QR', icon: ScanLine },
  { to: '/librarian/attendance?view=inside', label: 'Inside', icon: DoorOpen },
  { to: '/librarian/students', label: 'Students', icon: Users },
  { to: '/librarian/students?membership=active', label: 'Active Members', icon: UserCheck },
  { to: '/librarian/lockers', label: 'Free Locker', icon: Lock },
  { to: '/librarian/memberships', label: 'Memberships & Payments', icon: IdCard },
  { to: '/librarian/memberships?tab=requests', label: 'Pending Applications', icon: Hourglass },
  { to: '/librarian/notifications', label: 'Notifications', icon: Bell },
  { to: '/librarian/payments', label: 'Payments', icon: CreditCard, end: true, match: ['/librarian/revenue'] },
  { to: '/librarian/payments/verification', label: 'Payment verification', icon: ShieldCheck },
  { to: '/librarian/seats', label: 'Seats', icon: Armchair },
  { to: '/librarian/shifts', label: 'Shift Management', icon: CalendarClock },
  { to: '/librarian/verify', label: 'Verify ID card', icon: BadgeCheck },
  { to: '/librarian/reports', label: 'Reports', icon: BarChart3 },
  { to: '/librarian/announcements', label: 'Announcements', icon: Megaphone },
  { to: '/librarian/settings', label: 'Settings', icon: Settings },
];

const STUDENT_NAV = [
  { to: '/student/dashboard', label: 'Home', icon: House },
  { to: '/student/profile', label: 'My Profile', icon: UserRound },
  { to: '/student/membership', label: 'My Membership', icon: IdCard },
  { to: '/student/id-card', label: 'ID card', icon: IdCard },
  { to: '/student/attendance', label: 'Attendance History', icon: CalendarCheck },
  { to: '/student/study-hours', label: 'Study Hours', icon: Clock },
  { to: '/student/seat', label: 'Seat Information', icon: Armchair },
  { to: '/student/locker', label: 'Locker', icon: Lock },
  { to: '/student/payments', label: 'Payment History', icon: CreditCard },
  { to: '/student/notifications', label: 'Notifications', icon: Bell },
  { to: '/student/library', label: 'Library Details', icon: BookOpenCheck },
];

const ADMIN_NAV = [
  { to: '/admin/libraries', label: 'Library approvals', icon: Building2 },
  { to: '/admin/notifications', label: 'Notifications', icon: Bell },
  { to: '/admin/account', label: 'Account', icon: UserRound },
];

/** Old/printed QR links: send signed-in librarians to the verify page inside their dashboard. */
function VerifyRedirect() {
  const { token } = useParams();
  return <Navigate to={token ? `/librarian/verify/${token}` : '/librarian/verify'} replace />;
}

/**
 * Students and Active Members are the same page with different filters. The page reads its filters
 * from the URL once, so remount it when the query changes (sidebar click while already on the page).
 */
function RemountOnQuery({ children }) {
  const { search } = useLocation();
  return <Fragment key={search}>{children}</Fragment>;
}

export default function AppRoutes() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<Landing />} />
          <Route path="libraries" element={<FindLibrary />} />
          <Route path="libraries/:id" element={<LibraryDetails />} />
        </Route>

        {/* ID card QR links (".../verify/<token>") open the librarian-only check after sign-in. */}
        <Route path="verify" element={<ProtectedRoute roles={['librarian']}><VerifyRedirect /></ProtectedRoute>} />
        <Route path="verify/:token" element={<ProtectedRoute roles={['librarian']}><VerifyRedirect /></ProtectedRoute>} />

        <Route element={<AuthLayout />}>
          <Route path="librarian/login" element={<GuestOnly><LibrarianLogin /></GuestOnly>} />
          <Route path="librarian/signup" element={<GuestOnly><LibrarianSignup /></GuestOnly>} />
          <Route path="student/login" element={<GuestOnly><StudentLogin /></GuestOnly>} />
          <Route path="student/signup" element={<GuestOnly><StudentSignup /></GuestOnly>} />
          <Route path="admin/login" element={<GuestOnly><AdminLogin /></GuestOnly>} />
          <Route path="forgot-password" element={<ForgotPassword />} />
          <Route path="reset-password" element={<ResetPassword />} />
        </Route>

        <Route
          path="librarian"
          element={
            <ProtectedRoute roles={['librarian']}>
              <DashboardLayout nav={LIBRARIAN_NAV} notificationsPath="/librarian/notifications" profilePath="/librarian/settings?tab=account" showLibraryBanner />
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<LibrarianDashboard />} />
          <Route path="attendance" element={<AttendanceDesk />} />
          <Route path="students" element={<RemountOnQuery><Students /></RemountOnQuery>} />
          <Route path="students/:id" element={<StudentProfile />} />
          <Route path="seats" element={<Seats />} />
          <Route path="shifts" element={<Shifts />} />
          <Route path="lockers" element={<Lockers />} />
          <Route path="memberships" element={<Memberships />} />
          <Route path="payments" element={<Payments />} />
          <Route path="payments/verification" element={<PaymentVerification />} />
          <Route path="revenue" element={<Revenue />} />
          <Route path="verify" element={<VerifyCard />} />
          <Route path="verify/:token" element={<VerifyCard />} />
          <Route path="reports" element={<Reports />} />
          <Route path="announcements" element={<Announcements />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="settings" element={<LibrarySettings />} />
        </Route>

        <Route
          path="student"
          element={
            <ProtectedRoute roles={['student']}>
              <DashboardLayout nav={STUDENT_NAV} notificationsPath="/student/notifications" profilePath="/student/profile" />
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<StudentDashboard />} />
          <Route path="profile" element={<StudentProfilePage />} />
          <Route path="membership" element={<StudentMembership />} />
          <Route path="id-card" element={<StudentIdCard />} />
          <Route path="attendance" element={<StudentAttendance />} />
          <Route path="study-hours" element={<StudentStudyHours />} />
          <Route path="seat" element={<StudentSeat />} />
          <Route path="locker" element={<StudentLocker />} />
          <Route path="payments" element={<StudentPayments />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="library" element={<StudentLibrary />} />
        </Route>

        <Route
          path="admin"
          element={
            <ProtectedRoute roles={['admin']}>
              <DashboardLayout nav={ADMIN_NAV} notificationsPath="/admin/notifications" profilePath="/admin/account" />
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate to="libraries" replace />} />
          <Route path="libraries" element={<AdminLibraries />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="account" element={<Account />} />
        </Route>

        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
