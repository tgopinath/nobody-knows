/**
 * Offline answers. If you lock in an answer with no connection, it is kept on
 * this phone and sent the next time the app is online. Results still need the
 * server (nobody's tallies are stored on the phone), so they appear once it's sent.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { api } from './api';
import { errorCode } from './errors';

const KEY = 'nk-outbox';
export type QueuedAnswer = { qid: string; option: string; at: number };

export const useOutbox = create<{ items: QueuedAnswer[]; set: (items: QueuedAnswer[]) => void }>((set) => ({
  items: [],
  set: (items) => set({ items }),
}));

async function read(): Promise<QueuedAnswer[]> {
  try { return JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]') as QueuedAnswer[]; } catch { return []; }
}
async function write(items: QueuedAnswer[]) {
  useOutbox.getState().set(items);
  await AsyncStorage.setItem(KEY, JSON.stringify(items)).catch(() => {});
}

export const loadOutbox = async () => useOutbox.getState().set(await read());

/** Firestore says "unavailable"/"client is offline" when it can't reach the server. */
export function isOfflineError(e: unknown) {
  const raw = `${(e as { code?: string })?.code ?? ''} ${(e as { message?: string })?.message ?? String(e ?? '')}`;
  return /unavailable|offline|network|Failed to fetch/i.test(raw);
}

export async function queueAnswer(qid: string, option: string) {
  const items = (await read()).filter((x) => x.qid !== qid);
  await write([...items, { qid, option, at: Date.now() }].slice(-50));
}

export const queuedOption = (qid: string) => useOutbox.getState().items.find((x) => x.qid === qid)?.option ?? null;

let flushing = false;
/** Sends what it can. Returns how many answers went through. */
export async function flushOutbox(): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    let items = await read();
    for (const item of [...items]) {
      try {
        await api.submitAnswer(item.qid, item.option);
        sent++;
      } catch (e) {
        if (isOfflineError(e)) break; // still offline: keep the rest for later
        // already answered, closed or removed: nothing more to do with it
        if (!errorCode(e) && !/permission/i.test(String(e))) break;
      }
      items = items.filter((x) => x.qid !== item.qid);
      await write(items);
    }
  } finally {
    flushing = false;
  }
  return sent;
}
