import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  type PressableProps, type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { MAX_CONTENT_WIDTH, radius, space, TOUCH_MIN, type as typo } from '../theme/tokens';

export type IconName = ComponentProps<typeof Ionicons>['name'];
export const Icon = Ionicons;

export const haptic = {
  tap: () => Platform.OS !== 'web' && Haptics.selectionAsync().catch(() => {}),
  success: () => Platform.OS !== 'web' && Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}),
};

type Variant = keyof typeof typo;
type Tone = 'text' | 'muted' | 'faint' | 'accent' | 'accent2' | 'success' | 'danger' | 'onAccent';

export function T({ variant = 'body', tone = 'text', style, ...rest }: TextProps & { variant?: Variant; tone?: Tone }) {
  const { c } = useTheme();
  const color = { text: c.text, muted: c.textMuted, faint: c.textFaint, accent: c.accent, accent2: c.accent2, success: c.success, danger: c.danger, onAccent: c.onAccent }[tone];
  return <Text {...rest} style={[typo[variant] as TextStyle, { color }, style]} />;
}

/** Page shell: safe areas, centred max width on large screens. */
export function Screen({ children, scroll = true, padded = true, edges = ['top'], contentStyle, refreshControl }: {
  children: ReactNode; scroll?: boolean; padded?: boolean; edges?: ('top' | 'bottom')[];
  contentStyle?: StyleProp<ViewStyle>; refreshControl?: ComponentProps<typeof ScrollView>['refreshControl'];
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const pad = {
    paddingTop: edges.includes('top') ? insets.top + space.sm : 0,
    paddingBottom: (edges.includes('bottom') ? insets.bottom : 0) + space.xxxl,
    paddingHorizontal: padded ? space.lg : 0,
  };
  const inner = <View style={[styles.inner, contentStyle]}>{children}</View>;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {scroll ? (
        <ScrollView contentContainerStyle={pad} keyboardShouldPersistTaps="handled" refreshControl={refreshControl} showsVerticalScrollIndicator={false}>
          {inner}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, pad]}>{inner}</View>
      )}
    </View>
  );
}

type ButtonProps = PressableProps & {
  label: string; kind?: 'primary' | 'secondary' | 'ghost' | 'danger'; icon?: IconName; loading?: boolean; full?: boolean; small?: boolean;
};

export function Button({ label, kind = 'primary', icon, loading, full = true, small, disabled, style, onPress, ...rest }: ButtonProps) {
  const { c } = useTheme();
  const bg = { primary: c.accent, secondary: c.card, ghost: 'transparent', danger: 'transparent' }[kind];
  const fg = { primary: c.onAccent, secondary: c.text, ghost: c.accent, danger: c.danger }[kind];
  const border = kind === 'secondary' ? c.border : kind === 'danger' ? c.danger : 'transparent';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled || loading, busy: loading }}
      disabled={disabled || loading}
      onPress={(e) => { haptic.tap(); onPress?.(e); }}
      style={(state) => [
        styles.button,
        { backgroundColor: bg, borderColor: border, opacity: disabled ? 0.45 : state.pressed ? 0.85 : 1, alignSelf: full ? 'stretch' : 'flex-start' },
        small && { minHeight: 40, paddingHorizontal: space.md },
        typeof style === 'function' ? style(state) : style,
      ]}
      {...rest}
    >
      {loading ? <ActivityIndicator color={fg} /> : (
        <>
          {icon && <Ionicons name={icon} size={small ? 16 : 18} color={fg} />}
          <T variant="bodyStrong" style={{ color: fg }}>{label}</T>
        </>
      )}
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, badge }: { icon: IconName; label: string; onPress?: () => void; badge?: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8}
      style={({ pressed }) => [styles.iconButton, { backgroundColor: pressed ? c.cardPressed : c.card, borderColor: c.border }]}>
      <Ionicons name={icon} size={20} color={c.text} />
      {badge && <View style={[styles.dot, { backgroundColor: c.accent2, borderColor: c.card }]} />}
    </Pressable>
  );
}

export function Card({ children, style, onPress, accessibilityLabel }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; accessibilityLabel?: string }) {
  const { c } = useTheme();
  const base = [styles.card, { backgroundColor: c.card, borderColor: c.border }];
  if (!onPress) return <View style={[base, style]}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={() => { haptic.tap(); onPress(); }}
      style={({ pressed }) => [base, pressed && { backgroundColor: c.cardPressed, transform: [{ scale: 0.985 }] }, style]}>
      {children}
    </Pressable>
  );
}

