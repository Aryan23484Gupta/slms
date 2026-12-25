import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius } from '../theme';
import { APP_NAME } from '../config';
import { BookOpenIcon, ChevronRightIcon, ScanLineIcon, UserRoundIcon } from '../components/icons';
import { AppText } from '../components/ui';
import PrivacyLink from '../components/PrivacyLink';

function Choice({ icon: Icon, title, text, onPress }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.choice, pressed && styles.pressed]}>
      <View style={styles.choiceIcon}>
        <Icon color={colors.primary} size={22} />
      </View>
      <View style={styles.flex}>
        <AppText variant="heading">{title}</AppText>
        <AppText variant="small">{text}</AppText>
      </View>
      <ChevronRightIcon color={colors.faint} size={20} />
    </Pressable>
  );
}

export default function Welcome() {
  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.hero}>
        <View style={styles.logo}>
          <BookOpenIcon color="#ffffff" size={30} strokeWidth={2.2} />
        </View>
        <AppText variant="title" style={styles.appName}>
          {APP_NAME}
        </AppText>
        <AppText style={styles.tagline}>Self-study libraries across India, in your pocket.</AppText>
      </View>

      <View style={styles.choices}>
        <Choice icon={UserRoundIcon} title="I'm a student" text="Find your library, show your entry QR code and track your study hours." onPress={() => router.push('/find-library')} />
        <Choice icon={ScanLineIcon} title="I run a library" text="Scan students in and out, see who's inside and confirm payments." onPress={() => router.push('/librarian-login')} />
      </View>

      <View style={styles.footer}>
        <Pressable onPress={() => router.push('/librarian-signup')} accessibilityRole="link" hitSlop={8}>
          <AppText variant="small" align="center">
            New library?{' '}
            <AppText variant="small" weight="600" color={colors.primary}>
              Register it
            </AppText>
          </AppText>
        </Pressable>
        <Pressable onPress={() => router.push('/admin-login')} accessibilityRole="link" hitSlop={8}>
          <AppText variant="tiny" align="center">
            Platform admin login
          </AppText>
        </Pressable>
        <PrivacyLink />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { flex: 1, backgroundColor: colors.background, paddingHorizontal: 20 },
  hero: { flex: 1, justifyContent: 'center', alignItems: 'flex-start', gap: 10, paddingTop: 24 },
  logo: { width: 60, height: 60, borderRadius: 16, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  appName: { fontSize: 30 },
  tagline: { fontSize: 17, color: colors.muted, lineHeight: 24 },
  choices: { gap: 12, paddingBottom: 16 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 16 },
  pressed: { backgroundColor: colors.divider },
  choiceIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  footer: { paddingVertical: 16, alignItems: 'center', gap: 12 },
});
