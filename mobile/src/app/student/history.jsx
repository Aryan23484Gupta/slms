import { useFetch } from '../../hooks/useFetch';
import { MembershipTimeline } from '../../components/MembershipTimeline';
import { Card, ErrorState, Loading, Screen } from '../../components/ui';
import { AdSlot } from '../../components/ads/AdSlot';

export default function StudentHistory() {
  const { data, loading, error, refresh, refreshing } = useFetch('/me/history', null, { refetchOnFocus: true });
  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorState message={error} onRetry={refresh} />;
  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <Card title="Membership history" subtitle="Plans, payments, plan changes and cancellations" flush>
        <MembershipTimeline events={data} />
      </Card>
      <AdSlot placement="student_history" />
    </Screen>
  );
}
