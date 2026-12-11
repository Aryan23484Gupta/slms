import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Modal, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import { colors, radius, tones } from '../theme';
import { formatTime } from '../lib/format';
import { CalendarClockIcon, MegaphoneIcon, SunIcon, TriangleAlertIcon } from './icons';
import { AppText, Button } from './ui';

const TYPES = {
  urgent: { label: 'Urgent', tone: tones.red, Icon: TriangleAlertIcon },
  holiday: { label: 'Holiday', tone: tones.amber, Icon: SunIcon },
  schedule_change: { label: 'Timing change', tone: tones.violet, Icon: CalendarClockIcon },
  general: { label: 'Announcement', tone: tones.blue, Icon: MegaphoneIcon },
};

/**
 * Student-only popup with today's new announcements from their library.
 * Checked when the app opens and when it comes back to the foreground; each announcement is
 * shown once (the server records it as seen as soon as the popup appears).
 */
export function AnnouncementPopup() {
  const { user, library, offline } = useAuth();
  const [items, setItems] = useState([]);
  const busy = useRef(false);

  const check = useCallback(async () => {
    if (!user || user.role !== 'student' || offline || busy.current) return;
    busy.current = true;
    try {
      const { data } = await api.get('/announcements/unseen');
      const fresh = data.data || [];
      if (fresh.length) {
        setItems((current) => {
          const known = new Set(current.map((a) => a._id));
          return [...current, ...fresh.filter((a) => !known.has(a._id))];
        });
        api.post('/announcements/seen', { ids: fresh.map((a) => a._id) }).catch(() => {});
      }
    } catch {
      /* best effort: try again next time the app opens */
    } finally {
      busy.current = false;
    }
  }, [user, offline]);

  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => sub.remove();
  }, [check]);

  if (!items.length) return null;
  const close = () => setItems([]);
  const many = items.length > 1;

  return (
    <Modal visible animationType="fade" transparent onRequestClose={close} statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={styles.card} accessibilityViewIsModal accessibilityRole="alert" testID="announcement-popup">
          <View style={styles.hero}>
            <View style={styles.heroIcon}>
              <MegaphoneIcon color="#ffffff" size={26} strokeWidth={2.2} />
            </View>
            <AppText variant="tiny" style={styles.heroKicker}>
              {many ? `${items.length} NEW ANNOUNCEMENTS TODAY` : 'NEW ANNOUNCEMENT TODAY'}
            </AppText>
            <AppText variant="heading" style={styles.heroTitle} numberOfLines={1}>
              {library?.name || 'Your library'}
            </AppText>
          </View>

          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {items.map((a) => {
              const t = TYPES[a.type] || TYPES.general;
              return (
                <View key={a._id} style={[styles.item, { borderLeftColor: t.tone.fg }]}>
                  <View style={styles.itemTop}>
                    <View style={[styles.badge, { backgroundColor: t.tone.bg }]}>
                      <t.Icon color={t.tone.fg} size={13} strokeWidth={2.2} />
                      <AppText variant="tiny" weight="700" color={t.tone.fg}>
                        {t.label}
                      </AppText>
                    </View>
                    <AppText variant="tiny">{formatTime(a.createdAt)}</AppText>
                  </View>
                  <AppText variant="subheading">{a.title}</AppText>
                  <AppText variant="body">{a.message}</AppText>
                  {a.createdBy?.name ? <AppText variant="tiny">— {a.createdBy.name}</AppText> : null}
                </View>
              );
            })}
          </ScrollView>

          <View style={styles.actions}>
            <Button full onPress={close} testID="announcement-popup-ok">
              Got it
            </Button>
            <Button
              full
              variant="ghost"
              size="sm"
              onPress={() => {
                close();
                router.push('/student/notifications');
              }}
            >
              See all notifications
            </Button>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, alignItems: 'center', justifyContent: 'center', padding: 22 },
  card: { width: '100%', maxWidth: 420, maxHeight: '82%', backgroundColor: colors.surface, borderRadius: radius.xl, overflow: 'hidden' },
  hero: { backgroundColor: colors.primary, alignItems: 'center', paddingTop: 22, paddingBottom: 18, paddingHorizontal: 20, gap: 6 },
  heroIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  heroKicker: { color: '#dbeafe', fontWeight: '700', letterSpacing: 0.8 },
  heroTitle: { color: '#ffffff' },
  list: { flexGrow: 0 },
  listContent: { padding: 16, gap: 12 },
  item: { backgroundColor: colors.background, borderRadius: radius.lg, borderLeftWidth: 4, padding: 14, gap: 6 },
  itemTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  actions: { paddingHorizontal: 16, paddingBottom: 14, paddingTop: 2, gap: 4 },
});
