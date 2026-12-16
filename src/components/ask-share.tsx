import * as Clipboard from 'expo-clipboard';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useRef, useState } from 'react';
import { Platform, Share, StyleSheet, View } from 'react-native';
import { track } from '../lib/analytics';
import { askLink } from '../lib/links';
import { shareStoryImage } from '../lib/story-share';
import { font, space } from '../theme/tokens';
import { LogoMark } from './brand';
import { Sheet, toast } from './states';
import { Button, Field, T } from './ui';

/** 9:16 story card for an anonymous question and your reply. Captured at 1080×1920. */
function AskCard({ question, reply }: { question: string; reply: string }) {
  return (
    <LinearGradient colors={['#1B1430', '#0D0D12', '#2A1222']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.story}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <LogoMark size={22} />
        <T style={{ fontFamily: font.black, fontSize: 13, color: '#fff' }}>Nobody Knows</T>
      </View>
      <View style={{ gap: 14 }}>
        <View style={styles.bubble}>
          <T style={{ fontFamily: font.semibold, fontSize: 11, color: '#FF79A8', marginBottom: 6 }}>Someone asked, anonymously</T>
          <T style={{ fontFamily: font.bold, fontSize: 19, lineHeight: 25, color: '#fff' }}>{question}</T>
        </View>
        {reply ? <T style={{ fontFamily: font.semibold, fontSize: 16, lineHeight: 22, color: '#E8E1FF' }}>{reply}</T> : null}
      </View>
      <View style={{ gap: 4 }}>
        <T style={{ fontFamily: font.black, fontSize: 18, color: '#fff' }}>Ask me anything</T>
        <T style={{ fontFamily: font.medium, fontSize: 11, color: '#A4A4B5' }}>Tap the link · I’ll never know it was you</T>
      </View>
    </LinearGradient>
  );
}

export function ReplySheet({ visible, onClose, question, inboxId, onShared }: {
  visible: boolean; onClose: () => void; question: string; inboxId: string; onShared: () => void;
}) {
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const cardRef = useRef<React.ComponentRef<typeof View>>(null);
  const link = askLink(inboxId);
  const text = `Someone asked me: “${question}”${reply.trim() ? `\nMy answer: ${reply.trim()}` : ''}\nAsk me anything, anonymously 👀 ${link}`;

  const finish = (channel: string) => { track('inbox_reply_shared', { channel }); onShared(); onClose(); };

  const shareImage = async () => {
    setBusy(true);
    try {
      await Clipboard.setStringAsync(link); // paste it as a link sticker on your story
      const r = await shareStoryImage(cardRef, 'answer');
      toast.success(r === 'downloaded' ? 'Image saved and link copied. Post it to your story from your phone.' : 'Link copied — add it as a link sticker.');
      finish(r === 'downloaded' ? 'story_download' : 'story_image');
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') await shareText(); // dismissed share sheet: do nothing
    } finally { setBusy(false); }
  };

  const shareText = async () => {
    try {
      if (Platform.OS === 'web') {
        const nav = globalThis.navigator as Navigator | undefined;
        if (nav?.share) await nav.share({ text });
        else { await Clipboard.setStringAsync(text); toast.success('Copied — paste it anywhere.'); }
      } else {
        await Share.share({ message: text });
      }
      finish('text');
    } catch { /* dismissed */ }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Reply and share">
      <View style={{ gap: space.md }}>
        <View style={{ alignItems: 'center' }}>
          <View ref={cardRef} collapsable={false}><AskCard question={question} reply={reply.trim()} /></View>
        </View>
        <Field label="Your answer" value={reply} onChangeText={setReply} multiline counter={200} maxLength={200} placeholder="Keep it short" />
        <Button label="Share to Instagram or Snapchat story" icon="logo-instagram" loading={busy} onPress={shareImage} />
        <Button kind="secondary" label="Share as text" icon="paper-plane-outline" onPress={shareText} />
        <T variant="caption" tone="faint" style={{ textAlign: 'center' }}>Pick Instagram or Snapchat in the share sheet and post it as a story. Your link is copied, so you can add it as a link sticker. Only the question and your answer are shared. Nobody, including you, knows who sent it.</T>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  story: { width: 216, height: 384, borderRadius: 16, padding: 18, justifyContent: 'space-between', overflow: 'hidden' },
  bubble: { borderRadius: 14, padding: 14, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
});
