import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useFocusEffect, useIsFocused } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import api, { getErrorCode, getErrorMessage } from '../../../api/client';
import { isUnreachable } from '../../../lib/offlineCache';
import { getConnectivity, markOffline, markOnline } from '../../../lib/connectivity';
import { getOfflineScans, queueScan, syncNow } from '../../../lib/offlineScans';
import { OfflineScanStatus } from '../../../components/OfflineScanStatus';
import { colors, radius } from '../../../theme';
import { createScanGate } from '../../../lib/links';
import { isSoftScanError, scanErrorTitle } from '../../../lib/scanMessages';
import { CameraIcon, FlashlightIcon, FlashlightOffIcon, KeyboardIcon, SearchIcon } from '../../../components/icons';
import { ScanResult } from '../../../components/ScanResult';
import { StudentSearchSheet } from '../../../components/StudentSearchSheet';
import { AppText, Button, IconButton, Segmented, TextField } from '../../../components/ui';

const MODES = [
  { value: 'auto', label: 'Auto' },
  { value: 'check-in', label: 'Check in' },
  { value: 'check-out', label: 'Check out' },
];

// Shown when a code is refused on the phone itself while offline.
const OFFLINE_REFUSAL = {
  INVALID_QR: 'This is not a Smart Library student QR code or ID card.',
  WRONG_LIBRARY: 'This student is registered with a different library.',
  STUDENT_NOT_FOUND: 'This student is not in the student list saved on this phone. Try again when the internet is back.',
};

function feedback(ok) {
  if (Platform.OS === 'web') return;
  Haptics.notificationAsync(ok ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error).catch(() => {});
}

