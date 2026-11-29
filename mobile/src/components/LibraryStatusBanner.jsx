import { Linking } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { WEB_URL } from '../config';
import { Banner, Button } from './ui';

/** Explains what a pending, rejected or suspended library can and cannot do. */
export function LibraryStatusBanner() {
  const { library } = useAuth();
  if (!library || (library.status === 'approved' && library.isActive !== false)) return null;
  const copy = {
    pending: ['Waiting for approval', "Students can't find or join your library until it's approved. You can set up plans and seats in the meantime."],
    rejected: ['Library not approved', 'Update your library details on the web dashboard to submit it again.'],
    suspended: ['Library suspended', 'Students cannot sign in and changes are blocked. Contact support.'],
  }[library.status] || ['Library inactive', 'Contact support for help.'];
  return (
    <Banner
      tone={library.status === 'pending' ? 'info' : 'danger'}
      title={copy[0]}
      message={copy[1]}
      action={
        WEB_URL && library.status === 'rejected' ? (
          <Button size="sm" variant="secondary" onPress={() => Linking.openURL(`${WEB_URL}/librarian/settings`)}>
            Open web dashboard
          </Button>
        ) : null
      }
    />
  );
}
