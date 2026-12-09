import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo } from 'react';
import { Dimensions, StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeOut, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';
import { font } from '../theme/tokens';
import { LogoMark } from './brand';
import { T } from './ui';

function Particle({ i }: { i: number }) {
  const { width, height } = Dimensions.get('window');
  const seed = useMemo(() => ({ x: ((i * 97) % 100) / 100, y: ((i * 53) % 100) / 100, s: 2 + (i % 3) }), [i]);
  const t = useSharedValue(0);
  useEffect(() => { t.value = withRepeat(withTiming(1, { duration: 2400 + i * 90, easing: Easing.inOut(Easing.sin) }), -1, true); }, [t, i]);
  const style = useAnimatedStyle(() => ({ opacity: 0.15 + t.value * 0.5, transform: [{ translateY: -t.value * 24 }] }));
  return <Animated.View style={[{ position: 'absolute', left: seed.x * width, top: seed.y * height, width: seed.s, height: seed.s, borderRadius: 2, backgroundColor: i % 2 ? '#9B7CFF' : '#FF79A8' }, style]} />;
}

/** In-app splash, under 2 s: logo fade-in over a drifting gradient with floating particles. */
export function AnimatedSplash() {
  const o = useSharedValue(0);
  const scale = useSharedValue(0.9);
  const tag = useSharedValue(0);
  useEffect(() => {
    o.value = withTiming(1, { duration: 500 });
    scale.value = withTiming(1, { duration: 700, easing: Easing.out(Easing.back(1.4)) });
    tag.value = withDelay(400, withTiming(1, { duration: 500 }));
  }, [o, scale, tag]);
  const logo = useAnimatedStyle(() => ({ opacity: o.value, transform: [{ scale: scale.value }] }));
  const tagline = useAnimatedStyle(() => ({ opacity: tag.value, transform: [{ translateY: (1 - tag.value) * 8 }] }));
  return (
    <Animated.View exiting={FadeOut.duration(300)} style={[StyleSheet.absoluteFill, { zIndex: 100 }]}>
      <LinearGradient colors={['#0D0D12', '#1E1538', '#0D0D12']} style={StyleSheet.absoluteFill} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} />
      {Array.from({ length: 22 }).map((_, i) => <Particle key={i} i={i} />)}
      <View style={styles.center}>
        <Animated.View style={[{ alignItems: 'center', gap: 18 }, logo]}>
          <LogoMark size={84} />
          <T style={{ fontFamily: font.black, fontSize: 32, color: '#fff', letterSpacing: -1 }}>Nobody Knows</T>
        </Animated.View>
        <Animated.View style={tagline}>
          <T style={{ fontFamily: font.medium, fontSize: 15, color: '#A4A4B5', marginTop: 10 }}>Be honest. Stay anonymous.</T>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({ center: { flex: 1, alignItems: 'center', justifyContent: 'center' } });
