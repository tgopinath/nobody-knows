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
  vote_rejected: 'That vote didn\u2019t go through. Check your connection and try again.',
  poll_rejected: 'That poll couldn\u2019t be saved. Check the question and options and try again.',
  confession_rejected: 'That confession couldn\u2019t be posted. Remove any personal details and try again.',
  requires_recent_login: 'For your safety, sign out and sign in again, then delete your account.',
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/wrong-password': 'Wrong email or password.',
  'auth/user-not-found': 'No account with that email yet — tap Create account.',
  'auth/email-already-in-use': 'That email already has an account. Sign in instead.',
  'auth/credential-already-in-use': 'That email already has an account. Sign out and sign in with it instead.',
  'auth/weak-password': 'Use at least 8 characters for your password.',
  'auth/too-many-requests': 'Too many attempts. Wait a minute and try again.',
  'auth/operation-not-allowed': 'This sign-in method isn\u2019t switched on yet.',
  'permission-denied': 'That action isn\u2019t allowed.',
  unavailable: 'You seem to be offline. Check your connection and try again.',
  inbox_unavailable: 'Anonymous links aren\u2019t switched on yet. Try again after the next update.',
  inbox_link_limit: 'You\u2019ve made three new links today. Try again tomorrow.',
  inbox_sender_limit: 'That\u2019s enough questions for today. Try again tomorrow.',
  inbox_closed: 'This link isn\u2019t taking questions right now.',
  message_rejected: 'That question couldn\u2019t be sent. The link may be closed, or the owner may have blocked messages from you.',
  saved_offline: 'You\u2019re offline. Your answer is saved on this phone and will be sent when you\u2019re back online.',
  social_unavailable: 'Profiles and chats aren\u2019t switched on yet. Try again after the next update.',
  handle_taken: 'That username is taken. Try another one.',
  invalid_profile: 'Check your username and display name.',
  profile_rejected: 'Your profile couldn\u2019t be saved. Remove any personal details and try again.',
  follow_rejected: 'You can\u2019t follow this person.',
  chat_rejected: 'You can only message people who follow you back, and who haven\u2019t blocked you.',
  post_rejected: 'Only live polls you made can go on your profile.',
  thread_rejected: 'That message couldn\u2019t be sent. The chat may be closed or blocked.',
  thread_closed: 'This private chat was closed.',
  after_dark_off: 'Turn on After dark in Preferences first.',
  after_dark_unavailable: 'After dark isn\u2019t switched on yet. Try again after the next update.',
  group_limit_reached: 'You’ve reached the number of groups you can own.',
};

export function errorMessage(e: unknown): string {
  const raw = `${(e as { code?: string })?.code ?? ''} ${(e as { message?: string })?.message ?? String(e ?? '')}`;
  for (const key of Object.keys(messages)) if (raw.includes(key)) return messages[key];
  if (/network|fetch|Failed to fetch/i.test(raw)) return 'You seem to be offline. Check your connection and try again.';
  return 'Something went wrong. Please try again.';
}

export function errorCode(e: unknown): string | null {
  const raw = (e as { message?: string })?.message ?? '';
  return Object.keys(messages).find((k) => raw.includes(k)) ?? null;
}
