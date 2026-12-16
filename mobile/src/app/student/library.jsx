import { useAuth } from '../../context/AuthContext';
import { useFetch } from '../../hooks/useFetch';
import { ContactCard, FacilitiesCard, HoursCard, LibraryHeader, PlansCard, RulesCard, SeatsCard } from '../../components/LibraryInfo';
import { AppText, ErrorState, Loading, Screen } from '../../components/ui';
import { AdSlot } from '../../components/ads/AdSlot';

export default function MyLibrary() {
  const { library: mine } = useAuth();
  const { data: library, loading, error, refresh, refreshing } = useFetch(mine?._id ? `/libraries/${mine._id}` : null);
  if (loading && !library) return <Loading />;
  if (error && !library) return <ErrorState message={error} onRetry={refresh} />;
  if (!library) return null;
  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <LibraryHeader library={library} />
      {library.description ? <AppText>{library.description}</AppText> : null}
      <ContactCard library={library} />
      <SeatsCard library={library} />
      <HoursCard library={library} />
      <FacilitiesCard library={library} />
      <RulesCard library={library} />
      <PlansCard plans={library.plans} payments={library.payments} />
      <AdSlot placement="student_library" />
    </Screen>
  );
}
