import { Pressable, StyleSheet, View } from 'react-native';
import { colors, radius } from '../../theme';
import { AppText } from './Text';

export function Card({ title, subtitle, action, children, style, contentStyle, flush = false, onPress, accessibilityLabel }) {
  const content = (
    <>
      {title || action ? (
        <View style={[styles.header, flush && styles.headerFlush]}>
          <View style={styles.headerText}>
            {title ? (
              <AppText variant="subheading" accessibilityRole="header">
                {title}
              </AppText>
            ) : null}
            {subtitle ? <AppText variant="small">{subtitle}</AppText> : null}
          </View>
          {action || null}
        </View>
      ) : null}
      <View style={[!flush && styles.body, title && !flush && styles.bodyAfterHeader, contentStyle]}>{children}</View>
    </>
  );
  if (!onPress) return <View style={[styles.card, style]}>{content}</View>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={({ pressed }) => [styles.card, pressed && styles.pressed, style]}>
      {content}
    </Pressable>
  );
}

export function SectionHeader({ title, action }) {
  return (
    <View style={styles.section}>
      <AppText variant="label" color={colors.muted} style={styles.sectionTitle} accessibilityRole="header">
        {title}
      </AppText>
      {action || null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  pressed: { backgroundColor: colors.divider },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 14 },
  headerFlush: { paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: colors.divider },
  headerText: { flex: 1, gap: 2 },
  body: { padding: 16 },
  bodyAfterHeader: { paddingTop: 10 },
  section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  sectionTitle: { textTransform: 'uppercase', letterSpacing: 0.6, fontSize: 12 },
});
