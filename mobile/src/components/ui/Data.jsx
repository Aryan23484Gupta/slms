import { Image, Pressable, StyleSheet, View } from 'react-native';
import { colors, radius, tones } from '../../theme';
import { assetUrl } from '../../api/client';
import { initials } from '../../lib/format';
import { ChevronRightIcon } from '../icons';
import { AppText } from './Text';

export function Badge({ tone = 'gray', children, dot = false, style }) {
  const t = tones[tone] || tones.gray;
  return (
    <View style={[styles.badge, { backgroundColor: t.bg }, style]}>
      {dot ? <View style={[styles.dot, { backgroundColor: t.fg }]} /> : null}
      <AppText style={[styles.badgeText, { color: t.fg }]} numberOfLines={1}>
        {children}
      </AppText>
    </View>
  );
}

// Same wording and colours as the web app's status badges.
const STATUS = {
  active: ['green', 'Active'],
  approved: ['green', 'Approved'],
  paid: ['green', 'Paid'],
  in: ['green', 'Inside'],
  present: ['green', 'Inside'],
  left: ['blue', 'Visited'],
  absent: ['gray', 'Absent'],
  booked: ['blue', 'Booked'],
  upcoming: ['blue', 'Upcoming'],
  pending: ['amber', 'Pending'],
  pending_verification: ['amber', 'Pending verification'],
  awaiting_payment: ['amber', 'Awaiting payment'],
  submitted: ['amber', 'Pending verification'],
  awaiting_utr: ['amber', 'Awaiting UTR'],
  expiring: ['amber', 'Expiring'],
  partially_refunded: ['violet', 'Part refunded'],
  refunded: ['violet', 'Refunded'],
  expired: ['red', 'Expired'],
  failed: ['red', 'Failed'],
  rejected: ['red', 'Rejected'],
  suspended: ['red', 'Suspended'],
  cancelled: ['gray', 'Cancelled'],
  out: ['gray', 'Checked out'],
  none: ['gray', 'No plan'],
  inactive: ['gray', 'Inactive'],
  removed: ['red', 'Removed'],
};

export function StatusBadge({ status, style }) {
  const [tone, label] = STATUS[status] || ['gray', status ? String(status).replace(/_/g, ' ') : 'Unknown'];
  return (
    <Badge tone={tone} dot style={style}>
      {label}
    </Badge>
  );
}

/** A labelled number tile. Put two side by side with <StatGrid>. */
export function Stat({ label, value, hint, icon: Icon, tone = 'blue', onPress, style }) {
  const t = tones[tone] || tones.blue;
  const body = (
    <>
      <View style={styles.statTop}>
        <AppText variant="small" style={styles.flex} numberOfLines={2}>
          {label}
        </AppText>
        {Icon ? (
          <View style={[styles.statIcon, { backgroundColor: t.bg }]}>
            <Icon color={t.fg} size={16} />
          </View>
        ) : null}
      </View>
      {typeof value === 'string' || typeof value === 'number' ? (
        <AppText variant="value" numberOfLines={1} adjustsFontSizeToFit>
          {value}
        </AppText>
      ) : (
        value
      )}
      {hint ? (
        <AppText variant="tiny" numberOfLines={2}>
          {hint}
        </AppText>
      ) : null}
    </>
  );
  if (onPress) {
    return (
      <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.stat, pressed && styles.pressed, style]}>
        {body}
      </Pressable>
    );
  }
  return <View style={[styles.stat, style]}>{body}</View>;
}

export function StatGrid({ children, style }) {
  return <View style={[styles.statGrid, style]}>{children}</View>;
}

export function KeyValue({ items, style }) {
  const rows = items.filter(Boolean);
  return (
    <View style={style}>
      {rows.map((item, i) => (
        <View key={item.label} style={[styles.kvRow, i > 0 && styles.kvBorder]}>
          <AppText variant="small" style={styles.kvLabel}>
            {item.label}
          </AppText>
          <View style={styles.kvValue}>
            {typeof item.value === 'string' || typeof item.value === 'number' ? (
              <AppText align="right" color={colors.ink} style={styles.kvText}>
                {item.value}
              </AppText>
            ) : (
              item.value
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

export function ListItem({ icon: Icon, title, subtitle, right, onPress, chevron = Boolean(onPress), danger, iconTone = 'gray', style, accessibilityLabel }) {
  const t = tones[iconTone] || tones.gray;
  const content = (
    <>
      {Icon ? (
        <View style={[styles.listIcon, { backgroundColor: danger ? tones.red.bg : t.bg }]}>
          <Icon color={danger ? tones.red.fg : t.fg} size={18} />
        </View>
      ) : null}
      <View style={styles.flex}>
        {typeof title === 'string' ? (
          <AppText variant="subheading" weight="500" color={danger ? colors.dangerText : colors.ink} numberOfLines={2}>
            {title}
          </AppText>
        ) : (
          title
        )}
        {subtitle ? (
          typeof subtitle === 'string' ? (
            <AppText variant="small" numberOfLines={2}>
              {subtitle}
            </AppText>
          ) : (
            subtitle
          )
        ) : null}
      </View>
      {right || null}
      {chevron ? <ChevronRightIcon color={colors.faint} size={18} /> : null}
    </>
  );
  if (!onPress) return <View style={[styles.listItem, style]}>{content}</View>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={({ pressed }) => [styles.listItem, pressed && styles.pressed, style]}>
      {content}
    </Pressable>
  );
}

export function Divider({ style }) {
  return <View style={[styles.divider, style]} />;
}

export function Avatar({ uri, name, size = 44 }) {
  const url = assetUrl(uri);
  if (url) return <Image source={{ uri: url }} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.divider }} accessibilityIgnoresInvertColors />;
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      <AppText style={{ color: colors.primaryDark, fontWeight: '700', fontSize: size * 0.38 }}>{initials(name) || '?'}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { backgroundColor: colors.divider },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  badgeText: { fontSize: 12, fontWeight: '600' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  stat: { flexGrow: 1, flexBasis: '45%', minWidth: 140, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 6 },
  statTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  statIcon: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  kvRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 10 },
  kvBorder: { borderTopWidth: 1, borderTopColor: colors.divider },
  kvLabel: { flexShrink: 0, maxWidth: '45%' },
  kvValue: { flex: 1, flexDirection: 'row', justifyContent: 'flex-end' },
  kvText: { flexShrink: 1 },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 56, backgroundColor: colors.surface },
  listIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  divider: { height: 1, backgroundColor: colors.divider },
  avatar: { backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
});
