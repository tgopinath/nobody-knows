import { Tabs } from 'expo-router';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../components/ui';
import { useTheme } from '../../theme/ThemeProvider';
import { font } from '../../theme/tokens';

const tabs: { name: string; title: string; icon: IconName; active: IconName }[] = [
  { name: 'index', title: 'Discover', icon: 'sparkles-outline', active: 'sparkles' },
  { name: 'explore', title: 'Explore', icon: 'compass-outline', active: 'compass' },
  { name: 'create', title: 'Create', icon: 'add-circle-outline', active: 'add-circle' },
  { name: 'results', title: 'Results', icon: 'stats-chart-outline', active: 'stats-chart' },
  { name: 'profile', title: 'Profile', icon: 'person-circle-outline', active: 'person-circle' },
];

export default function TabLayout() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.accent,
        tabBarInactiveTintColor: c.textFaint,
        tabBarLabelStyle: { fontFamily: font.semibold, fontSize: 11 },
        tabBarStyle: {
          backgroundColor: c.bgElevated,
          borderTopColor: c.border,
          height: 62 + insets.bottom,
          paddingTop: 6,
          paddingBottom: Platform.OS === 'web' ? 8 : Math.max(insets.bottom, 8),
        },
        sceneStyle: { backgroundColor: c.bg },
      }}
    >
      {tabs.map((t) => (
        <Tabs.Screen key={t.name} name={t.name} options={{
          title: t.title,
          tabBarAccessibilityLabel: t.title,
          tabBarIcon: ({ color, focused, size }) => <Icon name={focused ? t.active : t.icon} size={size ?? 24} color={color as string} />,
        }} />
      ))}
    </Tabs>
  );
}
