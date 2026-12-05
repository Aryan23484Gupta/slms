import { StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../../../theme';
import { useFetch } from '../../../hooks/useFetch';
import { KEYS, storage } from '../../../lib/storage';
import { Building2Icon } from '../../../components/icons';
import { ContactCard, FacilitiesCard, HoursCard, LibraryHeader, PlansCard, RulesCard, SeatsCard } from '../../../components/LibraryInfo';
import { AppText, Banner, Button, EmptyState, ErrorState, Loading, Page, Screen } from '../../../components/ui';

export default function LibraryDetails() {
  const { id } = useLocalSearchParams();
  const insets = useSafeAreaInsets();
  const { data: library, loading, error, refresh, refreshing } = useFetch(`/libraries/${encodeURIComponent(id)}`);

  if (loading && !library) return <Loading />;
  if (error && !library) {
    const missing = /not found/i.test(error);
    return missing ? (
      <EmptyState icon={Building2Icon} title="Library not found" message="Check the code, or find your library by state and district." action={<Button onPress={() => router.replace('/find-library')}>Find a library</Button>} />
    ) : (
      <ErrorState message={error} onRetry={refresh} />
    );
  }
  const choose = async (path) => {
    await storage.setJSON(KEYS.lastLibrary, { _id: library._id, name: library.name });
    router.push({ pathname: path, params: { library: library._id } });
  };
  const canJoin = library.settings?.allowStudentSignup !== false;

  return (
    <Page>
      <Screen onRefresh={refresh} refreshing={refreshing} contentStyle={{ paddingBottom: 140 + insets.bottom }}>
        <LibraryHeader library={library} />
        {library.description ? <AppText>{library.description}</AppText> : null}
        {library.status && library.status !== 'approved' ? <Banner tone="warning" title="Preview" message="This library is waiting for approval and is not listed yet." /> : null}
        <ContactCard library={library} />
        <SeatsCard library={library} />
        <PlansCard plans={library.plans} payments={library.payments} />
        <FacilitiesCard library={library} />
        <HoursCard library={library} />
        <RulesCard library={library} />
      </Screen>
      <View style={[styles.actions, { paddingBottom: insets.bottom + 12 }]}>
        <Button variant={canJoin ? 'secondary' : 'primary'} onPress={() => choose('/student-login')} style={styles.flex}>
          Sign in
        </Button>
        {canJoin ? (
          <Button onPress={() => choose('/student-signup')} style={styles.flex}>
            Join library
          </Button>
        ) : null}
      </View>
      {!canJoin ? (
        <AppText variant="tiny" align="center" style={[styles.note, { bottom: insets.bottom + 72 }]}>
          This library adds new students at the desk.
        </AppText>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  actions: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 12, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  note: { position: 'absolute', left: 16, right: 16 },
});
