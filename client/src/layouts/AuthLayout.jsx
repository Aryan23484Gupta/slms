import { Link, Outlet } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import Logo from '../components/Logo.jsx';
import { Avatar, Button } from '../components/ui/index.js';
import { homeFor, useAuth } from '../context/AuthContext.jsx';

export default function AuthLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-5">
        <Logo />
        <Link to="/" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
          <ArrowLeft className="size-4" /> Home
        </Link>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-4 pb-12 sm:pt-8">
        <Outlet />
      </main>
    </div>
  );
}

export function AuthCard({ title, subtitle, children, wide = false, footer }) {
  return (
    <div className={`w-full ${wide ? 'max-w-3xl' : 'max-w-md'}`}>
      <div className="card p-6 sm:p-8">
        <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
        <div className="mt-6">{children}</div>
      </div>
      {footer && <div className="mt-4 text-center text-sm text-slate-500">{footer}</div>}
    </div>
  );
}

/** Shown instead of a login/signup form when someone is already signed in. */
export function GuestOnly({ children }) {
  const { user, loading, signOut } = useAuth();
  if (loading) return null;
  if (!user) return children;
  return (
    <AuthCard title="You're already signed in" subtitle="Continue to your dashboard, or sign out to use a different account.">
      <div className="flex items-center gap-3 rounded-lg bg-slate-50 p-3">
        <Avatar src={user.avatar} name={user.name} />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-slate-900">{user.name}</p>
          <p className="truncate text-xs text-slate-500">
            {user.email} · {user.role}
          </p>
        </div>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={signOut}>
          Sign out
        </Button>
        <Button as={Link} to={homeFor(user.role)}>
          Dashboard
        </Button>
      </div>
    </AuthCard>
  );
}
