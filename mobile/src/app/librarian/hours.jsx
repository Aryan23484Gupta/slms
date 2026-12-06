import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLibrarySettings } from '../../hooks/useLibrarySettings';
import { WEEKDAYS } from '../../lib/format';
import { colors } from '../../theme';
import { AppText, Badge, Banner, Button, Card, Divider, ErrorState, Loading, Screen, TextField, Toggle } from '../../components/ui';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const fallback = (day) => ({ day, isOpen: true, open: '06:00', close: '22:00' });

/** Opening hours and weekly holidays (closing before opening means open past midnight). */
export default function OpeningHours() {
  const { library, loading, error, refresh, refreshing, readOnly, save, saving } = useLibrarySettings();
  const [is24x7, setIs24x7] = useState(false);
  const [schedule, setSchedule] = useState([]);
  const [notify, setNotify] = useState(true);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!library) return;
    setIs24x7(Boolean(library.is24x7));
    setSchedule(ORDER.map((day) => ({ ...fallback(day), ...(library.schedule || []).find((d) => d.day === day) })));
  }, [library]);

  if (loading && !library) return <Loading />;
  if (error && !library) return <ErrorState message={error} onRetry={refresh} />;

  const update = (day, patch) => setSchedule((list) => list.map((d) => (d.day === day ? { ...d, ...patch } : d)));
  const copyMonday = () => {
    const monday = schedule.find((d) => d.day === 1);
    if (monday) setSchedule((list) => list.map((d) => ({ ...d, open: monday.open, close: monday.close })));
  };
  const submit = () => {
    setProblem('');
    if (!is24x7) {
      const bad = schedule.find((d) => d.isOpen && (!TIME.test(d.open) || !TIME.test(d.close)));
      if (bad) return setProblem(`Check ${WEEKDAYS[bad.day]}: use 24-hour times like 06:00 and 22:00.`);
    }
    return save({ is24x7, schedule: schedule.map(({ day, isOpen, open, close }) => ({ day, isOpen, open, close })), notifyStudents: notify });
  };

  return (
    <Screen keyboard onRefresh={refresh} refreshing={refreshing}>
      {readOnly ? <Banner tone="info" message="Only the library owner can change these settings." /> : null}
      <AppText variant="small">Turn a day off to mark it as a weekly holiday. A closing time before the opening time means the library stays open past midnight.</AppText>
      <Card>
        <Toggle label="Open 24 hours, 7 days" value={is24x7} onValueChange={setIs24x7} disabled={readOnly} />
      </Card>
      {!is24x7 ? (
        <Card flush>
          {schedule.map((d, i) => (
            <View key={d.day}>
              {i > 0 ? <Divider /> : null}
              <View style={styles.day}>
                <View style={styles.dayHead}>
                  <AppText variant="subheading" style={styles.flex}>
                    {WEEKDAYS[d.day]}
                  </AppText>
                  {!d.isOpen ? <Badge tone="red">Weekly holiday</Badge> : null}
                </View>
                <Toggle label="Open" value={d.isOpen} onValueChange={(v) => update(d.day, { isOpen: v })} disabled={readOnly} />
                {d.isOpen ? (
                  <View style={styles.times}>
                    <TextField label="Opens" value={d.open} onChangeText={(v) => update(d.day, { open: v })} placeholder="06:00" keyboardType="numbers-and-punctuation" maxLength={5} editable={!readOnly} style={styles.flex} />
                    <TextField label="Closes" value={d.close} onChangeText={(v) => update(d.day, { close: v })} placeholder="22:00" keyboardType="numbers-and-punctuation" maxLength={5} editable={!readOnly} style={styles.flex} />
                  </View>
                ) : null}
              </View>
            </View>
          ))}
        </Card>
      ) : null}
      {!is24x7 && !readOnly ? (
        <Button variant="ghost" size="sm" onPress={copyMonday} style={styles.left}>
          Copy Monday's hours to every day
        </Button>
      ) : null}
      <Card>
        <Toggle label="Notify students about this change" description="Sends an in-app announcement if the timings changed." value={notify} onValueChange={setNotify} disabled={readOnly} />
      </Card>
      {problem ? (
        <AppText variant="small" color={colors.dangerText}>
          {problem}
        </AppText>
      ) : null}
      {!readOnly ? (
        <Button onPress={submit} loading={saving}>
          Save hours
        </Button>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  day: { padding: 16, gap: 8 },
  dayHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  times: { flexDirection: 'row', gap: 12 },
  left: { alignSelf: 'flex-start' },
});
