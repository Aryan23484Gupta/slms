import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { colors } from '../../theme';
import { useDebounce, useFetch, usePagedList } from '../../hooks/useFetch';
import { KEYS, storage } from '../../lib/storage';
import { HashIcon, MapPinIcon, SearchIcon } from '../../components/icons';
import { LibraryCard } from '../../components/LibraryCard';
import { AppText, Button, EmptyState, ErrorState, Page, SelectField, TextField } from '../../components/ui';
import { KeyboardScrollContext, useKeyboardAwareScroll } from '../../components/ui/KeyboardAware';

export default function FindLibrary() {
  const [stateId, setStateId] = useState('');
  const [cityId, setCityId] = useState('');
  const [searchText, setSearchText] = useState('');
  const [code, setCode] = useState('');
  const restored = useRef(false);
  const kb = useKeyboardAwareScroll();
  const search = useDebounce(searchText.trim(), 400);

  const states = useFetch('/locations/states');
  const cities = useFetch(stateId ? `/locations/cities/${stateId}` : null);

  // Start where the student left off last time.
  useEffect(() => {
    storage.getJSON(KEYS.lastLocation).then((saved) => {
      if (restored.current) return;
      restored.current = true;
      if (saved?.stateId) {
        setStateId(saved.stateId);
        setCityId(saved.cityId || '');
      }
    });
  }, []);

  useEffect(() => {
    if (stateId) storage.setJSON(KEYS.lastLocation, { stateId, cityId });
  }, [stateId, cityId]);

  const isPin = /^\d{3,6}$/.test(search);
  const ready = Boolean(stateId || isPin || search.length >= 2);
  const params = useMemo(
    () => ({ stateId: stateId || undefined, cityId: cityId || undefined, search: !isPin && search ? search : undefined, pincode: isPin ? search : undefined }),
    [stateId, cityId, search, isPin],
  );
  const list = usePagedList('/libraries', params, { limit: 12, enabled: ready });

  const stateOptions = useMemo(
    () => (states.data || []).map((s) => ({ value: s._id, label: s.name, keywords: (s.aliases || []).join(' '), hint: s.type === 'union_territory' ? 'Union territory' : undefined })),
    [states.data],
  );
  const cityOptions = useMemo(() => [{ value: '', label: 'All districts' }, ...(cities.data || []).map((c) => ({ value: c._id, label: c.name }))], [cities.data]);

  const openByCode = () => {
    const value = code.trim().toUpperCase();
    if (value.length >= 4) router.push(`/library/${encodeURIComponent(value)}`);
  };

  const header = (
    <View style={styles.filters}>
      <SelectField
        label="State / Union territory"
        value={stateId}
        options={stateOptions}
        onChange={(v) => {
          setStateId(v);
          setCityId('');
        }}
        placeholder="Choose your state"
        searchable
        loading={states.loading && !states.data}
        error={states.error && !states.data ? states.error : undefined}
      />
      <SelectField label="District / City" value={cityId} options={cityOptions} onChange={setCityId} placeholder="All districts" searchable disabled={!stateId} loading={cities.loading && !cities.data} error={cities.error && !cities.data ? cities.error : undefined} />
      <TextField value={searchText} onChangeText={setSearchText} placeholder="Library name or PIN code" icon={SearchIcon} autoCorrect={false} returnKeyType="search" accessibilityLabel="Search by library name or PIN code" />
      {ready && list.total > 0 ? (
        <AppText variant="small">
          {list.total} {list.total === 1 ? 'library' : 'libraries'} found
        </AppText>
      ) : null}
    </View>
  );

  const codeBox = (
    <View style={styles.codeBox}>
      <AppText variant="subheading">Have a library code?</AppText>
      <AppText variant="small">Your library can share its 6-character join code or Library ID.</AppText>
      <View style={styles.codeRow}>
        <TextField value={code} onChangeText={setCode} placeholder="e.g. HQ7K2M" autoCapitalize="characters" autoCorrect={false} icon={HashIcon} style={styles.flex} onSubmitEditing={openByCode} returnKeyType="go" accessibilityLabel="Library code" />
        <Button onPress={openByCode} disabled={code.trim().length < 4} style={styles.codeButton}>
          Open
        </Button>
      </View>
    </View>
  );

  let empty;
  if (!ready) empty = <EmptyState icon={MapPinIcon} title="Choose your state to see libraries" message="Or search by library name or PIN code." />;
  else if (list.error && !list.items.length) empty = <ErrorState message={list.error} onRetry={list.retry} />;
  else if (list.loading) empty = <ActivityIndicator color={colors.primary} style={styles.spinner} />;
  else empty = <EmptyState icon={SearchIcon} title="No libraries found" message="Try another district, or search by name or PIN code." />;

  return (
    <Page>
      <KeyboardScrollContext.Provider value={kb.context}>
      <FlatList
        ref={kb.scrollRef}
        onScroll={kb.onScroll}
        scrollEventThrottle={kb.scrollEventThrottle}
        data={ready ? list.items : []}
        keyExtractor={(item) => item._id}
        renderItem={({ item }) => <LibraryCard library={item} onPress={() => router.push(`/library/${item._id}`)} />}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={
          <View style={styles.footer}>
            {ready && list.loading && list.items.length ? <ActivityIndicator color={colors.primary} /> : null}
            {ready && list.error && list.items.length ? <Button variant="secondary" size="sm" onPress={list.retry}>Load more</Button> : null}
            {codeBox}
          </View>
        }
        onEndReached={list.loadMore}
        onEndReachedThreshold={0.4}
        refreshing={list.refreshing}
        onRefresh={ready ? list.refresh : undefined}
        contentContainerStyle={[styles.content, kb.bottomSpace ? { paddingBottom: kb.bottomSpace + 24 } : null]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      />
      </KeyboardScrollContext.Provider>
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, gap: 12 },
  filters: { gap: 12, marginBottom: 4 },
  spinner: { marginTop: 32 },
  footer: { gap: 16, marginTop: 8, paddingBottom: 24 },
  codeBox: { gap: 6, padding: 16, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  codeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 4 },
  codeButton: { marginTop: 1 },
});
