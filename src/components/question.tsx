import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, useAnimatedStyle, useSharedValue, withDelay, withTiming, Easing } from 'react-native-reanimated';
import { errorCode, errorMessage } from '../lib/errors';
import { useOutbox } from '../lib/outbox';
import { buildInsight, compactCount, roundTo100 } from '../lib/insight';
import { useResults, useSubmitAnswer } from '../lib/queries';
import type { QuestionCard, QuestionResults, ResultOption } from '../lib/types';
import { useTheme } from '../theme/ThemeProvider';
import { motion, radius, space, TOUCH_MIN } from '../theme/tokens';
import { ShareButton } from './share';
import { CardSkeleton, ErrorState, toast } from './states';
import { AfterDarkTag } from './after-dark';
import { Button, Card, haptic, Icon, Pill, Row, T, type IconName } from './ui';

export function CategoryLabel({ q }: { q: Pick<QuestionCard, 'category_icon' | 'category_name'> & { after_dark?: boolean } }) {
  const { c } = useTheme();
  return (
    <Row gap={6} style={{ flexWrap: 'wrap' }}>
      <Icon name={q.category_icon as IconName} size={14} color={c.accent} />
      <T variant="micro" tone="accent">{q.category_name}</T>
      {q.after_dark ? <AfterDarkTag /> : null}
    </Row>
  );
}

function AnswerOption({ label, selected, disabled, onPress }: { label: string; selected: boolean; disabled: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => { haptic.tap(); onPress(); }}
      style={({ pressed }) => [styles.option, {
        borderColor: selected ? c.accent : c.border,
        backgroundColor: selected ? c.accentSoft : pressed ? c.cardPressed : c.bgElevated,
      }]}
    >
      <View style={[styles.radio, { borderColor: selected ? c.accent : c.textFaint }]}>
        {selected && <View style={[styles.radioDot, { backgroundColor: c.accent }]} />}
      </View>
      <T variant="bodyStrong" style={{ flex: 1 }}>{label}</T>
    </Pressable>
  );
}

function ResultBar({ option, pct, mine, index }: { option: ResultOption; pct: number; mine: boolean; index: number }) {
  const { c } = useTheme();
  const w = useSharedValue(0);
  useEffect(() => {
    w.value = withDelay(index * 120, withTiming(pct, { duration: motion.reveal, easing: Easing.out(Easing.cubic) }));
  }, [pct, index, w]);
  const fill = useAnimatedStyle(() => ({ width: `${w.value}%` }));
  return (
    <View accessibilityLabel={`${option.label}: ${pct} percent${mine ? ', your answer' : ''}`}
      style={[styles.bar, { borderColor: mine ? c.accent : c.border, backgroundColor: c.bgElevated }]}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.barFill, { backgroundColor: mine ? c.accentSoft : c.cardPressed }, fill]} />
      <Row style={{ flex: 1, paddingHorizontal: space.lg, justifyContent: 'space-between' }}>
        <Row gap={space.sm} style={{ flex: 1 }}>
          <T variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>{option.label}</T>
          {mine && <Pill label="You" tone="accent" />}
        </Row>
        <T variant="headline" style={{ color: mine ? c.accent : c.text }}>{pct}%</T>
      </Row>
    </View>
  );
}

export function ResultsView({ results, question, compact }: { results: QuestionResults; question: QuestionCard; compact?: boolean }) {
  const { c } = useTheme();
  const insight = buildInsight(results);
  const pcts = results.suppressed ? [] : roundTo100(results.options.map((o) => o.votes ?? 0));
  const mine = results.options.findIndex((o) => o.id === results.my_option);

  return (
    <Animated.View entering={FadeIn.duration(motion.base)} style={{ gap: space.md }}>
      <View style={{ gap: space.xs }}>
        {!results.suppressed && mine >= 0 && (
          <Animated.View entering={FadeInDown.delay(200)}>
            <T variant="percent" style={{ color: c.accent }}>{pcts[mine]}%</T>
          </Animated.View>
        )}
        <T variant="title">{insight.headline}</T>
        <T tone="muted">{insight.detail}</T>
      </View>

      {results.suppressed ? (
        <View style={{ gap: space.sm }}>
          <View style={[styles.progressTrack, { backgroundColor: c.bgElevated }]}>
            <View style={[styles.progressFill, { backgroundColor: c.accent, width: `${Math.min(100, (results.total / results.threshold) * 100)}%` }]} />
          </View>
          <Row style={{ justifyContent: 'space-between' }}>
            <T variant="caption" tone="faint">{results.total} of {results.threshold} answers</T>
            <Row gap={4}><Icon name="shield-checkmark" size={14} color={c.success} /><T variant="caption" tone="success">Privacy threshold</T></Row>
          </Row>
          <T variant="caption" tone="muted">You answered “{results.options[mine]?.label}”. Share it to get there faster.</T>
        </View>
      ) : (
        <View style={{ gap: space.sm }}>
          {results.options.map((o, i) => <ResultBar key={o.id} option={o} pct={pcts[i]} mine={i === mine} index={i} />)}
          <Row style={{ justifyContent: 'space-between' }}>
            <T variant="caption" tone="faint">{compactCount(results.total)} anonymous answers</T>
            <Row gap={4}><Icon name="lock-closed" size={12} color={c.textFaint} /><T variant="caption" tone="faint">No one sees who answered what</T></Row>
          </Row>
        </View>
      )}

      {!compact && (
        <View style={{ gap: space.sm }}>
          <ShareButton question={question} results={results} />
          <Row gap={space.sm}>
            <Button kind="secondary" label="Related" icon="git-branch-outline" style={{ flex: 1 }}
              onPress={() => router.push({ pathname: '/explore', params: { category: question.category_id } })} />
            <Button kind="secondary" label="Next question" icon="arrow-forward" style={{ flex: 1 }}
              onPress={() => router.push({ pathname: '/explore', params: { sort: 'trending' } })} />
          </Row>
        </View>
      )}
    </Animated.View>
  );
}

