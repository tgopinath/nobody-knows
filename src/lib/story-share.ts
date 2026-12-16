import * as Sharing from 'expo-sharing';
import type React from 'react';
import { Platform, type View } from 'react-native';
import { captureRef } from 'react-native-view-shot';

/**
 * Share a 9:16 story card (1080×1920 PNG) through the system share sheet, so it can be
 * posted as an Instagram or Snapchat story (both apps show up as share targets).
 *
 * Not used on purpose: Instagram's direct "add to story" hook needs a Facebook App ID
 * (source_application), and Snapchat's Creative Kit needs a Snap Kit client ID plus its
 * native SDK. Neither is configured, so we go through the share sheet instead.
 */
export type StoryResult = 'shared' | 'downloaded';

export const STORY_SIZE = { width: 1080, height: 1920 } as const;

export function storyFileName(kind: string, now = Date.now()) {
  return `nobody-knows-${kind.replace(/[^a-z0-9-]/gi, '').toLowerCase() || 'story'}-${now}.png`;
}

/** data:image/png;base64,... → Blob (web only). */
export function dataUriToBytes(uri: string): { mime: string; bytes: Uint8Array } {
  const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(uri);
  if (!m) throw new Error('bad_data_uri');
  const raw = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return { mime: m[1], bytes };
}

export async function shareStoryImage(ref: React.RefObject<React.ComponentRef<typeof View> | null>, kind: string, text?: string): Promise<StoryResult> {
  const target = ref as unknown as Parameters<typeof captureRef>[0];
  if (Platform.OS !== 'web') {
    const uri = await captureRef(target, { format: 'png', quality: 1, ...STORY_SIZE, result: 'tmpfile' });
    if (!(await Sharing.isAvailableAsync())) throw new Error('sharing_unavailable');
    await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share to your Instagram or Snapchat story', UTI: 'public.png' });
    return 'shared';
  }
  // Web (mobile browsers): Web Share with a file opens the phone's share sheet, where
  // Instagram and Snapchat accept images. Desktop browsers get a download instead.
  const uri = await captureRef(target, { format: 'png', quality: 1, ...STORY_SIZE, result: 'data-uri' });
  const { mime, bytes } = dataUriToBytes(uri);
  const name = storyFileName(kind);
  const file = new File([bytes as BlobPart], name, { type: mime });
  const nav = globalThis.navigator as Navigator | undefined;
  if (nav?.canShare?.({ files: [file] })) {
    await nav.share({ files: [file], ...(text ? { text } : {}) });
    return 'shared';
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return 'downloaded';
}
