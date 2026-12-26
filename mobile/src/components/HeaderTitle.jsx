import { View } from 'react-native';
import { colors } from '../theme';
import { AppText } from './ui';

/** Screen title with the library name under it. */
export function HeaderTitle({ title, subtitle }) {
  return (
    <View>
      <AppText style={{ fontSize: 18, fontWeight: '600', color: colors.ink }} numberOfLines={1} maxFontSizeMultiplier={1.2} accessibilityRole="header">
        {title}
      </AppText>
      {subtitle ? (
        <AppText variant="tiny" numberOfLines={1} maxFontSizeMultiplier={1.2}>
          {subtitle}
        </AppText>
      ) : null}
    </View>
  );
}
