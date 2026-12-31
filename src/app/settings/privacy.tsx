import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Share, View } from 'react-native';
import { Sheet, toast } from '../../components/states';
import { Button, Card, Field, Icon, IconButton, Row, Screen, SectionHeader, T, type IconName } from '../../components/ui';
import { api } from '../../lib/api';
import { shellSignedOut } from '../../lib/shell-sign-in';
import { errorMessage } from '../../lib/errors';
import { useTheme } from '../../theme/ThemeProvider';
import { space } from '../../theme/tokens';

const FACTS: { icon: IconName; title: string; body: string }[] = [
  { icon: 'eye-off-outline', title: 'Nobody sees your individual answers', body: 'Other users, group owners and friends only ever see totals. The database itself blocks reading anyone else’s answers.' },
  { icon: 'people-outline', title: 'Results need a crowd', body: 'Percentages stay hidden until a question has enough answers (20 for public questions, at least 5 in groups), so a single vote can’t be singled out.' },
  { icon: 'alert-circle-outline', title: 'Small groups can still guess', body: 'In a group of friends, timing and who’s active can hint at who answered what. Answer group questions with that in mind.' },
  { icon: 'server-outline', title: 'Anonymous isn’t invisible to us', body: 'We run the service, so we store your answers linked to your account id to enforce one vote per person and stop abuse. We never sell it and never show it next to your answers.' },
  { icon: 'finger-print-outline', title: 'Minimal data', body: 'No real name. We don’t keep IP addresses or device ids for profiling. Analytics use a random install id, never your account.' },
  { icon: 'trash-outline', title: 'Deleting means deleting', body: 'Deleting your account removes your profile, streaks, badges, groups and reactions. Your past votes stay only as anonymous numbers in the totals.' },
];

export default function Privacy() {
  const { c } = useTheme();
  const [exporting, setExporting] = useState(false);
  const [del, setDel] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);

  const exportData = async () => {
    setExporting(true);
    try {
      const data = await api.exportData();
      const json = JSON.stringify(data, null, 2);
      if (Platform.OS === 'web') {
        const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url; a.download = 'nobody-knows-my-data.json'; a.click();
        URL.revokeObjectURL(url);
      } else {
        await Share.share({ title: 'My Nobody Knows data', message: json });
      }
    } catch (e) { toast.error(errorMessage(e)); }
    finally { setExporting(false); }
  };

  const deleteAccount = async () => {
    setDeleting(true);
    try { await api.deleteAccount(); await shellSignedOut(); toast.success('Your account was deleted.'); }
    catch (e) { toast.error(errorMessage(e)); setDeleting(false); }
  };

  return (
    <Screen>
      <Row gap={space.md}><IconButton icon="chevron-back" label="Back" onPress={() => router.back()} /><T variant="title">Privacy & your data</T></Row>
      {FACTS.map((f) => (
        <Card key={f.title} style={{ flexDirection: 'row', gap: space.md }}>
          <Icon name={f.icon} size={22} color={c.accent} />
          <View style={{ flex: 1, gap: 2 }}><T variant="bodyStrong">{f.title}</T><T variant="caption" tone="muted">{f.body}</T></View>
        </Card>
      ))}
      <SectionHeader title="Your data" />
      <Button kind="secondary" icon="download-outline" label="Export my data" loading={exporting} onPress={exportData} />
      <Button kind="danger" icon="trash-outline" label="Delete my account" onPress={() => setDel(true)} />
      <T variant="caption" tone="faint">Nobody Knows is for adults (18+). Questions about your data under India’s DPDP Act: use Help & support in the app listing.</T>

      <Sheet visible={del} onClose={() => setDel(false)} title="Delete your account?">
        <View style={{ gap: space.md }}>
          <T tone="muted">This can’t be undone. Your profile, streaks, badges, group memberships and reactions are removed. Your past votes remain only as anonymous counts.</T>
          <Field label='Type DELETE to confirm' value={confirm} onChangeText={setConfirm} autoCapitalize="characters" />
          <Button kind="danger" label="Delete permanently" disabled={confirm.trim() !== 'DELETE'} loading={deleting} onPress={deleteAccount} />
          <Button kind="ghost" label="Keep my account" onPress={() => setDel(false)} />
        </View>
      </Sheet>
    </Screen>
  );
}
