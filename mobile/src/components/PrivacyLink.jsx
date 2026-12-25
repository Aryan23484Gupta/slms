import { Linking, Pressable, StyleSheet } from 'react-native';
import { PRIVACY_URL } from '../config';
import { colors } from '../theme';
import { AppText } from './ui';

/** Small "Privacy Policy" link for the welcome and login screens. Opens the public web page. */
export default function PrivacyLink({ style }) {
  return (
    <Pressable onPress={() => Linking.openURL(PRIVACY_URL)} accessibilityRole="link" hitSlop={8} style={[styles.link, style]} testID="privacy-link">
      <AppText variant="tiny" align="center" color={colors.muted}>
        Privacy Policy
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  link: { alignSelf: 'center', paddingVertical: 6 },
});
