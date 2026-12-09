// Daily questions roll over at local midnight in the app's configured zone (Asia/Kolkata, UTC+5:30).
const DAILY_OFFSET_MIN = 330;

export function msUntilNextDaily(now = Date.now()) {
  const shifted = now + DAILY_OFFSET_MIN * 60_000;
  const nextMidnight = Math.floor(shifted / 86_400_000 + 1) * 86_400_000;
  return nextMidnight - shifted;
}

export function formatCountdown(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function timeAgo(iso: string, now = Date.now()) {
  const d = Math.max(0, now - new Date(iso).getTime()) / 1000;
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  if (d < 86400 * 7) return `${Math.floor(d / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
