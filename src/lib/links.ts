import * as Linking from 'expo-linking';
import { env } from './env';

/** Public link to a question. Uses the web domain when configured, else the app scheme. */
export function questionLink(id: string) {
  if (env.shareBaseUrl) return `${env.shareBaseUrl.replace(/\/$/, '')}/question/${id}`;
  return Linking.createURL(`/question/${id}`);
}
