import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { PublicProfile } from '../lib/social';
import { useTheme } from '../theme/ThemeProvider';
import { MAX_CONTENT_WIDTH, radius, space, type as typo } from '../theme/tokens';
import { Avatar } from './brand';
import { haptic, Icon, IconButton, Row, T, type IconName } from './ui';

/** One person in a list: avatar, name, @handle, optional actions on the right. */
export function PersonRow({ p, onPress, right, sub }: { p: PublicProfile; onPress?: () => void; right?: ReactNode; sub?: string }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${p.name}, @${p.handle}`} onPress={onPress}
      style={({ pressed }) => [styles.person, { backgroundColor: pressed ? c.cardPressed : 'transparent' }]}>
      <Avatar seed={p.avatar_seed} size={44} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Row gap={6}>
          <T variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>{p.name}</T>
          {p.private && <Icon name="lock-closed" size={12} color={c.textFaint} />}
        </Row>
        <T variant="caption" tone="faint" numberOfLines={1}>{sub ?? `@${p.handle}`}</T>
      </View>
      {right}
    </Pressable>
  );
}

export function Count({ value, label, onPress }: { value: number | string; label: string; onPress?: () => void }) {
  return (
    <Pressable accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={`${value} ${label}`} onPress={onPress} disabled={!onPress}
      style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: space.xs }}>
      <T variant="title">{value}</T>
      <T variant="caption" tone="faint">{label}</T>
    </Pressable>
  );
}

/** Top bar for full-screen pages: back, title (optionally with an avatar), and a right action. */
export function TopBar({ title, sub, avatar, onBack, onTitle, right }: {
  title: string; sub?: string; avatar?: string; onBack: () => void; onTitle?: () => void; right?: ReactNode;
}) {
  return (
    <Row gap={space.md}>
      <IconButton icon="chevron-back" label="Back" onPress={onBack} />
      <Pressable onPress={onTitle} disabled={!onTitle} accessibilityRole={onTitle ? 'button' : undefined}
        style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        {avatar ? <Avatar seed={avatar} size={36} /> : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <T variant="headline" numberOfLines={1}>{title}</T>
          {sub ? <T variant="caption" tone="faint" numberOfLines={1}>{sub}</T> : null}
        </View>
      </Pressable>
      {right}
    </Row>
  );
}

export function Bubble({ text, mine, meta, onLongPress, tone = 'accent' }: {
  text: string; mine: boolean; meta?: string; onLongPress?: () => void; tone?: 'accent' | 'accent2';
}) {
  const { c } = useTheme();
  const bg = mine ? (tone === 'accent' ? c.accent : c.accent2) : c.card;
  return (
    <View style={{ alignItems: mine ? 'flex-end' : 'flex-start', gap: 2 }}>
      <Pressable onLongPress={onLongPress} delayLongPress={350} accessibilityHint={onLongPress ? 'Long press for options' : undefined}
        style={[styles.bubble, { backgroundColor: bg, borderColor: mine ? bg : c.border },
          mine ? { borderBottomRightRadius: 6 } : { borderBottomLeftRadius: 6 }]}>
        <T selectable style={{ color: mine ? c.onAccent : c.text }}>{text}</T>
      </Pressable>
      {meta ? <T variant="caption" tone="faint" style={{ fontSize: 11 }}>{meta}</T> : null}
    </View>
  );
}

/** Message box pinned to the bottom, above the keyboard. */
export function Composer({ onSend, max, placeholder, disabled, note }: {
  onSend: (text: string) => Promise<void>; max: number; placeholder: string; disabled?: boolean; note?: string;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    try { await onSend(t); setText(''); haptic.tap(); } finally { setBusy(false); }
  };
  return (
    <View style={[styles.composerWrap, { borderTopColor: c.border, backgroundColor: c.bgElevated, paddingBottom: Math.max(insets.bottom, space.sm) }]}>
      <View style={{ width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center', gap: space.xs }}>
        {note ? <T variant="caption" tone="faint" style={{ textAlign: 'center' }}>{note}</T> : null}
        {!disabled && (
          <Row gap={space.sm} style={{ alignItems: 'flex-end' }}>
            <TextInput value={text} onChangeText={setText} placeholder={placeholder} placeholderTextColor={c.textFaint}
              multiline numberOfLines={1} maxLength={max} accessibilityLabel="Message"
              style={[typo.body, styles.input, { color: c.text, backgroundColor: c.card, borderColor: c.border }]} />
            <Pressable accessibilityRole="button" accessibilityLabel="Send" onPress={send} disabled={!text.trim() || busy}
              style={[styles.send, { backgroundColor: text.trim() ? c.accent : c.card, borderColor: text.trim() ? c.accent : c.border }]}>
              <Icon name="arrow-up" size={20} color={text.trim() ? c.onAccent : c.textFaint} />
            </Pressable>
          </Row>
        )}
      </View>
    </View>
  );
}

export function ChatShell({ children }: { children: ReactNode }) {
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {children}
    </KeyboardAvoidingView>
  );
}

export function MenuRow({ icon, label, onPress, danger }: { icon: IconName; label: string; onPress: () => void; danger?: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.menuRow, { backgroundColor: pressed ? c.cardPressed : c.card, borderColor: c.border }]}>
      <Icon name={icon} size={20} color={danger ? c.danger : c.text} />
      <T variant="bodyStrong" tone={danger ? 'danger' : 'text'}>{label}</T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  person: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 64, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.lg },
  bubble: { maxWidth: '82%', paddingHorizontal: space.md, paddingVertical: space.sm + 2, borderRadius: radius.xl, borderWidth: 1 },
  composerWrap: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: space.md, paddingTop: space.sm },
  input: { flex: 1, minHeight: 44, maxHeight: 120, borderRadius: radius.xl, borderWidth: 1, paddingHorizontal: space.lg, paddingTop: 11, paddingBottom: 11, fontSize: 16 },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52, paddingHorizontal: space.lg, borderRadius: radius.lg, borderWidth: 1 },
});
