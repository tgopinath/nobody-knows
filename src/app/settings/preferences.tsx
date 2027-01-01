import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Switch, View } from 'react-native';
import { toast } from '../../components/states';
import { LangSlot } from '../../components/lang-slot';
import { Moon } from '../../components/after-dark';
import { Button, Card, Chip, Divider, Field, Icon, IconButton, Row, Screen, SectionHeader, T, type IconName } from '../../components/ui';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { LANGUAGES } from '../../lib/locales';
import { useCategories } from '../../lib/queries';
import { usePrefs } from '../../stores/prefs';
import { useSession } from '../../stores/session';
import { useTheme } from '../../theme/ThemeProvider';
import { space } from '../../theme/tokens';

const NOTIFS: { key: 'daily' | 'challenge' | 'poll' | 'trending'; label: string; detail: string }[] = [
  { key: 'daily', label: 'Daily question', detail: '“A new question is waiting for you.”' },
  { key: 'challenge', label: 'Daily experiment', detail: '“Your daily experiment is ready.”' },
  { key: 'poll', label: 'Your polls', detail: 'When a poll you made gets new answers' },
  { key: 'trending', label: 'Trending', detail: 'Occasional questions people are talking about' },
];

export default function Preferences() {
  const { c } = useTheme();
  const theme = usePrefs((s) => s.theme);
  const setTheme = usePrefs((s) => s.setTheme);
  const profile = useSession((s) => s.profile)!;
  const refresh = useSession((s) => s.refreshProfile);
  const cats = useCategories();
  const qc = useQueryClient();
  const [nickname, setNickname] = useState(profile.nickname ?? '');
  const [busy, setBusy] = useState(false);

  const patch = async (p: Parameters<typeof api.updateProfile>[0]) => {
    try {
      await api.updateProfile(p);
      await refresh();
      if (p.blocked_category_ids) { qc.invalidateQueries({ queryKey: ['explore'] }); qc.invalidateQueries({ queryKey: ['confessions'] }); }
    }
    catch (e) { toast.error(errorMessage(e)); }
  };
  const saveNick = async () => {
    const v = nickname.trim();
    if (v && !/^[A-Za-z0-9 _.-]{2,24}$/.test(v)) return toast.error('2–24 letters, numbers, spaces, dots or dashes.');
    setBusy(true); await patch({ nickname: v || null }); setBusy(false); toast.success('Saved');
  };
  const blocked = new Set(profile.blocked_category_ids);
  const prefs = profile.notification_prefs;

  return (
    <Screen>
      <Row gap={space.md}><IconButton icon="chevron-back" label="Back" onPress={() => router.back()} /><View style={{ flex: 1 }}><T variant="title">Preferences</T></View><LangSlot /></Row>

      <SectionHeader title="Theme" />
      <Row gap={space.sm}>{(['dark', 'light', 'system'] as const).map((t) => <Chip key={t} label={t[0].toUpperCase() + t.slice(1)} active={theme === t} onPress={() => setTheme(t)} />)}</Row>

      <SectionHeader title="Nickname" />
      <Field label="Shown only in private groups" value={nickname} onChangeText={setNickname} maxLength={24} placeholder="Anonymous" autoCapitalize="none" />
      <Button kind="secondary" label="Save nickname" small full={false} loading={busy} onPress={saveNick} />

      <SectionHeader title="Question language" />
      <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
        {LANGUAGES.map((l) => <Chip key={l.code} label={l.name} active={profile.language === l.code} onPress={() => patch({ language: l.code })} />)}
      </Row>
      <T variant="caption" tone="faint">Questions are in English for now. We’ll use this to bring you questions in your language.</T>

      <SectionHeader title="After dark" />
      <Card onPress={() => router.push('/settings/after-dark')} accessibilityLabel="After dark" style={{ gap: space.xs }}>
        <Row gap={space.md}>
          <Moon size={40} />
          <View style={{ flex: 1 }}>
            <T variant="bodyStrong">{profile.after_dark ? 'After dark is on' : 'After dark is off'}</T>
            <T variant="caption" tone="faint">Bolder polls and Ask-me links: flirty, confessions, relationships, awkward truths. Off unless you turn it on.</T>
          </View>
          <Icon name="chevron-forward" size={18} color={c.textFaint} />
        </Row>
      </Card>

      <SectionHeader title="Notifications" />
      <Card style={{ padding: 0 }}>
        {NOTIFS.map((n, i) => (
          <View key={n.key}>
            {i > 0 && <Divider />}
            <Row style={{ padding: space.lg, justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}><T variant="bodyStrong">{n.label}</T><T variant="caption" tone="faint">{n.detail}</T></View>
              <Switch value={!!prefs[n.key]} onValueChange={(v) => patch({ notification_prefs: { ...prefs, [n.key]: v } })}
                trackColor={{ true: c.accent, false: c.border }} accessibilityLabel={n.label} />
            </Row>
          </View>
        ))}
      </Card>
      <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
        <T variant="caption" tone="muted">At most</T>
        {[1, 2, 3].map((n) => <Chip key={n} label={`${n} a day`} active={prefs.max_per_day === n} onPress={() => patch({ notification_prefs: { ...prefs, max_per_day: n } })} />)}
      </Row>

      <SectionHeader title="Hidden topics" />
      <T variant="caption" tone="faint">Questions and confessions from these categories won’t appear for you.</T>
      <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
        {(cats.data ?? []).map((cat) => (
          <Chip key={cat.id} label={cat.name} icon={(blocked.has(cat.id) ? 'eye-off' : cat.icon) as IconName} active={blocked.has(cat.id)}
            onPress={() => {
              const next = new Set(blocked);
              if (next.has(cat.id)) next.delete(cat.id); else next.add(cat.id);
              patch({ blocked_category_ids: [...next] });
            }} />
        ))}
      </Row>
    </Screen>
  );
}
