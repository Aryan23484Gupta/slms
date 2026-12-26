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
  Clock,
  CreditCard,
  Flame,
  Gift,
  History,
  IdCard,
  Lock,
  Megaphone,
  Settings,
  Trophy,
  UserCog,
  UserRound,
  Wallet,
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
const PrivacyPolicy = page(() => import('../pages/legal/PrivacyPolicy.jsx'));
const DeleteAccountInfo = page(() => import('../pages/legal/DeleteAccount.jsx'));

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
const Expenses = page(() => import('../pages/librarian/Expenses.jsx'));
const PaymentVerification = page(() => import('../pages/librarian/PaymentVerification.jsx'));
const Reports = page(() => import('../pages/librarian/Reports.jsx'));
const Announcements = page(() => import('../pages/librarian/Announcements.jsx'));
const LibrarySettings = page(() => import('../pages/librarian/Settings.jsx'));
const LibrarianReferrals = page(() => import('../pages/librarian/Referrals.jsx'));

const StudentDashboard = page(() => import('../pages/student/Dashboard.jsx'));
const StudentProfilePage = page(() => import('../pages/student/Profile.jsx'));
const StudentMembership = page(() => import('../pages/student/Membership.jsx'));
const StudentAttendance = page(() => import('../pages/student/Attendance.jsx'));
const StudentStudyHours = page(() => import('../pages/student/StudyHours.jsx'));
const StudentStreak = page(() => import('../pages/student/Streak.jsx'));
const StudentLeaderboard = page(() => import('../pages/student/Leaderboard.jsx'));
const StudentSeat = page(() => import('../pages/student/Seat.jsx'));
const StudentLocker = page(() => import('../pages/student/Locker.jsx'));
const StudentPayments = page(() => import('../pages/student/Payments.jsx'));
const StudentLibrary = page(() => import('../pages/student/LibraryInfo.jsx'));
const StudentIdCard = page(() => import('../pages/student/IdCard.jsx'));
const StudentReferrals = page(() => import('../pages/student/Referrals.jsx'));
const StudentAnnouncementsPage = page(() => import('../pages/student/Announcements.jsx'));

const AdminLibraries = page(() => import('../pages/admin/Libraries.jsx'));
const AdminAds = page(() => import('../pages/admin/Ads.jsx'));
const AdminLibrarians = page(() => import('../pages/admin/Librarians.jsx'));
const AdminLibrarianDetails = page(() => import('../pages/admin/Librarians.jsx').then((m) => ({ default: m.AdminLibrarianDetails })));
const Notifications = page(() => import('../pages/shared/Notifications.jsx'));
const Account = page(() => import('../pages/shared/Account.jsx'));

// Sidebar keeps only pages the dashboard does not already open (cards, Check-in desk button, header title, bell,
// announcement icon).
const LIBRARIAN_NAV = [
  { to: '/librarian/memberships', label: 'Memberships & Payments', icon: IdCard },
  { to: '/librarian/payments', label: 'Payments', icon: CreditCard, end: true, match: ['/librarian/revenue'] },
  { to: '/librarian/expenses', label: 'Expenses & Profit', icon: Wallet },
  { to: '/librarian/verify', label: 'Verify ID card', icon: BadgeCheck },
  { to: '/librarian/reports', label: 'Reports', icon: BarChart3 },
  { to: '/librarian/referrals', label: 'Refer & earn', icon: Gift },
  { to: '/librarian/settings', label: 'Settings', icon: Settings },
];

// Student sidebar order as requested: study streak and Top 10, seat, locker, payments, membership history, library info, then the rest.
const STUDENT_NAV = [
  { to: '/student/streak', label: 'My study streak', icon: Flame },
  { to: '/student/leaderboard', label: 'Top 10', icon: Trophy },
  { to: '/student/seat', label: 'My seat', icon: Armchair },
  { to: '/student/locker', label: 'Locker', icon: Lock },
  { to: '/student/payments', label: 'Payments & receipts', icon: CreditCard },
  { to: '/student/membership', label: 'Membership history', icon: History },
  { to: '/student/library', label: 'Library info', icon: BookOpenCheck },
  { to: '/student/attendance', label: 'Attendance History', icon: CalendarCheck },
  { to: '/student/study-hours', label: 'Study Hours', icon: Clock },
  { to: '/student/profile', label: 'My Profile', icon: UserRound },
];

const ADMIN_NAV = [
  { to: '/admin/libraries', label: 'Library approvals', icon: Building2 },
  { to: '/admin/librarians', label: 'Librarians', icon: UserCog },
  { to: '/admin/ads', label: 'Ads', icon: Megaphone },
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
          <Route path="privacy" element={<PrivacyPolicy />} />
          <Route path="delete-account" element={<DeleteAccountInfo />} />
        </Route>

        {/* ID card QR links (".../verify/<token>") open the librarian-only check after login. */}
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
          <Route path="expenses" element={<Expenses />} />
          <Route path="verify" element={<VerifyCard />} />
          <Route path="verify/:token" element={<VerifyCard />} />
          <Route path="reports" element={<Reports />} />
          <Route path="announcements" element={<Announcements />} />
          <Route path="referrals" element={<LibrarianReferrals />} />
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
          <Route path="streak" element={<StudentStreak />} />
          <Route path="leaderboard" element={<StudentLeaderboard />} />
          <Route path="seat" element={<StudentSeat />} />
          <Route path="locker" element={<StudentLocker />} />
          <Route path="referrals" element={<StudentReferrals />} />
          <Route path="payments" element={<StudentPayments />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="announcements" element={<StudentAnnouncementsPage />} />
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
          <Route path="librarians" element={<AdminLibrarians />} />
          <Route path="librarians/:id" element={<AdminLibrarianDetails />} />
          <Route path="ads" element={<AdminAds />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="account" element={<Account />} />
        </Route>

        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
