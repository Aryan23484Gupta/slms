import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useDebounce, useFetch } from '../hooks/useFetch';
import { colors } from '../theme';
import { SearchIcon } from './icons';
import { AppText, Avatar, Badge, Button, Sheet, StatusBadge, TextField } from './ui';

/** Manual check-in/out: find a student by name, member number or mobile. */
export function StudentSearchSheet({ visible, onClose, onAction, busyId, title = 'Find a student', subtitle = 'Check a student in or out without a QR code.', actionLabel }) {
  const [query, setQuery] = useState('');
  const q = useDebounce(query.trim(), 300);
  const { data: results, loading, error } = useFetch(visible ? '/students/search' : null, { q });

  return (
    <Sheet visible={visible} onClose={onClose} title={title} subtitle={subtitle}>
      <TextField value={query} onChangeText={setQuery} placeholder="Name, member no. or mobile" icon={SearchIcon} autoCorrect={false} autoFocus accessibilityLabel="Search students" />
      {loading && !results ? <ActivityIndicator color={colors.primary} /> : null}
      {error ? <AppText variant="small" color={colors.dangerText}>{error}</AppText> : null}
      {results?.length === 0 ? <AppText variant="small">No active students match "{q}".</AppText> : null}
      {(results || []).map((s) => (
        <View key={s._id} style={styles.row}>
          <Avatar uri={s.avatar} name={s.name} size={40} />
          <View style={styles.flex}>
            <AppText variant="subheading" numberOfLines={1}>
              {s.name}
            </AppText>
            <AppText variant="small" numberOfLines={1}>
              #{s.memberNo} · {s.mobile}
            </AppText>
            <View style={styles.badges}>
              <StatusBadge status={s.membership?.status || 'none'} />
              {s.isPresent ? <Badge tone="green">Inside</Badge> : null}
            </View>
          </View>
          {actionLabel ? (
            <Button size="sm" onPress={() => onAction(s)}>
              {actionLabel}
            </Button>
          ) : (
            <Button size="sm" variant={s.isPresent ? 'secondary' : 'primary'} loading={busyId === s._id} onPress={() => onAction(s, s.isPresent ? 'check-out' : 'check-in')}>
              {s.isPresent ? 'Check out' : 'Check in'}
            </Button>
          )}
        </View>
      ))}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  badges: { flexDirection: 'row', gap: 6, marginTop: 2 },
});
