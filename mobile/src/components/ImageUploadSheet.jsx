import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import api, { assetUrl, getErrorMessage, uploadImage } from '../api/client';
import { useToast } from '../context/ToastContext';
import { cameraAvailable, pickImage } from '../lib/images';
import { colors, radius } from '../theme';
import { CameraIcon, ImageIcon, Trash2Icon, UploadIcon } from './icons';
import { AppText, Avatar, Banner, Button, Sheet } from './ui';

/**
 * Bottom sheet to take or choose a photo / logo, preview it, and upload it through the API
 * (which stores it in Supabase Storage). Shows progress and keeps the old image if anything fails.
 */
export function ImageUploadSheet({
  visible,
  onClose,
  title = 'Profile photo',
  subtitle = 'JPG, PNG or WEBP. Large photos are resized automatically.',
  uploadUrl,
  removeUrl,
  field = 'avatar',
  currentUri,
  name,
  shape = 'round',
  keepTransparency = false,
  onDone,
}) {
  const toast = useToast();
  const [asset, setAsset] = useState(null);
  const [progress, setProgress] = useState(null);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) {
      setAsset(null);
      setProgress(null);
      setError('');
    }
  }, [visible]);

  const uploading = progress !== null;
  const busy = uploading || removing;

  const choose = async (source) => {
    setError('');
    try {
      const picked = await pickImage({ source, aspect: [1, 1], keepTransparency });
      if (picked) setAsset(picked);
    } catch (err) {
      setError(err.message || 'Could not open the image.');
    }
  };

  const upload = async () => {
    if (!asset) return;
    setError('');
    setProgress(0);
    try {
      const data = await uploadImage(uploadUrl, field, asset, { onProgress: setProgress });
      toast.success(data.message);
      onDone?.(data.data);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, 'Upload failed. Your current image was not changed.'));
    } finally {
      setProgress(null);
    }
  };

  const remove = async () => {
    setRemoving(true);
    setError('');
    try {
      const { data } = await api.delete(removeUrl);
      toast.success(data.message);
      onDone?.(data.data);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setRemoving(false);
    }
  };

  const previewUri = asset?.uri || assetUrl(currentUri);
  const frame = shape === 'round' ? styles.round : styles.square;

  return (
    <Sheet
      visible={visible}
      onClose={busy ? undefined : onClose}
      dismissable={!busy}
      title={title}
      subtitle={subtitle}
      footer={
        asset ? (
          <View style={styles.row}>
            <Button variant="secondary" onPress={() => setAsset(null)} disabled={busy} style={styles.flex}>
              Choose another
            </Button>
            <Button icon={UploadIcon} onPress={upload} loading={uploading} style={styles.flex}>
              {uploading ? `${progress}%` : 'Upload'}
            </Button>
          </View>
        ) : null
      }
    >
      <View style={styles.center}>
        {previewUri ? (
          <Image source={{ uri: previewUri }} style={[styles.preview, frame]} accessibilityLabel={asset ? 'Preview' : title} />
        ) : shape === 'round' ? (
          <Avatar name={name} size={140} />
        ) : (
          <View style={[styles.preview, frame, styles.empty]}>
            <ImageIcon color={colors.muted} size={32} />
          </View>
        )}
        {asset ? <AppText variant="small">Preview. Tap Upload to save it{currentUri ? ' (replaces the current one)' : ''}.</AppText> : null}
      </View>

      {uploading ? (
        <View style={styles.bar} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: progress }}>
          <View style={[styles.fill, { width: `${progress}%` }]} />
        </View>
      ) : null}
      {error ? <Banner tone="danger" title="Couldn't save the image" message={error} /> : null}

      {!asset ? (
        <View style={styles.actions}>
          {cameraAvailable() ? (
            <Button variant="secondary" icon={CameraIcon} onPress={() => choose('camera')} disabled={busy} full>
              Take a photo
            </Button>
          ) : null}
          <Button variant="secondary" icon={ImageIcon} onPress={() => choose('library')} disabled={busy} full>
            Choose from gallery
          </Button>
          {removeUrl && currentUri ? (
            <Button variant="danger-outline" icon={Trash2Icon} onPress={remove} loading={removing} disabled={busy} full>
              Remove
            </Button>
          ) : null}
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', gap: 10 },
  center: { alignItems: 'center', gap: 10, paddingVertical: 8 },
  preview: { width: 140, height: 140, backgroundColor: colors.divider },
  round: { borderRadius: 70 },
  square: { borderRadius: radius.lg },
  empty: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderStyle: 'dashed' },
  bar: { height: 8, borderRadius: 4, backgroundColor: colors.divider, overflow: 'hidden', marginTop: 4 },
  fill: { height: '100%', backgroundColor: colors.primary },
  actions: { gap: 10, marginTop: 8 },
});