export function Chip({ label, icon, active, onPress }: { label: string; icon?: IconName; active?: boolean; onPress?: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress}
      style={[styles.chip, { backgroundColor: active ? c.accentSoft : c.card, borderColor: active ? c.accent : c.border }]}>
      {icon && <Ionicons name={icon} size={14} color={active ? c.accent : c.textMuted} />}
      <T variant="caption" style={{ color: active ? c.accent : c.textMuted }}>{label}</T>
    </Pressable>
  );
}

export function Pill({ label, icon, tone = 'accent' }: { label: string; icon?: IconName; tone?: 'accent' | 'accent2' | 'success' | 'muted' }) {
  const { c } = useTheme();
  const map = { accent: [c.accentSoft, c.accent], accent2: [c.accent2Soft, c.accent2], success: [c.successSoft, c.success], muted: [c.bgElevated, c.textMuted] } as const;
  const [bg, fg] = map[tone];
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      {icon && <Ionicons name={icon} size={12} color={fg} />}
      <T variant="micro" style={{ color: fg }}>{label}</T>
    </View>
  );
}

export function Field({ label, hint, error, counter, style, multiline, ...rest }: TextInputProps & { label: string; hint?: string; error?: string | null; counter?: number }) {
  {
    const { c } = useTheme();
    const len = typeof rest.value === 'string' ? rest.value.length : 0;
    return (
      <View style={{ gap: space.xs }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T variant="caption" tone="muted">{label}</T>
          {counter ? <T variant="caption" tone={len > counter ? 'danger' : 'faint'}>{len}/{counter}</T> : null}
        </View>
        <TextInput
          placeholderTextColor={c.textFaint}
          multiline={multiline}
          accessibilityLabel={label}
          style={[styles.input, typo.body, { color: c.text, backgroundColor: c.bgElevated, borderColor: error ? c.danger : c.border },
            multiline && { minHeight: 110, textAlignVertical: 'top', paddingTop: space.md }, style]}
          {...rest}
        />
        {error ? <T variant="caption" tone="danger">{error}</T> : hint ? <T variant="caption" tone="faint">{hint}</T> : null}
      </View>
    );
  }
}

export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.sectionHeader}>
      <T variant="title">{title}</T>
      {action && <Pressable onPress={onAction} hitSlop={10} accessibilityRole="button"><T variant="caption" tone="accent">{action}</T></Pressable>}
    </View>
  );
}

export function Row({ children, gap = space.sm, style }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

export function Divider() {
  const { c } = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.border }} />;
}

export function ListItem({ icon, label, detail, onPress, danger, right }: { icon: IconName; label: string; detail?: string; onPress?: () => void; danger?: boolean; right?: ReactNode }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.listItem, pressed && { backgroundColor: c.cardPressed }]}>
      <Ionicons name={icon} size={20} color={danger ? c.danger : c.textMuted} />
      <View style={{ flex: 1 }}>
        <T variant="bodyStrong" tone={danger ? 'danger' : 'text'}>{label}</T>
        {detail ? <T variant="caption" tone="faint">{detail}</T> : null}
      </View>
      {right ?? (onPress && <Ionicons name="chevron-forward" size={18} color={c.textFaint} />)}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  inner: { width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center', gap: space.lg },
  button: { minHeight: TOUCH_MIN + 4, borderRadius: radius.lg, paddingHorizontal: space.xl, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, borderWidth: 1 },
  iconButton: { width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  dot: { position: 'absolute', top: 9, right: 10, width: 9, height: 9, borderRadius: 5, borderWidth: 2 },
  card: { borderRadius: radius.xl, borderWidth: 1, padding: space.lg },
  chip: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.md, minHeight: 36, borderRadius: radius.pill, borderWidth: 1 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: space.sm, paddingVertical: 4, borderRadius: radius.pill, alignSelf: 'flex-start' },
  input: { minHeight: TOUCH_MIN, borderRadius: radius.md, borderWidth: 1, paddingHorizontal: space.md, fontSize: 16 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.sm },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingHorizontal: space.lg, paddingVertical: space.sm },
});
