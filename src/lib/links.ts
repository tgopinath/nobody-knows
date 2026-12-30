import * as Linking from 'expo-linking';
import { env } from './env';

/** Public link where people can send you anonymous questions. */
export function askLink(id: string) {
  if (env.shareBaseUrl) return `${env.shareBaseUrl.replace(/\/$/, '')}/ask/${id}`;
  return Linking.createURL(`/ask/${id}`);
}

/** Public link to a question. Uses the web domain when configured, else the app scheme. */
export function questionLink(id: string) {
  if (env.shareBaseUrl) return `${env.shareBaseUrl.replace(/\/$/, '')}/question/${id}`;
  return Linking.createURL(`/question/${id}`);
}

/** Public link to someone's profile. */
export function profileLink(handle: string) {
  if (env.shareBaseUrl) return `${env.shareBaseUrl.replace(/\/$/, '')}/u/${handle}`;
  return Linking.createURL(`/u/${handle}`);
}
