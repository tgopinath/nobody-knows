import * as Clipboard from 'expo-clipboard';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useRef, useState } from 'react';
import { Platform, Share, StyleSheet, View } from 'react-native';
import { track } from '../lib/analytics';
import { api } from '../lib/api';
import { roundTo100 } from '../lib/insight';
import { questionLink } from '../lib/links';
import { shareStoryImage } from '../lib/story-share';
import type { QuestionCard, QuestionResults } from '../lib/types';
import { font, space } from '../theme/tokens';
import { LogoMark } from './brand';
import { Sheet, toast } from './states';
import { Button, Row, T } from './ui';

export function shareText(question: QuestionCard, results?: QuestionResults | null) {
  const link = questionLink(question.id);
  if (results && !results.suppressed) {
    const pcts = roundTo100(results.options.map((o) => o.votes ?? 0));
    const top = pcts.indexOf(Math.max(...pcts));
    return `${pcts[top]}% of people said “${results.options[top].label}” to: ${question.title}\nWould you? Answer anonymously 👀 ${link}`;
  }
  return `I answered this anonymously. Now it’s your turn 👀\n“${question.title}”\n${link}`;
}

/** 9:16 story card. Rendered at 270×480 and captured at 1080×1920. */
function StoryCard({ question, results }: { question: QuestionCard; results?: QuestionResults | null }) {
  const show = results && !results.suppressed;
  const pcts = show ? roundTo100(results!.options.map((o) => o.votes ?? 0)) : [];
  const top = show ? pcts.indexOf(Math.max(...pcts)) : -1;
  return (
    <LinearGradient colors={['#1B1430', '#0D0D12', '#2A1222']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.story}>
      <Row gap={8}>
        <LogoMark size={22} />
        <T style={{ fontFamily: font.black, fontSize: 13, color: '#fff' }}>Nobody Knows</T>
      </Row>
      <View style={{ gap: 14 }}>
        {show ? (
          <>
            <T style={{ fontFamily: font.black, fontSize: 64, lineHeight: 66, color: '#9B7CFF', letterSpacing: -2 }}>{pcts[top]}%</T>
            <T style={{ fontFamily: font.semibold, fontSize: 14, color: '#FF79A8' }}>said “{results!.options[top].label}”</T>
          </>
        ) : (
          <T style={{ fontFamily: font.semibold, fontSize: 14, color: '#FF79A8' }}>I answered this anonymously.</T>
        )}
        <T style={{ fontFamily: font.bold, fontSize: 22, lineHeight: 28, color: '#fff', letterSpacing: -0.4 }}>{question.title}</T>
        {show && results!.options.map((o, i) => (
          <View key={o.id} style={styles.storyBar}>
            <View style={[styles.storyFill, { width: `${pcts[i]}%`, backgroundColor: i === top ? 'rgba(155,124,255,0.45)' : 'rgba(255,255,255,0.10)' }]} />
            <T style={{ fontFamily: font.semibold, fontSize: 12, color: '#fff', flex: 1 }} numberOfLines={1}>{o.label}</T>
            <T style={{ fontFamily: font.bold, fontSize: 12, color: '#fff' }}>{pcts[i]}%</T>
          </View>
        ))}
      </View>
      <View style={{ gap: 4 }}>
        <T style={{ fontFamily: font.black, fontSize: 18, color: '#fff' }}>Would you?</T>
        <T style={{ fontFamily: font.medium, fontSize: 11, color: '#A4A4B5' }}>Answer anonymously · Be honest. Stay anonymous.</T>
      </View>
    </LinearGradient>
  );
}

export function ShareButton({ question, results }: { question: QuestionCard; results?: QuestionResults | null }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const cardRef = useRef<React.ComponentRef<typeof View>>(null);
  const done = (channel: string) => {
    track('result_shared', { channel, suppressed: !!results?.suppressed });
    api.recordShare(question.id, channel).catch(() => {});
  };

  const shareImage = async () => {
    setBusy(true);
    try {
      await Clipboard.setStringAsync(questionLink(question.id)); // for a link sticker
      const r = await shareStoryImage(cardRef, 'result');
      toast.success(r === 'downloaded' ? 'Image saved and link copied. Post it to your story from your phone.' : 'Link copied — add it as a link sticker.');
      done(r === 'downloaded' ? 'story_download' : 'story_image');
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') await shareLink(); // dismissed share sheet: do nothing
    } finally {
      setBusy(false);
    }
  };

  const shareLink = async () => {
    const message = shareText(question, results);
    try {
      if (Platform.OS === 'web') {
        const nav = globalThis.navigator as Navigator | undefined;
        if (nav?.share) await nav.share({ text: message });
        else { await Clipboard.setStringAsync(message); toast.success('Copied — paste it anywhere.'); }
      } else {
        await Share.share({ message });
      }
      done('link');
    } catch { /* user dismissed */ }
  };

  const copy = async () => {
    await Clipboard.setStringAsync(questionLink(question.id));
    toast.success('Link copied');
    done('copy');
  };

  return (
    <>
      <Button label="Share result" icon="share-social" onPress={() => setOpen(true)} />
      <Sheet visible={open} onClose={() => setOpen(false)} title="Challenge your friends">
        <View style={{ alignItems: 'center', marginBottom: space.lg }}>
          <View ref={cardRef} collapsable={false}><StoryCard question={question} results={results} /></View>
        </View>
        <View style={{ gap: space.sm }}>
          <Button label="Share to Instagram or Snapchat story" icon="logo-instagram" loading={busy} onPress={shareImage} />
          <Row gap={space.sm}>
            <Button kind="secondary" label="Send to a friend" icon="paper-plane-outline" style={{ flex: 1 }} onPress={shareLink} />
            <Button kind="secondary" label="Copy link" icon="link-outline" style={{ flex: 1 }} onPress={copy} />
          </Row>
          <T variant="caption" tone="faint" style={{ textAlign: 'center' }}>Friends answer anonymously. You’ll never see whether they answered or what they chose.</T>
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  story: { width: 270, height: 480, borderRadius: 18, padding: 22, justifyContent: 'space-between', overflow: 'hidden' },
  storyBar: { height: 30, borderRadius: 8, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.06)', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, gap: 6 },
  storyFill: { position: 'absolute', left: 0, top: 0, bottom: 0 },
});
