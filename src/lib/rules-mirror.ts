// Client copies of checks the Firestore rules enforce, so users get a friendly
// message instead of a permission error. The rules remain the authority.
export const PII_RE = /([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|https?:\/\/|www\.|(^|\s)@[a-z0-9_.]{3,}|\+?[0-9][0-9 ().-]{8,}[0-9])/is;
const RISKY_WORDS = /\b(kill|murder|shoot|stab|bomb|rape|suicide|die|slut|whore)\b/is;
const NAMED_PERSON = /\b(my|our) (boss|manager|teacher|friend|ex|neighbou?r|colleague) [A-Z][a-z]{2,}/s;

export const hasPII = (s: string) => PII_RE.test(s);
export const isRisky = (s: string) => RISKY_WORDS.test(s) || NAMED_PERSON.test(s);

/** Day index in IST (UTC+5:30) — must match nkToday() in the rules. */
export const istDay = (ms = Date.now()) => Math.floor((ms + 19_800_000) / 86_400_000);
export const istDate = (ms = Date.now()) => new Date(ms + 19_800_000).toISOString().slice(0, 10);
