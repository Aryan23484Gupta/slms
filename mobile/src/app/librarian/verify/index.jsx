import { useCallback, useRef, useState } from 'react';
import { Linking, StyleSheet, View, useWindowDimensions } from 'react-native';
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { colors, radius } from '../../../theme';
import { tokenFromScan } from '../../../lib/format';
import { CameraIcon } from '../../../components/icons';
import { AppText, Banner, Button, Screen, TextField } from '../../../components/ui';

/** Scan the QR code on a membership ID card (or paste its link) to check it is valid. */
export default function VerifyScan() {
  const focused = useIsFocused();
  const { width } = useWindowDimensions();
  const [permission, requestPermission] = useCameraPermissions();
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState('');
  const size = Math.min(width - 32, 380);
  const locked = useRef(false);
  // Scan again each time the screen comes back into view.
  useFocusEffect(
    useCallback(() => {
      locked.current = false;
    }, []),
  );

  const open = (value, fromCamera = false) => {
    if (fromCamera && locked.current) return false;
    const token = tokenFromScan(value);
    if (!token) {
      setProblem('This QR code is not a library membership card.');
      return false;
    }
    setProblem('');
    locked.current = true;
    router.push(`/librarian/verify/${token}`);
    return true;
  };

  let camera;
  if (!permission) camera = <View style={[styles.camera, styles.placeholder, { width: size, height: size }]} />;
  else if (!permission.granted) {
    camera = (
      <View style={[styles.camera, styles.placeholder, { width: size, height: size }]}>
        <CameraIcon color={colors.faint} size={32} />
        <AppText align="center">Allow camera access to scan ID cards.</AppText>
        <Button size="sm" onPress={permission.canAskAgain ? requestPermission : () => Linking.openSettings()}>
          {permission.canAskAgain ? 'Allow camera' : 'Open settings'}
        </Button>
      </View>
    );
  } else {
    camera = (
      <View style={[styles.camera, { width: size, height: size }]}>
        {focused ? <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={({ data }) => open(data, true)} /> : null}
      </View>
    );
  }

  return (
    <Screen keyboard>
      <AppText variant="small">Point the camera at the QR code on a student's ID card. The result comes from the library's live records.</AppText>
      {camera}
      {problem ? <Banner tone="warning" message={problem} /> : null}
      <TextField label="Or paste the card link" value={typed} onChangeText={setTyped} autoCapitalize="none" autoCorrect={false} placeholder="https://…/verify/…" />
      <Button variant="secondary" onPress={() => open(typed)} disabled={!typed.trim()}>
        Check card
      </Button>
    </Screen>
  );
}

const styles = StyleSheet.create({
  camera: { alignSelf: 'center', overflow: 'hidden', borderRadius: radius.xl, backgroundColor: '#000' },
  placeholder: { backgroundColor: colors.divider, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20 },
});
