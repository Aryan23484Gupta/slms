import { Navigate, useLocation } from 'react-router-dom';
import { homeFor, useAuth } from '../context/AuthContext.jsx';
import { PageLoader } from '../components/ui/index.js';

const LOGIN_FOR = { librarian: '/librarian/login', student: '/libraries', admin: '/admin/login' };

/** Client-side guard for UX only - every API route is also protected on the server. */
export default function ProtectedRoute({ roles, children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PageLoader />;
  if (!user) return <Navigate to={LOGIN_FOR[roles?.[0]] || '/'} replace state={{ from: location.pathname }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  return children;
}
