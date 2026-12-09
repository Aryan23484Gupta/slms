import { Image, Pressable, StyleSheet, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { colors } from '../theme';
import { useToast } from '../context/ToastContext';
import { CameraIcon } from './icons';
import { shrinkImage } from '../lib/images';
import { AppText } from './ui';

const MAX_BYTES = 2 * 1024 * 1024;

/** Lets the user pick a square photo (JPG/PNG/WEBP, up to 2 MB, like the web app). Large photos are shrunk first. */
export async function pickPhoto(toast) {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7 });
  if (result.canceled || !result.assets?.length) return null;
  const asset = await shrinkImage(result.assets[0]);
  if (asset.fileSize && asset.fileSize > MAX_BYTES) {
    toast?.error('Choose a photo smaller than 2 MB.');
    return null;
  }
  return asset;
}

export function PhotoPicker({ asset, onChange, label = 'Profile photo (optional)' }) {
  const toast = useToast();
  return (
    <Pressable
      onPress={async () => {
        const picked = await pickPhoto(toast);
        if (picked) onChange(picked);
      }}
      accessibilityRole="button"
      accessibilityLabel={asset ? 'Change profile photo' : 'Add a profile photo'}
      style={styles.row}
    >
      {asset ? (
        <Image source={{ uri: asset.uri }} style={styles.photo} />
      ) : (
        <View style={[styles.photo, styles.empty]}>
          <CameraIcon color={colors.muted} size={22} />
        </View>
      )}
      <View style={styles.flex}>
        <AppText variant="label">{label}</AppText>
        <AppText variant="small" color={colors.primary} weight="600">
          {asset ? 'Change photo' : 'Add a photo'}
        </AppText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64 },
  photo: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.divider },
  empty: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderStyle: 'dashed' },
});
