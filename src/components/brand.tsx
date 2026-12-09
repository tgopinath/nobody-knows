import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { font, radius, space } from '../theme/tokens';
import { Icon, Row, T } from './ui';

/** The mark: an eye half-closed inside a rounded square — "nobody's looking". */
export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <LinearGradient colors={['#9B7CFF', '#FF79A8']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
      style={{ width: size, height: size, borderRadius: size * 0.3, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="eye-off" size={size * 0.55} color="#0D0D12" />
    </LinearGradient>
  );
}

export function Wordmark({ size = 18 }: { size?: number }) {
  return (
    <Row gap={space.sm}>
      <LogoMark size={size * 1.7} />
      <T style={{ fontFamily: font.black, fontSize: size, letterSpacing: -0.4 }}>Nobody Knows</T>
    </Row>
  );
}

export function Avatar({ seed, size = 44 }: { seed: string; size?: number }) {
  // Deterministic, identity-free avatar from a random seed (not the user id).
  const hues = [265, 330, 160, 200, 30, 290];
  const n = [...seed].reduce((a, ch) => a + ch.charCodeAt(0), 0);
  const h1 = hues[n % hues.length];
  const h2 = hues[(n >> 2) % hues.length];
  const icons = ['moon', 'sparkles', 'planet', 'leaf', 'flash', 'water'] as const;
  return (
    <LinearGradient colors={[`hsl(${h1},80%,68%)`, `hsl(${h2},75%,55%)`]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
      style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icons[n % icons.length]} size={size * 0.45} color="rgba(13,13,18,0.75)" />
    </LinearGradient>
  );
}

export function StreakIndicator({ days, today }: { days: number; today: boolean }) {
  const { c } = useTheme();
  return (
    <View accessibilityLabel={`${days} day streak`} style={[styles.streak, { backgroundColor: today ? c.accent2Soft : c.card, borderColor: today ? c.accent2 : c.border }]}>
      <Icon name="flame" size={16} color={today ? c.accent2 : c.textFaint} />
      <T variant="bodyStrong" style={{ color: today ? c.accent2 : c.textMuted }}>{days}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  streak: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 44, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1 },
});
