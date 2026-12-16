/** Nobody Knows is 18+. The birth date is only used on the device to check this; it is never stored or sent. */
export const MIN_AGE = 18;
export const AGE_LOCK_KEY = 'nk-age-lock';
/** After an under-18 answer, the age screen stays locked on this device for this long. */
export const AGE_LOCK_MS = 24 * 60 * 60_000;

/** Whole years between a birth date and `now`; null when the date is not a real, past calendar date. */
export function ageOn(day: number, month: number, year: number, now = new Date()): number | null {
  if (![day, month, year].every(Number.isInteger)) return null;
  if (year < 1900 || month < 1 || month > 12 || day < 1) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null; // e.g. 31 Feb
  if (d.getTime() > now.getTime()) return null;
  let age = now.getUTCFullYear() - year;
  const m = now.getUTCMonth() + 1, dd = now.getUTCDate();
  if (m < month || (m === month && dd < day)) age--;
  return age;
}

export type AgeCheck = 'ok' | 'under' | 'invalid';

export function checkAge(day: string, month: string, year: string, now = new Date()): AgeCheck {
  const n = (s: string) => (/^\d{1,4}$/.test(s.trim()) ? Number(s.trim()) : NaN);
  const age = ageOn(n(day), n(month), n(year), now);
  if (age === null) return 'invalid';
  return age >= MIN_AGE ? 'ok' : 'under';
}

export function lockActive(lockedAt: string | null, now = Date.now()): boolean {
  const t = Number(lockedAt);
  return Number.isFinite(t) && t > 0 && now - t < AGE_LOCK_MS;
}
