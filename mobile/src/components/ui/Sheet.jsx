import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius } from '../../theme';
import { XIcon } from '../icons';
import { AppText } from './Text';
import { Button, IconButton } from './Button';
import { KeyboardScrollContext, useKeyboardAwareScroll } from './KeyboardAware';

/** Bottom sheet for short tasks (choose a plan, confirm a payment). */
export function Sheet({ visible, onClose, title, subtitle, children, footer, dismissable = true }) {
  const insets = useSafeAreaInsets();
  // The KeyboardAvoidingView lifts the sheet above the keyboard (on Android too: with edge-to-edge the
  // window is not resized); the hook then scrolls the focused field into the visible part of the body.
  const kb = useKeyboardAwareScroll({ addSpace: false, delay: 280 });
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={dismissable ? onClose : undefined} statusBarTranslucent>
      <KeyboardScrollContext.Provider value={kb.context}>
      <KeyboardAvoidingView style={styles.backdrop} behavior="padding">
        <Pressable style={StyleSheet.absoluteFill} onPress={dismissable ? onClose : undefined} accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]} accessibilityViewIsModal>
          <View style={styles.handle} />
          <View style={styles.header}>
            <View style={styles.flex}>
              <AppText variant="heading" accessibilityRole="header">
                {title}
              </AppText>
              {subtitle ? <AppText variant="small">{subtitle}</AppText> : null}
            </View>
            {dismissable ? <IconButton icon={XIcon} onPress={onClose} accessibilityLabel="Close" /> : null}
          </View>
          <ScrollView ref={kb.scrollRef} onScroll={kb.onScroll} scrollEventThrottle={kb.scrollEventThrottle} style={styles.body} contentContainerStyle={styles.bodyContent} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
      </KeyboardScrollContext.Provider>
    </Modal>
  );
}

/** Centered yes/no dialog (works the same on Android, iOS and web). */
export function Dialog({ visible, title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', tone = 'primary', loading, onConfirm, onCancel }) {
  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onCancel} statusBarTranslucent>
      <View style={styles.dialogBackdrop}>
        <View style={styles.dialog} accessibilityViewIsModal accessibilityRole="alert">
          <AppText variant="heading">{title}</AppText>
          {message ? <AppText style={styles.dialogMessage}>{message}</AppText> : null}
          <View style={styles.dialogActions}>
            <Button variant="secondary" onPress={onCancel} disabled={loading} style={styles.flex}>
              {cancelLabel}
            </Button>
            <Button variant={tone === 'danger' ? 'danger' : 'primary'} onPress={onConfirm} loading={loading} style={styles.flex}>
              {confirmLabel}
            </Button>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, maxHeight: '90%', flexShrink: 1 },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginTop: 8 },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 8, paddingTop: 6, gap: 8 },
  body: { flexGrow: 0, flexShrink: 1 },
  bodyContent: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12, gap: 14 },
  footer: { paddingHorizontal: 20, paddingTop: 8, gap: 10 },
  dialogBackdrop: { flex: 1, backgroundColor: colors.overlay, alignItems: 'center', justifyContent: 'center', padding: 24 },
  dialog: { width: '100%', maxWidth: 420, backgroundColor: colors.surface, borderRadius: radius.xl, padding: 20, gap: 8 },
  dialogMessage: { color: colors.text },
  dialogActions: { flexDirection: 'row', gap: 10, marginTop: 12 },
});
