import { router, useLocalSearchParams } from 'expo-router';
import { useFetch } from '../../../hooks/useFetch';
import { ScanLineIcon } from '../../../components/icons';
import { VerifyResult } from '../../../components/VerifyResult';
import { Button, ErrorState, Loading, Screen } from '../../../components/ui';

/** Librarian only: result of scanning a card of this library's student (other libraries' cards are not found). */
export default function VerifyToken() {
  const { token } = useLocalSearchParams();
  const { data, loading, error, refresh, refreshing } = useFetch(token ? `/verify/${encodeURIComponent(token)}` : null);
  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      {loading && !data ? <Loading label="Checking the card" /> : null}
      {error && !data ? <ErrorState message={error} onRetry={refresh} /> : null}
      {data ? <VerifyResult data={data} /> : null}
      <Button variant="secondary" icon={ScanLineIcon} onPress={() => router.replace('/librarian/verify')}>
        Scan another card
      </Button>
    </Screen>
  );
}
