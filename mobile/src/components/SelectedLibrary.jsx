import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { colors, radius } from '../theme';
import { useFetch } from '../hooks/useFetch';
import { KEYS, storage } from '../lib/storage';
import { LibraryLogo, placeOf } from './LibraryCard';
import { AppText, Skeleton } from './ui';

/** Resolves the library a student picked (from the route, or the last one used). */
export function useSelectedLibraryId(param) {
  const [id, setId] = useState(param || null);
  const [checked, setChecked] = useState(Boolean(param));
  useEffect(() => {
    if (param) return;
    storage.getJSON(KEYS.lastLibrary).then((saved) => {
      setId(saved?._id || null);
      setChecked(true);
    });
  }, [param]);
  return { libraryId: id, checked };
}

export function SelectedLibrary({ libraryId }) {
  const { data: library, error } = useFetch(libraryId ? `/libraries/${libraryId}` : null);
  return (
    <View style={styles.box}>
      {library ? <LibraryLogo library={library} size={40} /> : <Skeleton width={40} height={40} />}
      <View style={styles.flex}>
        <AppText variant="tiny">Your library</AppText>
        {library ? (
          <>
            <AppText variant="subheading" numberOfLines={1}>
              {library.name}
            </AppText>
            <AppText variant="tiny" numberOfLines={1}>
              {placeOf(library)}
            </AppText>
          </>
        ) : error ? (
          <AppText variant="small" color={colors.dangerText}>
            {error}
          </AppText>
        ) : (
          <Skeleton width="60%" />
        )}
      </View>
      <Pressable onPress={() => router.replace('/find-library')} accessibilityRole="button" hitSlop={10}>
        <AppText variant="small" weight="600" color={colors.primary}>
          Change
        </AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 1 },
  box: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
});