/** The whole core loop in one card: QUESTION → HONEST ANSWER → UNEXPECTED RESULT → SHARE. */
export function QuestionExperience({ question, hero, compactResults }: { question: QuestionCard; hero?: boolean; compactResults?: boolean }) {
  const { c } = useTheme();
  const [choice, setChoice] = useState<string | null>(null);
  const submit = useSubmitAnswer(question);
  const results = useResults(question);
  const expired = !!question.expires_at && new Date(question.expires_at) <= new Date();

  const onSubmit = () => {
    if (!choice) return;
    submit.mutate(choice, {
      onSuccess: () => haptic.success(),
      onError: (e) => (errorCode(e) === 'saved_offline' ? toast.info(errorMessage(e)) : toast.error(errorMessage(e))),
    });
  };
  const queued = useOutbox((s) => s.items.find((x) => x.qid === question.id));

  const answered = question.has_answered || submit.isSuccess;
  const data = submit.data ?? results.data;

  return (
    <Card style={[{ gap: space.lg, padding: space.xl }, hero && { borderColor: c.accent, borderWidth: 1.5 }]}>
      <Row style={{ justifyContent: 'space-between' }}>
        <CategoryLabel q={question} />
        <T variant="caption" tone="faint">#{question.number}</T>
      </Row>
      <T variant="question" accessibilityRole="header">{question.title}</T>
      {question.description ? <T tone="muted">{question.description}</T> : null}

      {!answered && queued ? (
        <View style={{ gap: space.sm }}>
          <Row gap={space.sm}><Icon name="cloud-offline-outline" size={18} color={c.accent} /><T variant="headline">Saved on this phone</T></Row>
          <T tone="muted">You picked “{question.answer_options.find((o) => o.id === queued.option)?.label}”. It’ll be sent the next time you’re online, then the results unlock.</T>
        </View>
      ) : !answered ? (
        <>
          <View accessibilityRole="radiogroup" style={{ gap: space.sm }}>
            {question.answer_options.map((o) => (
              <AnswerOption key={o.id} label={o.label} selected={choice === o.id} disabled={submit.isPending || expired} onPress={() => setChoice(o.id)} />
            ))}
          </View>
          <Row style={{ justifyContent: 'space-between' }}>
            <Row gap={4}><Icon name="people-outline" size={14} color={c.textFaint} />
              <T variant="caption" tone="faint">{question.total > 0 ? `${compactCount(question.total)} answered` : 'Be one of the first'}</T></Row>
            <Row gap={4}><Icon name="eye-off-outline" size={14} color={c.textFaint} /><T variant="caption" tone="faint">Anonymous</T></Row>
          </Row>
          {question.is_premium ? <Pill label="Premium" icon="diamond" tone="accent2" /> : null}
          <Button label={expired ? 'This question has closed' : 'Lock in my answer'} icon="lock-closed" disabled={!choice || expired} loading={submit.isPending} onPress={onSubmit} />
        </>
      ) : data ? (
        <ResultsView results={data} question={question} compact={compactResults} />
      ) : results.isError ? (
        <ErrorState message={errorMessage(results.error)} onRetry={() => results.refetch()} />
      ) : (
        <CardSkeleton lines={2} />
      )}
    </Card>
  );
}

export function MiniQuestionCard({ q, width }: { q: QuestionCard; width?: number }) {
  const { c } = useTheme();
  return (
    <Card onPress={() => router.push(`/question/${q.id}`)} accessibilityLabel={q.title}
      style={[{ gap: space.md, justifyContent: 'space-between' }, width ? { width, minHeight: 170 } : null]}>
      <View style={{ gap: space.sm }}>
        <CategoryLabel q={q} />
        <T variant="headline" numberOfLines={4}>{q.title}</T>
      </View>
      <Row style={{ justifyContent: 'space-between' }}>
        <T variant="caption" tone="faint">{q.total > 0 ? `${compactCount(q.total)} ${q.total === 1 ? 'answer' : 'answers'}` : 'New'}</T>
        {q.has_answered
          ? <Pill label="Answered" icon="checkmark" tone="success" />
          : <Row gap={4}><T variant="caption" tone="accent">Answer</T><Icon name="arrow-forward" size={14} color={c.accent} /></Row>}
      </Row>
    </Card>
  );
}

const styles = StyleSheet.create({
  option: { minHeight: TOUCH_MIN + 8, borderRadius: radius.lg, borderWidth: 1.5, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  bar: { height: 56, borderRadius: radius.lg, borderWidth: 1.5, overflow: 'hidden', flexDirection: 'row' },
  barFill: { right: undefined, borderRadius: 0 },
  progressTrack: { height: 8, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 4 },
});
