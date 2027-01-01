import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { AfterDarkTag, NIGHT, PromptIdeas } from '../../components/after-dark';
import { EmptyState, toast } from '../../components/states';
import { Button, Card, Chip, Field, Icon, Pill, Row, Screen, SectionHeader, T, type IconName } from '../../components/ui';
import { useQueryClient, useQuery } from '@tanstack/react-query';
import { track } from '../../lib/analytics';
import { AFTER_DARK_PROMPTS, localized } from '../../lib/after-dark';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { keys, useCategories } from '../../lib/queries';
import { timeAgo } from '../../lib/time';
import { useSession } from '../../stores/session';
import type { QuestionType, Visibility } from '../../lib/types';
import { useTheme } from '../../theme/ThemeProvider';
import { space } from '../../theme/tokens';

const TYPES: { key: QuestionType; label: string; preset: string[] }[] = [
  { key: 'yes_no', label: 'Yes / No', preset: ['Yes', 'No'] },
  { key: 'agree_disagree', label: 'Agree / Disagree', preset: ['Agree', 'Not sure', 'Disagree'] },
  { key: 'frequency', label: 'Never / Sometimes / Often', preset: ['Never', 'Sometimes', 'Often'] },
  { key: 'rating', label: 'Rating 1–5', preset: ['1', '2', '3', '4', '5'] },
  { key: 'multiple_choice', label: 'Multiple choice', preset: ['', ''] },
];
const DURATIONS = [{ h: 24, label: '1 day' }, { h: 72, label: '3 days' }, { h: 168, label: '1 week' }, { h: 720, label: '30 days' }];
const VIS: { key: Visibility; label: string; icon: IconName; note: string }[] = [
  { key: 'public', label: 'Public', icon: 'globe-outline', note: 'Reviewed by a moderator before it goes live. 2 per day on the free plan.' },
  { key: 'invite_only', label: 'Invite-only', icon: 'link-outline', note: 'Not listed anywhere. Only people with the link can answer.' },
];
const DARK_NOTE: Partial<Record<Visibility, string>> = {
  public: 'Goes to the After dark feed, seen only by people who turned After dark on. Reviewed by a moderator first. Counts toward your 2 a day.',
  invite_only: 'Only people with the link who have After dark on can open it. It can’t be posted to your profile.',
};
const PII = /(https?:\/\/|www\.|@[a-z0-9_]{3,}|\d[\d\s-]{8,}\d)/i;

