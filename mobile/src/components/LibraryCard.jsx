import { Image, Pressable, StyleSheet, View } from 'react-native';
import { assetUrl } from '../api/client';
import { colors, radius } from '../theme';
import { formatCurrency, initials } from '../lib/format';
import { ArmchairIcon, MapPinIcon } from './icons';
import { AppText, Badge } from './ui';

export function LibraryLogo({ library, size = 48 }) {
  const url = assetUrl(library?.logo);
  if (url) return <Image source={{ uri: url }} style={[styles.logo, { width: size, height: size }]} accessibilityIgnoresInvertColors />;
  return (
    <View style={[styles.logo, styles.logoFallback, { width: size, height: size }]}>
      <AppText style={{ color: colors.primaryDark, fontWeight: '700', fontSize: size * 0.34 }}>{initials(library?.name) || 'L'}</AppText>
    </View>
  );
}

export function placeOf(library) {
  return [library?.city?.name, library?.state?.name].filter(Boolean).join(', ');
}

export function LibraryCard({ library, onPress }) {
  const seats = library.seatSummary || {};
  const minPrice = library.planSummary?.minPrice;
  const facilities = library.facilities || [];
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${library.name}, ${placeOf(library)}`} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={styles.top}>
        <LibraryLogo library={library} />
        <View style={styles.flex}>
          <AppText variant="heading" numberOfLines={2}>
            {library.name}
          </AppText>
          <View style={styles.row}>
            <MapPinIcon color={colors.faint} size={14} />
            <AppText variant="small" numberOfLines={1} style={styles.flex}>
              {library.address ? `${library.address}, ` : ''}
              {placeOf(library)}
            </AppText>
          </View>
        </View>
      </View>
      <View style={styles.badges}>
        {library.is24x7 ? <Badge tone="violet">Open 24x7</Badge> : library.isOpenNow !== undefined ? <Badge tone={library.isOpenNow ? 'green' : 'gray'} dot>{library.isOpenNow ? 'Open now' : 'Closed now'}</Badge> : null}
        {seats.total ? (
          <View style={styles.row}>
            <ArmchairIcon color={colors.muted} size={14} />
            <AppText variant="small">
              <AppText variant="small" weight="700" color={colors.ink}>
                {seats.available || 0}
              </AppText>{' '}
              of {seats.total} seats free
            </AppText>
          </View>
        ) : null}
        {minPrice !== undefined && minPrice !== null ? (
          <AppText variant="small">
            from{' '}
            <AppText variant="small" weight="700" color={colors.ink}>
              {formatCurrency(minPrice)}
            </AppText>
          </AppText>
        ) : null}
      </View>
      {facilities.length ? (
        <AppText variant="tiny" numberOfLines={1}>
          {facilities.slice(0, 4).join(' · ')}
          {facilities.length > 4 ? ` · +${facilities.length - 4} more` : ''}
        </AppText>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 10 },
  pressed: { backgroundColor: colors.divider },
  top: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 6 },
  logo: { borderRadius: 12, backgroundColor: colors.divider },
  logoFallback: { backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
});
