import { useAuth } from '../../context/AuthContext.jsx';
import { useFetch } from '../../hooks/useFetch.js';
import { ErrorState, PageHeader, PageLoader } from '../../components/ui/index.js';
import { LibraryInfo } from '../library/LibraryDetails.jsx';
import AdSlot from '../../components/AdSlot.jsx';

export default function StudentLibrary() {
  const { library: summary } = useAuth();
  const { data: library, loading, error, refetch } = useFetch(summary?._id ? `/libraries/${summary._id}` : null);
  const seats = useFetch(summary?._id ? `/libraries/${summary._id}/seats` : null);
  if (loading && !library) return <PageLoader />;
  if (error && !library) return <ErrorState message={error} onRetry={refetch} />;
  if (!library) return null;
  return (
    <>
      <PageHeader title={library.name} description={[library.city?.name, library.state?.name].filter(Boolean).join(', ')} />
      <LibraryInfo library={library} seats={seats.data} />
      <AdSlot placement="student_library" />
    </>
  );
}
