// Maps server error codes (raised in SQL) to human copy.
const messages: Record<string, string> = {
  not_authenticated: 'Your session ended. Please sign in again.',
  age_not_confirmed: 'Please finish setting up your account first.',
  age_requirement_not_met: 'Nobody Knows is for people aged 18 and over.',
  account_suspended: 'This account is suspended. Contact support if you think this is a mistake.',
  already_answered: 'You already answered this one — answers are locked.',
  invalid_option: 'That answer isn’t one of the options.',
  question_closed: 'This question is no longer open.',
  question_expired: 'This question has closed.',
  question_not_found: 'We couldn’t find that question.',
  premium_required: 'This one is part of Premium.',
  answer_required: 'Answer first to unlock the results.',
  rate_limited: 'Slow down a little — try again in a minute.',
  contains_personal_info: 'Remove names, numbers, emails, links or @handles — keep it anonymous.',
  invalid_length: 'That’s too short or too long.',
  poll_limit_reached: 'You’ve hit today’s poll limit. Try again tomorrow.',
  invalid_title: 'Questions need 8–200 characters.',
  invalid_options: 'Add at least two answer options.',
  duplicate_options: 'Each answer option must be different.',
  invalid_nickname: 'Nicknames are 2–24 letters, numbers, spaces, dots or dashes.',
  not_group_member: 'You’re not in that group.',
  invalid_code: 'That code doesn’t match any group.',
  group_full: 'That group is full.',
  group_limit_reached: 'You’ve reached the number of groups you can own.',
};

export function errorMessage(e: unknown): string {
  const raw = (e as { message?: string })?.message ?? String(e ?? '');
  for (const key of Object.keys(messages)) if (raw.includes(key)) return messages[key];
  if (/network|fetch|Failed to fetch/i.test(raw)) return 'You seem to be offline. Check your connection and try again.';
  return 'Something went wrong. Please try again.';
}

export function errorCode(e: unknown): string | null {
  const raw = (e as { message?: string })?.message ?? '';
  return Object.keys(messages).find((k) => raw.includes(k)) ?? null;
}
