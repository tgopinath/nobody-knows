import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, router } from 'expo-router';
import React, { useRef, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Wordmark } from '../components/brand';
import { LangSlot } from '../components/lang-slot';
import { Button, Icon, Row, T, type IconName } from '../components/ui';
import { usePrefs } from '../stores/prefs';
import { useTheme } from '../theme/ThemeProvider';
import { MAX_CONTENT_WIDTH, radius, space } from '../theme/tokens';

const slides: { icon: IconName; title: string; body: string }[] = [
  { icon: 'eye-off', title: 'Everyone has something to hide.', body: 'Discover what people really think.' },
  { icon: 'shield-checkmark', title: 'Answer without fear.', body: 'Your individual answers are never publicly identified.' },
  { icon: 'stats-chart', title: 'Discover the truth.', body: 'Compare your answers with thousands of people.' },
];

export default function Onboarding() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const seen = usePrefs((s) => s.onboardingSeen);
  const setSeen = usePrefs((s) => s.setOnboardingSeen);
  const [page, setPage] = useState(0);
  const [pagerH, setPagerH] = useState(0);
  const ref = useRef<React.ComponentRef<typeof ScrollView>>(null);
  if (seen) return <Redirect href="/sign-in" />;

  const pageW = Math.min(width, MAX_CONTENT_WIDTH);
  const last = page === slides.length - 1;
  const next = () => {
    if (!last) { ref.current?.scrollTo({ x: (page + 1) * pageW, animated: true }); setPage(page + 1); }
    else { setSeen(); router.replace('/sign-in'); }
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.lg }}>
      <LinearGradient colors={[c.accentSoft, 'transparent']} style={StyleSheet.absoluteFill} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 0.6 }} />
      <View style={{ width: pageW, alignSelf: 'center', flex: 1 }}>
        <Row style={{ paddingHorizontal: space.xl, justifyContent: 'space-between' }}>
          <Wordmark size={15} />
          <Row>
            {!last && <Button kind="ghost" label="Skip" full={false} small onPress={() => { setSeen(); router.replace('/sign-in'); }} />}
            <LangSlot />
          </Row>
        </Row>
        <ScrollView ref={ref} horizontal pagingEnabled showsHorizontalScrollIndicator={false} style={{ flex: 1 }}
          onLayout={(e) => setPagerH(e.nativeEvent.layout.height)}
          onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / pageW))}
          >
          {slides.map((s, i) => (
            <View key={i} style={{ width: pageW, height: pagerH || undefined, paddingHorizontal: space.xl, justifyContent: 'center', gap: space.lg }}>
              <Animated.View entering={FadeInUp.delay(100)} style={[styles.badge, { backgroundColor: c.card, borderColor: c.border }]}>
                <Icon name={s.icon} size={40} color={c.accent} />
              </Animated.View>
              <T variant="display">{s.title}</T>
              <T variant="headline" tone="muted">{s.body}</T>
            </View>
          ))}
        </ScrollView>
        <View style={{ paddingHorizontal: space.xl, gap: space.lg }}>
          {last && (
            <View style={[styles.note, { backgroundColor: c.card, borderColor: c.border }]}>
              <Icon name="information-circle-outline" size={18} color={c.textMuted} />
              <T variant="caption" tone="muted" style={{ flex: 1 }}>
                Anonymous means other people never see who answered what. We still run the service, so we keep the minimum needed to stop abuse and enforce one vote per person — never your real name, and never shown next to your answers.
              </T>
            </View>
          )}
          <Row gap={6} style={{ justifyContent: 'center' }}>
            {slides.map((_, i) => <View key={i} style={{ width: i === page ? 22 : 7, height: 7, borderRadius: 4, backgroundColor: i === page ? c.accent : c.border }} />)}
          </Row>
          <Button label={last ? 'Let’s Get Started' : 'Next'} icon={last ? 'arrow-forward' : undefined} onPress={next} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { width: 88, height: 88, borderRadius: radius.xxl, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  note: { flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius.lg, borderWidth: 1 },
});
