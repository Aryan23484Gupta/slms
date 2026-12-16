import { useMemo, useRef, useState } from 'react';
import { FlatList, Modal, Platform, Pressable, StyleSheet, Switch, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius } from '../../theme';
import { CheckIcon, ChevronRightIcon, EyeIcon, EyeOffIcon, SearchIcon, XIcon } from '../icons';
import { AppText } from './Text';
import { IconButton } from './Button';
import { KeyboardScrollContext, useKeyboardScroll } from './KeyboardAware';

export function FieldLabel({ label, required }) {
  if (!label) return null;
  return (
    <AppText variant="label" style={styles.label}>
      {label}
      {required ? <AppText color={colors.danger}> *</AppText> : null}
    </AppText>
  );
}

function FieldMessage({ error, hint }) {
  if (error) {
    return (
      <AppText variant="small" color={colors.dangerText} accessibilityLiveRegion="polite">
        {error}
      </AppText>
    );
  }
  return hint ? <AppText variant="small">{hint}</AppText> : null;
}

export function TextField({ label, required, error, hint, icon: Icon, right, style, inputStyle, multiline, editable = true, ref, ...props }) {
  const [focused, setFocused] = useState(false);
  const inputRef = useRef(null);
  const keyboardScroll = useKeyboardScroll();
  const setInputRef = (node) => {
    inputRef.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  };
  return (
    <View style={[styles.field, style]}>
      <FieldLabel label={label} required={required} />
      <View style={[styles.inputBox, multiline && styles.multiline, focused && styles.focused, error && styles.errorBox, !editable && styles.disabled]}>
        {Icon ? <Icon color={colors.faint} size={18} /> : null}
        <TextInput
          placeholderTextColor={colors.faint}
          maxFontSizeMultiplier={1.6}
          {...props}
          ref={setInputRef}
          style={[styles.input, multiline && styles.inputMultiline, inputStyle]}
          onFocus={(e) => {
            setFocused(true);
            keyboardScroll?.onFieldFocus(inputRef);
            props.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            keyboardScroll?.onFieldBlur(inputRef);
            props.onBlur?.(e);
          }}
          accessibilityLabel={props.accessibilityLabel || label}
          accessibilityHint={error || undefined}
          multiline={multiline}
          editable={editable}
        />
        {right || null}
      </View>
      <FieldMessage error={error} hint={hint} />
    </View>
  );
}

export function PasswordField(props) {
  const [visible, setVisible] = useState(false);
  return (
    <TextField
      secureTextEntry={!visible}
      autoCapitalize="none"
      autoCorrect={false}
      right={<IconButton icon={visible ? EyeOffIcon : EyeIcon} onPress={() => setVisible((v) => !v)} accessibilityLabel={visible ? 'Hide password' : 'Show password'} color={colors.muted} size={18} style={styles.eye} />}
      {...props}
    />
  );
}

/** A tap-to-open list picker with search (used for state, district, plan and similar choices). */
export function SelectField({ label, required, value, options = [], onChange, placeholder = 'Select', error, hint, searchable, disabled, loading, title, style }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const insets = useSafeAreaInsets();
  const selected = options.find((o) => String(o.value) === String(value));
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => `${o.label} ${o.keywords || ''}`.toLowerCase().includes(q));
  }, [options, query]);

  const close = () => {
    setOpen(false);
    setQuery('');
  };

  return (
    <View style={[styles.field, style]}>
      <FieldLabel label={label} required={required} />
      <Pressable
        onPress={() => setOpen(true)}
        disabled={disabled || loading}
        accessibilityRole="button"
        accessibilityLabel={`${label || title || 'Select'}: ${selected ? selected.label : placeholder}`}
        style={({ pressed }) => [styles.inputBox, pressed && styles.focused, error && styles.errorBox, (disabled || loading) && styles.disabled]}
      >
        <AppText style={styles.selectText} color={selected ? colors.ink : colors.faint} numberOfLines={1}>
          {loading ? 'Loading…' : selected ? selected.label : placeholder}
        </AppText>
        <ChevronRightIcon color={colors.faint} size={18} style={styles.chevronDown} />
      </Pressable>
      <FieldMessage error={error} hint={hint} />

      <Modal visible={open} animationType="slide" transparent onRequestClose={close}>
        <KeyboardScrollContext.Provider value={null}>
        <View style={styles.sheetBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close" />
          <View style={[styles.sheet, { paddingBottom: insets.bottom + 8 }]}>
            <View style={styles.sheetHeader}>
              <AppText variant="heading" style={styles.flex}>
                {title || label || 'Select'}
              </AppText>
              <IconButton icon={XIcon} onPress={close} accessibilityLabel="Close" />
            </View>
            {searchable ? (
              <View style={styles.sheetSearch}>
                <TextField value={query} onChangeText={setQuery} placeholder="Search" icon={SearchIcon} autoCorrect={false} accessibilityLabel="Search options" />
              </View>
            ) : null}
            <FlatList
              data={filtered}
              keyExtractor={(item) => String(item.value)}
              keyboardShouldPersistTaps="handled"
              initialNumToRender={20}
              renderItem={({ item }) => {
                const active = String(item.value) === String(value);
                return (
                  <Pressable
                    onPress={() => {
                      onChange?.(item.value, item);
                      close();
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.divider }]}
                  >
                    <View style={styles.flex}>
                      <AppText color={active ? colors.primary : colors.ink} weight={active ? '600' : '400'}>
                        {item.label}
                      </AppText>
                      {item.hint ? <AppText variant="small">{item.hint}</AppText> : null}
                    </View>
                    {active ? <CheckIcon color={colors.primary} size={18} /> : null}
                  </Pressable>
                );
              }}
              ListEmptyComponent={<AppText variant="small" style={styles.noOptions}>No matches</AppText>}
            />
          </View>
        </View>
        </KeyboardScrollContext.Provider>
      </Modal>
    </View>
  );
}

