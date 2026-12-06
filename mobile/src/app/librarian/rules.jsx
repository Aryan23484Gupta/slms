import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import { usePublicConfig } from '../../hooks/useFetch';
import { useLibrarySettings } from '../../hooks/useLibrarySettings';
import { AppText, Banner, Button, Card, ErrorState, Loading, Screen, Segmented, TextField, Toggle } from '../../components/ui';

const SECTIONS = {
  seating: {
    title: 'Seating & entry',
    intro: 'How seats are allocated and who may enter.',
    fields: [
      {
        key: 'defaultSeatType',
        type: 'select',
        label: 'Default seat type for new plans',
        options: [
          { value: 'flexible', label: 'Flexible' },
          { value: 'fixed', label: 'Fixed seat' },
        ],
      },
      { key: 'autoAllocateSeat', type: 'toggle', label: 'Allocate a free seat at check-in', help: 'Flexible members get the first free seat; fixed members always get their reserved seat.' },
      { key: 'requireSeatForEntry', type: 'toggle', label: 'Block entry when no seat is free', help: 'If off, students can still check in without a seat when the hall is full.' },
      { key: 'requireActiveMembership', type: 'toggle', label: 'Require an active membership to enter', help: 'Recommended. Entry is refused when the membership has expired.' },
      { key: 'restrictToOpeningHours', type: 'toggle', label: 'Only allow check-in during opening hours' },
      { key: 'gracePeriodDays', type: 'number', label: 'Grace period after expiry (days)', min: 0, max: 30, help: 'Students can still enter for this many days after their plan ends.' },
      { key: 'maxSessionHours', type: 'number', label: 'Automatic check-out after (hours)', min: 1, max: 24, help: 'Closes visits when a student forgets to check out.' },
      { key: 'entryRules', type: 'text', label: 'Entry rules shown to students' },
    ],
  },
  policies: {
    title: 'Memberships & notifications',
    intro: 'Online registration, reminders and your membership policy.',
    fields: [
      { key: 'allowStudentSignup', type: 'toggle', label: 'Allow students to register online', help: 'If off, only you can register students.' },
      { key: 'expiryReminderDays', type: 'number', label: 'Send expiry reminder (days before)', min: 0, max: 30 },
      { key: 'notifyEmail', type: 'toggle', label: 'Send notifications by email', integration: 'email' },
      { key: 'notifySms', type: 'toggle', label: 'Send reminders by SMS', integration: 'sms' },
      { key: 'membershipPolicy', type: 'text', label: 'Membership & refund policy', help: 'Shown on your public page and to students when they choose a plan.' },
    ],
  },
};

/** Seating/entry rules or membership/notification policies (library.settings). */
export default function LibraryRules() {
  const { section = 'seating' } = useLocalSearchParams();
  const config = SECTIONS[section] || SECTIONS.seating;
  const navigation = useNavigation();
  const publicConfig = usePublicConfig();
  const { library, loading, error, refresh, refreshing, readOnly, save, saving, errors } = useLibrarySettings();
  const [values, setValues] = useState({});
  const [problem, setProblem] = useState('');
  useEffect(() => navigation.setOptions({ title: config.title }), [navigation, config.title]);
  useEffect(() => {
    if (library) setValues({ ...library.settings });
  }, [library]);

  if (loading && !library) return <Loading />;
  if (error && !library) return <ErrorState message={error} onRetry={refresh} />;

  const set = (k) => (v) => setValues((s) => ({ ...s, [k]: v }));
  const integrations = publicConfig?.integrations || {};
  const submit = () => {
    setProblem('');
    const out = {};
    for (const f of config.fields) {
      let v = values[f.key];
      if (f.type === 'number') {
        if (v === '' || v === undefined || v === null) continue;
        v = Number(v);
        if (!Number.isInteger(v) || v < f.min || v > f.max) return setProblem(`${f.label}: enter a whole number from ${f.min} to ${f.max}.`);
      }
      if (v !== undefined) out[f.key] = v;
    }
    return save({ settings: out });
  };

  return (
    <Screen keyboard onRefresh={refresh} refreshing={refreshing}>
      {readOnly ? <Banner tone="info" message="Only the library owner can change these settings." /> : null}
      {section === 'policies' && publicConfig && (!integrations.email || !integrations.sms) ? (
        <Banner tone="info" message={`${[!integrations.email && 'Email', !integrations.sms && 'SMS'].filter(Boolean).join(' and ')} is not configured on the server yet. In-app notifications always work.`} />
      ) : null}
      <AppText variant="small">{config.intro}</AppText>
      <Card>
        <View style={styles.form}>
          {config.fields.map((f) => {
            if (f.type === 'toggle')
              return <Toggle key={f.key} label={f.label} description={f.help} value={Boolean(values[f.key])} onValueChange={set(f.key)} disabled={readOnly || (f.integration && !integrations[f.integration])} />;
            if (f.type === 'select')
              return (
                <View key={f.key} style={styles.select}>
                  <AppText variant="label">{f.label}</AppText>
                  <Segmented options={f.options} value={values[f.key] || f.options[0].value} onChange={readOnly ? () => {} : set(f.key)} />
                </View>
              );
            if (f.type === 'number')
              return <TextField key={f.key} label={f.label} hint={f.help} value={values[f.key] === undefined || values[f.key] === null ? '' : String(values[f.key])} onChangeText={(v) => set(f.key)(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={2} editable={!readOnly} error={errors[`settings.${f.key}`]} />;
            return <TextField key={f.key} label={f.label} hint={f.help} value={values[f.key] || ''} onChangeText={set(f.key)} multiline maxLength={3000} editable={!readOnly} error={errors[`settings.${f.key}`]} />;
          })}
        </View>
      </Card>
      {problem ? <Banner tone="danger" message={problem} /> : null}
      {!readOnly ? (
        <Button onPress={submit} loading={saving}>
          Save settings
        </Button>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { gap: 14 },
  select: { gap: 8 },
});
