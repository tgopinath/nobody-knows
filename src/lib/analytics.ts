// Privacy-first analytics: a random install id (never the account id), no
// answer contents, no free text. Disabled entirely when no PostHog key is set.
import { Platform } from 'react-native';
import { env } from './env';
import { usePrefs } from '../stores/prefs';

export type AnalyticsEvent =
  | 'app_opened' | 'onboarding_completed' | 'signup_completed' | 'question_viewed' | 'answer_submitted'
  | 'result_viewed' | 'result_shared' | 'question_created' | 'confession_submitted' | 'group_created'
  | 'invite_link_opened' | 'premium_viewed' | 'subscription_started'
  | 'inbox_created' | 'inbox_link_shared' | 'inbox_question_sent' | 'inbox_reply_shared' | 'age_gate_blocked'
  | 'profile_saved' | 'followed' | 'chat_message_sent' | 'private_reply_sent' | 'after_dark_on' | 'after_dark_off';

type Props = Record<string, string | number | boolean | null | undefined>;

export function track(event: AnalyticsEvent, props: Props = {}) {
  if (!env.posthogKey) {
    if (__DEV__) console.log('[analytics]', event, props);
    return;
  }
  fetch(`${env.posthogHost}/capture/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: env.posthogKey,
      event,
      distinct_id: usePrefs.getState().analyticsId,
      properties: { ...props, platform: Platform.OS, $process_person_profile: false },
    }),
  }).catch(() => {});
}