export default function Scan() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const focused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const [mode, setMode] = useState('auto');
  const [torch, setTorch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [typed, setTyped] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [busyStudent, setBusyStudent] = useState(null);
  const gate = useRef(createScanGate(5000)).current;
  const resumeTimer = useRef(null);
  const locked = useRef(false);

  // Keep the screen on while the scanner tab is open at the desk.
  useFocusEffect(
    useCallback(() => {
      activateKeepAwakeAsync('scanner').catch(() => {});
      return () => {
        deactivateKeepAwake('scanner').catch(() => {});
        setTorch(false);
      };
    }, []),
  );

  useEffect(() => () => clearTimeout(resumeTimer.current), []);

  const show = useCallback((next) => {
    feedback(next.ok || next.soft);
    setResult(next);
    clearTimeout(resumeTimer.current);
    resumeTimer.current = setTimeout(
      () => {
        setResult(null);
        locked.current = false;
      },
      next.ok ? 4000 : 7000,
    );
  }, []);

  const next = () => {
    clearTimeout(resumeTimer.current);
    setResult(null);
    locked.current = false;
  };

  const submitCode = useCallback(
    async (code) => {
      const value = String(code || '').trim();
      if (!value || locked.current || !gate(value)) return;
      locked.current = true;
      setBusy(true);
      try {
        // Scans saved offline go first, so this one is recorded after them.
        if (getOfflineScans().pending.length && !getConnectivity().offline) await syncNow();
        if (getOfflineScans().pending.length || getConnectivity().offline) {
          await saveOffline(value);
          syncNow();
          return;
        }
        const { data } = await api.post('/attendance/scan-qr', { qrData: value, action: mode }, { timeout: 10000 });
        markOnline();
        show({ ok: true, action: data.data.action, title: data.data.action === 'check-in' ? 'Checked in' : 'Checked out', message: data.message, warning: data.data.warning, student: data.data.student });
      } catch (err) {
        if (isUnreachable(err)) {
          // No internet (or the server is asleep): keep the scan on the phone and send it later.
          markOffline();
          await saveOffline(value);
          return;
        }
        const code = getErrorCode(err);
        show({ ok: false, soft: isSoftScanError(code), title: scanErrorTitle(code), message: getErrorMessage(err) });
      } finally {
        setBusy(false);
      }
    },
    [gate, mode, show],
  );

  async function saveOffline(value) {
    const saved = await queueScan({ qrData: value, mode });
    if (saved.error) {
      show({ ok: false, title: scanErrorTitle(saved.error), message: OFFLINE_REFUSAL[saved.error] || 'This code cannot be used here.' });
      return;
    }
    if (saved.duplicate) {
      show({ ok: false, soft: true, title: scanErrorTitle('DUPLICATE_SCAN'), message: `${saved.student?.name || 'This student'} was just scanned. The first scan is saved.`, student: saved.student });
      return;
    }
    const title = saved.action === 'check-out' ? 'Check-out saved' : saved.action === 'check-in' ? 'Check-in saved' : 'Scan saved';
    show({
      ok: true,
      queued: true,
      action: saved.action,
      title,
      message: 'No internet right now. The scan is saved on this phone with its time and will sync automatically when the connection is back.',
      student: saved.student,
    });
  }

  const manual = async (student, action) => {
    setBusyStudent(student._id);
    try {
      const { data } = await api.post(action === 'check-in' ? '/attendance/check-in' : '/attendance/check-out', { studentId: student._id });
      setSearchOpen(false);
      locked.current = true;
      show({ ok: true, action, title: action === 'check-in' ? 'Checked in' : 'Checked out', message: data.message, warning: data.data.warning, student: data.data.student });
    } catch (err) {
      const code = getErrorCode(err);
      setSearchOpen(false);
      locked.current = true;
      show({ ok: false, title: scanErrorTitle(code), message: getErrorMessage(err), student });
    } finally {
      setBusyStudent(null);
    }
  };

  const cameraSize = Math.min(width - 32, 420);
  let camera;
  if (!permission) {
    camera = <View style={[styles.cameraBox, styles.placeholder, { height: cameraSize * 0.8 }]} />;
  } else if (!permission.granted) {
    camera = (
      <View style={[styles.cameraBox, styles.placeholder, { height: cameraSize * 0.8 }]}>
        <CameraIcon color={colors.faint} size={32} />
        <AppText align="center" color={colors.text}>
          Allow camera access to scan student QR codes and ID cards.
        </AppText>
        {permission.canAskAgain ? (
          <Button onPress={requestPermission}>Allow camera</Button>
        ) : (
          <Button variant="secondary" onPress={() => Linking.openSettings()}>
            Open settings
          </Button>
        )}
      </View>
    );
  } else {
    camera = (
      <View style={[styles.cameraBox, { height: cameraSize * 0.8 }]}>
        {focused ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            enableTorch={torch}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={result || busy ? undefined : ({ data }) => submitCode(data)}
          />
        ) : null}
        <View style={styles.frame} pointerEvents="none">
          <View style={[styles.corner, styles.tl]} />
          <View style={[styles.corner, styles.tr]} />
          <View style={[styles.corner, styles.bl]} />
          <View style={[styles.corner, styles.br]} />
        </View>
        {busy ? (
          <View style={styles.busy}>
            <AppText color="#ffffff" weight="600">
              Checking…
            </AppText>
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <View style={[styles.page, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <AppText variant="title" style={styles.flex} accessibilityRole="header">
          Scan QR
        </AppText>
        {permission?.granted && Platform.OS !== 'web' ? <IconButton icon={torch ? FlashlightOffIcon : FlashlightIcon} onPress={() => setTorch((t) => !t)} accessibilityLabel={torch ? 'Turn torch off' : 'Turn torch on'} /> : null}
      </View>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Segmented options={MODES} value={mode} onChange={setMode} />
        {result ? <ScanResult result={result} onNext={next} /> : camera}
        <OfflineScanStatus />
        {!result ? (
          <AppText variant="small" align="center">
            {mode === 'auto' ? 'Point the camera at the student’s QR code or ID card. Inside students are checked out, others are checked in.' : `Every scan is recorded as ${mode === 'check-in' ? 'a check-in' : 'a check-out'}.`}
          </AppText>
        ) : null}
        <Button variant="secondary" icon={SearchIcon} onPress={() => setSearchOpen(true)}>
          Find student without QR
        </Button>
        <TextField
          value={typed}
          onChangeText={setTyped}
          placeholder="USB/Bluetooth scanner or paste code"
          icon={KeyboardIcon}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="send"
          onSubmitEditing={() => {
            submitCode(typed);
            setTyped('');
          }}
          blurOnSubmit={false}
          accessibilityLabel="Type or paste a QR code"
        />
      </ScrollView>
      <StudentSearchSheet visible={searchOpen} onClose={() => setSearchOpen(false)} onAction={manual} busyId={busyStudent} />
    </View>
  );
}

const CORNER = 28;
const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 8, paddingVertical: 6 },
  content: { padding: 16, paddingTop: 4, gap: 14, paddingBottom: 32 },
  cameraBox: { width: '100%', borderRadius: radius.xl, overflow: 'hidden', backgroundColor: '#0b1220' },
  placeholder: { alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  frame: { ...StyleSheet.absoluteFillObject, margin: '18%' },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: '#ffffff' },
  tl: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 10 },
  tr: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 10 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 10 },
  br: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 10 },
  busy: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 12, alignItems: 'center', backgroundColor: 'rgba(15,23,42,0.6)' },
});
