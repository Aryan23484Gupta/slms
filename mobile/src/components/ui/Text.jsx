import { Text as RNText } from 'react-native';
import { colors } from '../../theme';

const VARIANTS = {
  title: { fontSize: 22, fontWeight: '700', color: colors.ink, letterSpacing: -0.2 },
  heading: { fontSize: 17, fontWeight: '600', color: colors.ink },
  subheading: { fontSize: 15, fontWeight: '600', color: colors.ink },
  body: { fontSize: 15, color: colors.text, lineHeight: 21 },
  small: { fontSize: 13, color: colors.muted, lineHeight: 18 },
  tiny: { fontSize: 12, color: colors.muted },
  label: { fontSize: 13, fontWeight: '600', color: colors.text },
  value: { fontSize: 20, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
};

/** Text with the app's type scale. Font scaling is kept but capped so layouts stay usable. */
export function AppText({ variant = 'body', color, weight, align, style, maxFontSizeMultiplier = 1.6, ...props }) {
  return (
    <RNText
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      style={[VARIANTS[variant], color && { color }, weight && { fontWeight: weight }, align && { textAlign: align }, style]}
      {...props}
    />
  );
}
