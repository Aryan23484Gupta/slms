import { PageHeader } from '../../components/ui/index.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { DeleteAccountCard, PasswordForm, ProfileForm } from '../shared/Account.jsx';

export default function StudentProfilePage() {
  const { user } = useAuth();
  return (
    <>
      <PageHeader title="My profile" description={`Member no. ${user?.memberNo ?? '-'} · Your account is linked to one library.`} />
      <div className="grid gap-5 lg:grid-cols-2">
        <ProfileForm />
        <PasswordForm />
        <DeleteAccountCard />
      </div>
    </>
  );
}
