import { useEffect } from 'react';
import { Modal, Pressable, StyleSheet, View, type DimensionValue } from 'react-native';
import Animated, { FadeInDown, FadeOutUp, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';
import { useTheme } from '../theme/ThemeProvider';
import { radius, space } from '../theme/tokens';
import { Button, Icon, T, type IconName } from './ui';

export function EmptyState({ icon, title, body, action, onAction }: { icon: IconName; title: string; body?: string; action?: string; onAction?: () => void }) {
  const { c } = useTheme();
  return (
    <View style={styles.state}>
      <View style={[styles.stateIcon, { backgroundColor: c.accentSoft }]}><Icon name={icon} size={26} color={c.accent} /></View>
      <T variant="headline" style={{ textAlign: 'center' }}>{title}</T>
      {body ? <T tone="muted" style={{ textAlign: 'center' }}>{body}</T> : null}
      {action ? <Button label={action} onPress={onAction} full={false} kind="secondary" style={{ alignSelf: 'center', marginTop: space.sm }} /> : null}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <EmptyState icon="cloud-offline-outline" title="Couldn’t load this" body={message} action={onRetry ? 'Try again' : undefined} onAction={onRetry} />;
}

export function Skeleton({ height = 16, width = '100%', r = radius.sm }: { height?: number; width?: DimensionValue; r?: number }) {
  const { c } = useTheme();
  const o = useSharedValue(0.4);
  useEffect(() => { o.value = withRepeat(withTiming(1, { duration: 800 }), -1, true); }, [o]);
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ height, width, borderRadius: r, backgroundColor: c.cardPressed }, style]} />;
}

export function CardSkeleton({ lines = 3 }: { lines?: number }) {
  const { c } = useTheme();
  return (
    <View style={[styles.skelCard, { backgroundColor: c.card, borderColor: c.border }]}>
      <Skeleton width={90} height={12} />
      <Skeleton height={26} />
      <Skeleton height={26} width="70%" />
      {Array.from({ length: lines }).map((_, i) => <Skeleton key={i} height={52} r={radius.lg} />)}
    </View>
  );
}

// ---- Toasts -----------------------------------------------------------------
type ToastMsg = { id: number; text: string; tone: 'info' | 'error' | 'success' };
const useToasts = create<{ items: ToastMsg[]; push: (t: Omit<ToastMsg, 'id'>) => void; drop: (id: number) => void }>((set) => ({
  items: [],
  push: (t) => {
    const id = Date.now() + Math.random();
    set((s) => ({ items: [...s.items.slice(-2), { ...t, id }] }));
    setTimeout(() => set((s) => ({ items: s.items.filter((i) => i.id !== id) })), 3200);
  },
  drop: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
}));

export const toast = {
  info: (text: string) => useToasts.getState().push({ text, tone: 'info' }),
  error: (text: string) => useToasts.getState().push({ text, tone: 'error' }),
  success: (text: string) => useToasts.getState().push({ text, tone: 'success' }),
};

export function ToastHost() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { items, drop } = useToasts();
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { top: insets.top + space.sm, alignItems: 'center' }]}>
      {items.map((t) => (
        <Animated.View key={t.id} entering={FadeInDown} exiting={FadeOutUp} style={{ width: '100%', maxWidth: 480, paddingHorizontal: space.lg, marginBottom: space.sm }}>
          <Pressable onPress={() => drop(t.id)} accessibilityRole="alert"
            style={[styles.toast, { backgroundColor: c.bgElevated, borderColor: t.tone === 'error' ? c.danger : t.tone === 'success' ? c.success : c.border }]}>
            <Icon name={t.tone === 'error' ? 'alert-circle' : t.tone === 'success' ? 'checkmark-circle' : 'information-circle'} size={20}
              color={t.tone === 'error' ? c.danger : t.tone === 'success' ? c.success : c.accent} />
            <T variant="caption" style={{ flex: 1 }}>{t.text}</T>
          </Pressable>
        </Animated.View>
      ))}
    </View>
  );
}

// ---- Bottom sheet -----------------------------------------------------------
export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title?: string; children: React.ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }]} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: c.bgElevated, borderColor: c.border, paddingBottom: insets.bottom + space.lg }]}>
        <View style={[styles.grabber, { backgroundColor: c.border }]} />
        {title ? <T variant="title" style={{ marginBottom: space.md }}>{title}</T> : null}
        {children}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  state: { alignItems: 'center', gap: space.sm, paddingVertical: space.huge, paddingHorizontal: space.xl },
  stateIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm },
  skelCard: { borderRadius: radius.xl, borderWidth: 1, padding: space.lg, gap: space.md },
  toast: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.lg, borderWidth: 1 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, borderWidth: 1, padding: space.xl, maxWidth: 640, alignSelf: 'center', width: '100%' },
  grabber: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: space.lg },
});
