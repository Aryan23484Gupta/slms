import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import api from '../api/client';
import { colors } from '../theme';
import { XIcon } from './icons';
import { AppText, Segmented, SelectField } from './ui';

/*
 * Who and where a sponsor ad shows (same rules as the website):
 *  audience: students / librarians / both
 *  target:   All India, selected states, or selected districts (picked inside the chosen states)
 * The server checks the states and districts again and matches them to each library's location.
 */
export const AUDIENCE_OPTIONS = [
  { value: 'both', label: 'Both' },
  { value: 'students', label: 'Students' },
  { value: 'librarians', label: 'Librarians' },
];
const SCOPE_OPTIONS = [
  { value: 'all_india', label: 'All India' },
  { value: 'states', label: 'States' },
  { value: 'districts', label: 'Districts' },
];

let statesPromise = null;
const districtPromises = new Map();
const loadStates = () =>
  (statesPromise ||= api.get('/locations/states', { params: { country: 'IN' } }).then((r) => r.data.data || []).catch((e) => {
    statesPromise = null;
    throw e;
  }));
const loadDistricts = (stateId) => {
  if (!districtPromises.has(stateId)) {
    districtPromises.set(
      stateId,
      api.get(`/locations/cities/${stateId}`).then((r) => r.data.data || []).catch((e) => {
        districtPromises.delete(stateId);
        throw e;
      }),
    );
  }
  return districtPromises.get(stateId);
};

/** "All India", "Bihar, Uttar Pradesh" or "Buxar, Patna" for an ad from the list (populated names). */
export function adWhereLabel(ad) {
  if (!ad?.targetScope || ad.targetScope === 'all_india') return 'All India';
  const names = (list) => (list || []).map((x) => x?.name).filter(Boolean);
  const list = ad.targetScope === 'states' ? names(ad.targetStates) : names(ad.targetDistricts);
  return list.length ? `${list.slice(0, 3).join(', ')}${list.length > 3 ? ` +${list.length - 3}` : ''}` : ad.targetScope === 'states' ? 'Selected states' : 'Selected districts';
}

function Chip({ label, onRemove }) {
  return (
    <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={`Remove ${label}`} style={({ pressed }) => [styles.chip, pressed && styles.chipPressed]}>
      <AppText variant="small" color={colors.primaryDark}>
        {label}
      </AppText>
      <XIcon color={colors.primaryDark} size={14} />
    </Pressable>
  );
}

export function AdTargetPicker({ value, onChange }) {
  const { audience = 'both', targetScope = 'all_india', targetStates = [], targetDistricts = [] } = value;
  const [states, setStates] = useState([]);
  const [districts, setDistricts] = useState({});
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (targetScope === 'all_india') return;
    loadStates().then(setStates).catch(() => setFailed(true));
  }, [targetScope]);
  const statesKey = targetStates.join(',');
  useEffect(() => {
    if (targetScope !== 'districts') return undefined;
    let alive = true;
    Promise.all(targetStates.map((id) => loadDistricts(id).then((list) => [id, list])))
      .then((pairs) => alive && setDistricts(Object.fromEntries(pairs)))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetScope, statesKey]);

  const stateName = (id) => states.find((s) => s._id === id)?.name || 'State';
  const allDistricts = useMemo(() => targetStates.flatMap((sid) => (districts[sid] || []).map((d) => ({ ...d, stateId: sid }))), [targetStates, districts]);
  const districtName = (id) => allDistricts.find((d) => d._id === id)?.name || 'District';

  const addState = (id) => !targetStates.includes(id) && onChange({ targetStates: [...targetStates, id] });
  const removeState = (id) => {
    const drop = new Set((districts[id] || []).map((d) => d._id));
    onChange({ targetStates: targetStates.filter((x) => x !== id), targetDistricts: targetDistricts.filter((d) => !drop.has(d)) });
  };
  const setScope = (scope) => onChange({ targetScope: scope, ...(scope === 'all_india' ? { targetStates: [], targetDistricts: [] } : scope === 'states' ? { targetDistricts: [] } : {}) });

  return (
    <View style={styles.wrap}>
      <AppText weight="600">Show to</AppText>
      <Segmented options={AUDIENCE_OPTIONS} value={audience} onChange={(v) => onChange({ audience: v })} />
      <AppText variant="tiny" color={colors.muted}>
        Librarians with an active ad-free plan never see ads.
      </AppText>
      <AppText weight="600">Where</AppText>
      <Segmented options={SCOPE_OPTIONS} value={targetScope} onChange={setScope} />
      {failed ? <AppText variant="small" color={colors.danger}>Could not load states or districts. Close and open the form again.</AppText> : null}
      {targetScope !== 'all_india' ? (
        <>
          <SelectField
            label="Add a state"
            value=""
            placeholder="Choose a state"
            searchable
            loading={!states.length && !failed}
            options={states.filter((s) => !targetStates.includes(s._id)).map((s) => ({ value: s._id, label: s.name, keywords: (s.aliases || []).join(' ') }))}
            onChange={addState}
          />
          <View style={styles.chips}>
            {targetStates.map((id) => (
              <Chip key={id} label={stateName(id)} onRemove={() => removeState(id)} />
            ))}
          </View>
        </>
      ) : null}
      {targetScope === 'districts' ? (
        <>
          <SelectField
            label="Add a district"
            value=""
            placeholder={targetStates.length ? 'Choose a district' : 'Add a state first'}
            searchable
            disabled={!targetStates.length}
            options={allDistricts.filter((d) => !targetDistricts.includes(d._id)).map((d) => ({ value: d._id, label: d.name, hint: stateName(d.stateId) }))}
            onChange={(id) => onChange({ targetDistricts: [...targetDistricts, id] })}
          />
          <View style={styles.chips}>
            {targetDistricts.map((id) => (
              <Chip key={id} label={districtName(id)} onRemove={() => onChange({ targetDistricts: targetDistricts.filter((x) => x !== id) })} />
            ))}
          </View>
        </>
      ) : null}
      <AppText variant="tiny" color={colors.muted}>
        Matched to each library's registered state and city/district.
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16, backgroundColor: colors.primarySoft },
  chipPressed: { opacity: 0.7 },
});
