import { StaffLoginForm } from './LibrarianLogin.jsx';

export default function AdminLogin() {
  return (
    <StaffLoginForm
      endpoint="/auth/admin/login"
      home="/admin/libraries"
      identifierLabel="Email"
      forgotRole="admin"
      title="Platform admin"
      subtitle="Review and approve library registrations."
    />
  );
}
