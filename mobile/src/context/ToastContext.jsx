import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius } from '../theme';
import { CircleAlertIcon, CircleCheckIcon, InfoIcon } from '../components/icons';
import { AppText } from '../components/ui/Text';

const ToastContext = createContext(null);

const TONES = {
  success: { bg: '#14532d', icon: CircleCheckIcon },
  error: { bg: '#7f1d1d', icon: CircleAlertIcon },
  info: { bg: colors.ink, icon: InfoIcon },
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const counter = useRef(0);
  const insets = useSafeAreaInsets();

  const dismiss = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const show = useCallback(
    (tone, message, duration = 3500) => {
      if (!message) return;
      counter.current += 1;
      const id = counter.current;
      setToasts((list) => [...list.slice(-2), { id, tone, message }]);
      setTimeout(() => dismiss(id), duration);
    },
    [dismiss],
  );

  const api = useMemo(
    () => ({
      success: (m) => show('success', m),
      error: (m) => show('error', m, 5000),
      info: (m) => show('info', m),
    }),
    [show],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <View pointerEvents="box-none" style={[styles.host, { top: insets.top + 8 }]}>
        {toasts.map((t) => {
          const tone = TONES[t.tone] || TONES.info;
          const Icon = tone.icon;
          return (
            <Pressable
              key={t.id}
              onPress={() => dismiss(t.id)}
              style={[styles.toast, { backgroundColor: tone.bg }]}
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              accessibilityHint="Tap to dismiss"
            >
              <Icon color="#ffffff" size={18} />
              <AppText style={styles.text}>{t.message}</AppText>
            </Pressable>
          );
        })}
      </View>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}

const styles = StyleSheet.create({
  host: { position: 'absolute', left: 12, right: 12, gap: 8, zIndex: 1000, elevation: 1000 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.md,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  text: { color: '#ffffff', flex: 1, fontSize: 14, fontWeight: '500' },
});
