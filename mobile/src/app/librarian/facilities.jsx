import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { usePublicConfig } from '../../hooks/useFetch';
import { useLibrarySettings } from '../../hooks/useLibrarySettings';
import { colors, radius } from '../../theme';
import { CheckIcon, PlusIcon } from '../../components/icons';
import { AppText, Banner, Button, Card, ErrorState, Loading, Screen, TextField } from '../../components/ui';

const DEFAULT_FACILITIES = ['Air Conditioning', 'Wi-Fi', 'Power Backup', 'Charging Points', 'Lockers', 'CCTV', 'Drinking Water', 'Washroom', 'Parking', 'Newspapers'];

/** Facilities students can filter by, and the library rules shown on the public page. */
export default function FacilitiesAndRules() {
  const config = usePublicConfig();
  const { library, loading, error, refresh, refreshing, readOnly, save, saving } = useLibrarySettings();
  const [selected, setSelected] = useState([]);
  const [custom, setCustom] = useState('');
  const [rules, setRules] = useState('');
  useEffect(() => {
    if (!library) return;
    setSelected(library.facilities || []);
    setRules((library.rules || []).join('\n'));
  }, [library]);

  if (loading && !library) return <Loading />;
  if (error && !library) return <ErrorState message={error} onRetry={refresh} />;

  const all = [...new Set([...(config?.facilities || DEFAULT_FACILITIES), ...selected])];
  const toggle = (f) => !readOnly && setSelected((list) => (list.includes(f) ? list.filter((x) => x !== f) : [...list, f]));
  const add = () => {
    const v = custom.trim();
    if (v && !selected.includes(v)) setSelected((s) => [...s, v]);
    setCustom('');
  };
  const submit = () =>
    save({
      facilities: selected,
      rules: rules
        .split('\n')
        .map((r) => r.trim())
        .filter(Boolean)
        .slice(0, 30),
    });

  return (
    <Screen keyboard onRefresh={refresh} refreshing={refreshing}>
      {readOnly ? <Banner tone="info" message="Only the library owner can change these settings." /> : null}
      <Card title="Facilities" subtitle="Students can filter libraries by these.">
        <View style={styles.chips}>
          {all.map((f) => {
            const on = selected.includes(f);
            return (
              <Pressable key={f} onPress={() => toggle(f)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={[styles.chip, on && styles.chipOn]}>
                {on ? <CheckIcon color={colors.primaryDark} size={14} /> : null}
                <AppText variant="small" weight="600" color={on ? colors.primaryDark : colors.text}>
                  {f}
                </AppText>
              </Pressable>
            );
          })}
        </View>
        {!readOnly ? (
          <View style={styles.addRow}>
            <TextField value={custom} onChangeText={setCustom} placeholder="Add another facility" maxLength={40} style={styles.flex} accessibilityLabel="Custom facility" onSubmitEditing={add} returnKeyType="done" />
            <Button variant="secondary" icon={PlusIcon} onPress={add}>
              Add
            </Button>
          </View>
        ) : null}
      </Card>
      <Card title="Library rules" subtitle="One rule per line. Shown on your public page.">
        <TextField value={rules} onChangeText={setRules} multiline placeholder={'Keep phones on silent\nNo food in the study hall'} editable={!readOnly} accessibilityLabel="Library rules" />
      </Card>
      {!readOnly ? (
        <Button onPress={submit} loading={saving}>
          Save facilities & rules
        </Button>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
  addRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 12 },
});