export function Toggle({ label, description, value, onValueChange, disabled }) {
  return (
    <View style={styles.toggle}>
      <View style={styles.flex}>
        <AppText variant="subheading" weight="500">
          {label}
        </AppText>
        {description ? <AppText variant="small">{description}</AppText> : null}
      </View>
      <Switch
        value={Boolean(value)}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ true: colors.primary, false: colors.borderStrong }}
        thumbColor="#ffffff"
        accessibilityLabel={label}
      />
    </View>
  );
}

/** Segmented control for switching views inside a screen. */
export function Segmented({ options, value, onChange, style }) {
  return (
    <View style={[styles.segmented, style]} accessibilityRole="tablist">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={[styles.segment, active && styles.segmentActive]}
          >
            <AppText variant="small" weight="600" color={active ? colors.ink : colors.muted} numberOfLines={1}>
              {o.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Horizontally scrolling filter chips. */
export function Chips({ options, value, onChange, style }) {
  return (
    <FlatList
      horizontal
      data={options}
      keyExtractor={(o) => String(o.value)}
      showsHorizontalScrollIndicator={false}
      style={style}
      contentContainerStyle={styles.chips}
      renderItem={({ item }) => {
        const active = item.value === value;
        return (
          <Pressable
            onPress={() => onChange(item.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={[styles.chip, active && styles.chipActive]}
          >
            <AppText variant="small" weight="600" color={active ? '#ffffff' : colors.text}>
              {item.label}
            </AppText>
          </Pressable>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  field: { gap: 6 },
  label: { marginBottom: 0 },
  inputBox: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  multiline: { alignItems: 'flex-start', paddingVertical: 10 },
  focused: { borderColor: colors.primary },
  errorBox: { borderColor: colors.danger },
  disabled: { backgroundColor: colors.divider },
  // The box shows focus with its border, so the browser's own focus ring is turned off in the web build.
  input: { flex: 1, fontSize: 16, color: colors.ink, paddingVertical: 10, minHeight: 44, ...(Platform.OS === 'web' ? { outlineStyle: 'none' } : null) },
  inputMultiline: { minHeight: 88, textAlignVertical: 'top', paddingVertical: 0 },
  eye: { marginRight: -10, width: 40, height: 40 },
  selectText: { flex: 1, fontSize: 16 },
  chevronDown: { transform: [{ rotate: '90deg' }] },
  sheetBackdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, maxHeight: '85%', minHeight: '45%' },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 8, paddingTop: 8 },
  sheetSearch: { paddingHorizontal: 16, paddingBottom: 8 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 14, minHeight: 48 },
  noOptions: { padding: 20, textAlign: 'center' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  segmented: { flexDirection: 'row', backgroundColor: colors.divider, borderRadius: radius.md, padding: 3 },
  segment: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 8, paddingHorizontal: 6 },
  segmentActive: { backgroundColor: colors.surface, shadowColor: '#0f172a', shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  chips: { gap: 8, paddingVertical: 2 },
  chip: { paddingHorizontal: 14, minHeight: 36, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, justifyContent: 'center' },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
});
