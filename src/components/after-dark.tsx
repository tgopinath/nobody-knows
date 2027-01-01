import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { AFTER_DARK_THEMES, localized, pickPrompts, type AfterDarkPrompt, type AfterDarkTheme } from '../lib/after-dark';
import { useTheme } from '../theme/ThemeProvider';
import { radius, space } from '../theme/tokens';
import { Chip, Icon, Pill, Row, T } from './ui';

/** Night palette used for every After-dark surface, in both app themes. */
export const NIGHT = { from: '#1B1030', mid: '#0D0D12', to: '#2A0F26', glow: '#FF79A8', moon: '#E8E1FF', text: '#CFC8E6' };

export function Moon({ size = 56 }: { size?: number }) {
  return (
    <LinearGradient colors={[NIGHT.from, NIGHT.to]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
      style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="moon" size={size * 0.45} color={NIGHT.moon} />
    </LinearGradient>
  );
}

/** The "After dark" tag on polls and links. */
export function AfterDarkTag() {
  return <Pill label="After dark" icon="moon" tone="accent2" />;
}

/**
 * Prompt ideas for a poll or an Ask-me link: pick a theme, tap a prompt to use it
 * (in the language on screen), shuffle for more.
 */
export function PromptIdeas({ kind, onPick, count = 4 }: { kind: 'poll' | 'ask'; onPick: (text: string, p: AfterDarkPrompt) => void; count?: number }) {
  const { c } = useTheme();
  const [theme, setTheme] = useState<AfterDarkTheme>('flirty');
  const [seed, setSeed] = useState(0);
  return (
    <View style={{ gap: space.sm }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Row gap={space.xs}><Icon name="moon" size={14} color={NIGHT.glow} /><T variant="caption" tone="muted">After-dark ideas</T></Row>
        <Pressable onPress={() => setSeed(seed + count)} accessibilityRole="button" accessibilityLabel="More ideas" hitSlop={10}
          style={{ flexDirection: 'row', gap: 4, alignItems: 'center', minHeight: 32 }}>
          <Icon name="shuffle" size={14} color={c.accent} /><T variant="caption" tone="accent">More ideas</T>
        </Pressable>
      </Row>
      <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
        {AFTER_DARK_THEMES.map((t) => <Chip key={t.key} label={t.label} icon={t.icon} active={theme === t.key} onPress={() => { setTheme(t.key); setSeed(0); }} />)}
      </Row>
      {pickPrompts(kind, count, seed, theme).map((p) => (
        <Pressable key={p.id} onPress={() => onPick(localized(p.text), p)} accessibilityRole="button" accessibilityLabel={p.text}
          style={({ pressed }) => ({ borderRadius: radius.lg, borderWidth: 1, borderColor: pressed ? NIGHT.glow : c.border, backgroundColor: c.card, paddingHorizontal: space.md, paddingVertical: space.md, flexDirection: 'row', gap: space.sm, alignItems: 'center' })}>
          <T style={{ flex: 1 }}>{p.text}</T>
          <Icon name="add-circle-outline" size={18} color={c.accent} />
        </Pressable>
      ))}
    </View>
  );
}
