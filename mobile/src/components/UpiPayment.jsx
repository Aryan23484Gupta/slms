import { useState } from 'react';
import { Image, Linking, Platform, Share, StyleSheet, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import api, { appendImage, getErrorMessage, getFieldErrors } from '../api/client';
import { useToast } from '../context/ToastContext';
import { colors, radius } from '../theme';
import { formatCurrency, normalizeUtr, utrError } from '../lib/format';
import { CameraIcon, ExternalLinkIcon, ImagesIcon, Share2Icon, XIcon } from './icons';
import { AppText, Banner, Button, IconButton, TextField } from './ui';

const MAX_BYTES = 2 * 1024 * 1024; // server default MAX_UPLOAD_MB=2

/**
 * The library's UPI details for one payment: QR code (scan from another phone), a link that opens
 * any UPI app on this phone with the amount filled in, and the UPI ID to pay manually.
 * Everything comes from the server (library settings + plan price); nothing is hardcoded.
 */
export function UpiPayPanel({ upi }) {
  const toast = useToast();
  if (!upi) return null;
  const openApp = async () => {
    try {
      await Linking.openURL(upi.link);
    } catch {
      toast.error('No UPI app found on this phone. Pay to the UPI ID shown here from any UPI app.');
    }
  };
  return (
    <View style={styles.panel}>
      {upi.qr ? <Image source={{ uri: upi.qr }} style={styles.qr} resizeMode="contain" accessibilityLabel={`UPI QR code to pay ${formatCurrency(upi.amount)}`} /> : null}
      <AppText variant="value" align="center">
        {formatCurrency(upi.amount)}
      </AppText>
      <View style={styles.idRow}>
        <View style={styles.flex}>
          <AppText variant="small">Pay to UPI ID</AppText>
          <AppText variant="subheading" selectable>
            {upi.upiId}
          </AppText>
          <AppText variant="tiny">
            {upi.payeeName} · Note: {upi.note}
          </AppText>
        </View>
        <IconButton icon={Share2Icon} accessibilityLabel="Share UPI ID" onPress={() => Share.share({ message: upi.upiId }).catch(() => {})} />
      </View>
      {Platform.OS !== 'web' ? (
        <Button icon={ExternalLinkIcon} onPress={openApp}>
          Pay with a UPI app
        </Button>
      ) : null}
      {upi.instructions ? <AppText variant="small">{upi.instructions}</AppText> : null}
      <AppText variant="tiny">After paying, enter the UTR (12-digit UPI reference) from your UPI app below. Your plan starts only after the library verifies it.</AppText>
    </View>
  );
}

async function pickScreenshot(source, toast) {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      toast.error('Camera permission is needed to take a photo. You can choose an image from the gallery instead.');
      return null;
    }
  }
  const options = { mediaTypes: ['images'], quality: 0.6 };
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  if (asset.fileSize && asset.fileSize > MAX_BYTES) {
    toast.error('Choose an image smaller than 2 MB (a cropped screenshot is enough).');
    return null;
  }
  return asset;
}

/** UTR (mandatory), amount (must match) and an optional or required payment screenshot. */
/** UTR + amount (+ screenshot). Submits for an existing payment, or with `endpoint` + `extraFields` sends a new membership request in one call. */
export function UtrForm({ paymentId, amount, requireScreenshot, rejectedReason, onSubmitted, endpoint, extraFields, submitLabel = 'Submit for verification' }) {
  const toast = useToast();
  const [utr, setUtr] = useState('');
  const [paid, setPaid] = useState('');
  const [shot, setShot] = useState(null);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const choose = async (source) => {
    const asset = await pickScreenshot(source, toast);
    if (asset) setShot(asset);
  };

  const submit = async () => {
    const found = {};
    const utrProblem = utrError(utr);
    if (utrProblem) found.utr = utrProblem;
    if (!paid) found.amount = 'Enter the amount you paid';
    else if (Number(paid) !== Number(amount)) found.amount = `Enter the exact amount you paid: ${formatCurrency(amount)}`;
    if (requireScreenshot && !shot) found.screenshot = 'Attach a screenshot of the successful payment';
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      const body = new FormData();
      for (const [k, v] of Object.entries(extraFields || {})) body.append(k, String(v));
      body.append('utr', normalizeUtr(utr));
      body.append('amount', String(Number(paid)));
      if (shot) appendImage(body, 'screenshot', shot);
      const { data } = await api.post(endpoint || `/me/payments/${paymentId}/utr`, body);
      toast.success(data.message);
      onSubmitted?.(data.data);
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.form}>
      {rejectedReason ? <Banner tone="danger" title="Your last UTR was rejected" message={`${rejectedReason}\nCheck the reference in your UPI app and submit it again.`} /> : null}
      <TextField label="UTR / UPI reference number" required value={utr} onChangeText={setUtr} autoCapitalize="characters" autoCorrect={false} keyboardType={Platform.OS === 'ios' ? 'default' : 'visible-password'} error={errors.utr} hint="Found in your UPI app's transaction details" maxLength={30} />
      <TextField label="Amount paid (₹)" required value={paid} onChangeText={(v) => setPaid(v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" error={errors.amount} />
      <View style={styles.shotBox}>
        <AppText variant="label">
          Payment screenshot {requireScreenshot ? '(required)' : '(optional)'}
        </AppText>
        {shot ? (
          <View style={styles.shotRow}>
            <Image source={{ uri: shot.uri }} style={styles.thumb} accessibilityLabel="Selected screenshot" />
            <AppText variant="small" style={styles.flex} numberOfLines={1}>
              {shot.fileName || 'Screenshot selected'}
            </AppText>
            <IconButton icon={XIcon} accessibilityLabel="Remove screenshot" onPress={() => setShot(null)} />
          </View>
        ) : (
          <View style={styles.shotRow}>
            <Button size="sm" variant="secondary" icon={ImagesIcon} onPress={() => choose('library')} style={styles.flex}>
              Gallery
            </Button>
            {Platform.OS !== 'web' ? (
              <Button size="sm" variant="secondary" icon={CameraIcon} onPress={() => choose('camera')} style={styles.flex}>
                Camera
              </Button>
            ) : null}
          </View>
        )}
        {errors.screenshot ? (
          <AppText variant="small" color={colors.dangerText}>
            {errors.screenshot}
          </AppText>
        ) : null}
      </View>
      <Button onPress={submit} loading={busy}>
        {submitLabel}
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  panel: { gap: 10, padding: 14, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border },
  qr: { width: 220, height: 220, alignSelf: 'center' },
  idRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.divider, borderRadius: radius.md, padding: 10 },
  form: { gap: 12 },
  shotBox: { gap: 8 },
  shotRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  thumb: { width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.divider },
});