export default function Create() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const cats = useCategories();
  const polls = useQuery({ queryKey: keys.polls, queryFn: api.myPolls });
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [type, setType] = useState<QuestionType>('yes_no');
  const [options, setOptions] = useState<string[]>(['Yes', 'No']);
  const [hours, setHours] = useState(168);
  const [visibility, setVisibility] = useState<Visibility>('public');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const afterDarkOn = useSession((s) => s.profile?.after_dark === true);
  const params = useLocalSearchParams<{ dark?: string; prompt?: string }>();
  const [darkPicked, setDark] = useState(params.dark === '1');
  const dark = darkPicked && afterDarkOn;
  // a prompt picked on the After dark screen arrives as ?dark=1&prompt=<id>: apply it once
  const [applied, setApplied] = useState<string | null>(null);
  if (params.prompt && params.prompt !== applied) {
    setApplied(params.prompt);
    const p = AFTER_DARK_PROMPTS.find((x) => x.id === params.prompt && x.kind === 'poll');
    if (p && afterDarkOn) { setDark(true); applyPrompt(localized(p.text), p.type); }
  }
  function applyPrompt(text: string, t: QuestionType) {
    setTitle(text);
    const preset = TYPES.find((x) => x.key === t);
    if (preset) { setType(preset.key); setOptions(preset.preset); }
  }

  const pickType = (t: (typeof TYPES)[number]) => { setType(t.key); setOptions(t.preset); };
  const editable = type === 'multiple_choice';

  const validate = () => {
    const e: Record<string, string> = {};
    const t = title.trim();
    if (t.length < 8) e.title = 'Write at least 8 characters.';
    else if (t.length > 200) e.title = 'Keep it under 200 characters.';
    else if (PII.test(t)) e.title = 'No links, phone numbers or @handles — keep it anonymous.';
    if (description.length > 500) e.description = 'Keep it under 500 characters.';
    if (!categoryId) e.category = 'Pick a category.';
    const clean = options.map((o) => o.trim()).filter(Boolean);
    if (clean.length < 2) e.options = 'Add at least two options.';
    else if (new Set(clean.map((o) => o.toLowerCase())).size !== clean.length) e.options = 'Options must be different.';
    else if (clean.some((o) => o.length > 60)) e.options = 'Options can be 60 characters at most.';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async () => {
    if (!validate()) return;
    setBusy(true);
    try {
      const id = await api.createPoll({ title, description, categoryId: categoryId!, type, options: options.map((o) => o.trim()).filter(Boolean), expiresHours: hours, visibility, afterDark: dark });
      track('question_created', { type, visibility, after_dark: dark });
      qc.invalidateQueries({ queryKey: keys.polls });
      qc.invalidateQueries({ queryKey: keys.stats });
      setTitle(''); setDescription(''); setErrors({});
      if (visibility === 'public') toast.success(dark ? 'Sent for review. Once approved it shows in the After dark feed.' : 'Sent for review. You’ll see it go live in “Your polls”.');
      else { toast.success('Poll is live — share the link.'); router.push(`/question/${id}`); }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <T variant="display">Create</T>
      <Card onPress={() => router.push('/confessions')} accessibilityLabel="Anonymous confessions">
        <Row gap={space.md}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.accent2Soft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="chatbubble-ellipses" size={20} color={c.accent2} />
          </View>
          <View style={{ flex: 1 }}>
            <T variant="headline">Share a confession</T>
            <T variant="caption" tone="muted">Say the thing. Nobody knows it’s you.</T>
          </View>
          <Icon name="chevron-forward" size={18} color={c.textFaint} />
        </Row>
      </Card>

      <SectionHeader title={dark ? 'Ask an After-dark question' : 'Ask everyone a question'} />
      {afterDarkOn && (
        <View style={{ gap: space.sm }}>
          <T variant="caption" tone="muted">Audience</T>
          <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
            <Chip label="Everyone" icon="people-outline" active={!dark} onPress={() => setDark(false)} />
            <Chip label="After dark" icon={dark ? 'moon' : 'moon-outline'} active={dark} onPress={() => setDark(true)} />
          </Row>
        </View>
      )}
      {dark && (
        <Card style={{ gap: space.md, borderColor: NIGHT.glow }}>
          <Row style={{ justifyContent: 'space-between' }}><AfterDarkTag /><T variant="caption" tone="faint">Suggestive at most. Nothing explicit.</T></Row>
          <PromptIdeas kind="poll" onPick={(text, p) => applyPrompt(text, p.type)} />
        </Card>
      )}
      <Field label="Question" value={title} onChangeText={setTitle} placeholder="Have you ever…?" counter={200} error={errors.title} multiline />
      <Field label="Context (optional)" value={description} onChangeText={setDescription} placeholder="A little background" counter={500} error={errors.description} />

      <View style={{ gap: space.sm }}>
        <T variant="caption" tone="muted">Category</T>
        <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
          {(cats.data ?? []).map((x) => <Chip key={x.id} label={x.name} icon={x.icon as IconName} active={categoryId === x.id} onPress={() => setCategoryId(x.id)} />)}
        </Row>
        {errors.category ? <T variant="caption" tone="danger">{errors.category}</T> : null}
      </View>

      <View style={{ gap: space.sm }}>
        <T variant="caption" tone="muted">Answer type</T>
        <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
          {TYPES.map((t) => <Chip key={t.key} label={t.label} active={type === t.key} onPress={() => pickType(t)} />)}
        </Row>
      </View>

      <View style={{ gap: space.sm }}>
        <T variant="caption" tone="muted">Answer options</T>
        {options.map((o, i) => (
          <Row key={i} gap={space.sm}>
            <View style={{ flex: 1 }}>
              <Field label={`Option ${i + 1}`} value={o} editable={editable} maxLength={60}
                onChangeText={(v) => setOptions(options.map((x, j) => (j === i ? v : x)))} />
            </View>
            {editable && options.length > 2 && <Icon name="remove-circle-outline" size={24} color={c.textFaint} onPress={() => setOptions(options.filter((_, j) => j !== i))} accessibilityLabel={`Remove option ${i + 1}`} />}
          </Row>
        ))}
        {editable && options.length < 6 && <Button kind="ghost" small full={false} icon="add" label="Add option" onPress={() => setOptions([...options, ''])} />}
        {errors.options ? <T variant="caption" tone="danger">{errors.options}</T> : null}
      </View>

      <View style={{ gap: space.sm }}>
        <T variant="caption" tone="muted">Open for</T>
        <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>{DURATIONS.map((d) => <Chip key={d.h} label={d.label} active={hours === d.h} onPress={() => setHours(d.h)} />)}</Row>
      </View>

      <View style={{ gap: space.sm }}>
        <T variant="caption" tone="muted">Visibility</T>
        <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>{VIS.map((v) => <Chip key={v.key} label={dark && v.key === 'public' ? 'After dark feed' : v.label} icon={dark && v.key === 'public' ? 'moon-outline' : v.icon} active={visibility === v.key} onPress={() => setVisibility(v.key)} />)}</Row>
        <T variant="caption" tone="faint">{(dark && DARK_NOTE[visibility]) || VIS.find((v) => v.key === visibility)?.note} Private group polls arrive with Groups.</T>
      </View>

      <Button label={visibility === 'public' ? 'Submit for review' : 'Publish poll'} icon="send" loading={busy} onPress={submit} />

      <SectionHeader title="Your polls" />
      {(polls.data?.length ?? 0) === 0 ? (
        <EmptyState icon="create-outline" title="No polls yet" body="Your polls show up here. Nobody else can see that you made them." />
      ) : polls.data!.map((p) => (
        <Card key={p.id} onPress={p.status === 'published' ? () => router.push(`/question/${p.id}`) : undefined} style={{ gap: space.sm }}>
          <T variant="bodyStrong">{p.title}</T>
          <Row style={{ justifyContent: 'space-between' }}>
            <Row gap={space.xs}>
              <Pill label={p.status.replace('_', ' ')} tone={p.status === 'published' ? 'success' : p.status === 'rejected' ? 'accent2' : 'muted'} />
              {p.after_dark ? <AfterDarkTag /> : null}
            </Row>
            <T variant="caption" tone="faint">{p.total} answers · {timeAgo(p.created_at)}</T>
          </Row>
        </Card>
      ))}
    </Screen>
  );
}
