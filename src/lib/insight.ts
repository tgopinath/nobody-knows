import type { QuestionResults } from './types';

/** Turns real aggregate results into the headline people screenshot. Never invents numbers. */
export function buildInsight(r: QuestionResults): { headline: string; detail: string } {
  if (r.suppressed) {
    const left = Math.max(r.threshold - r.total, 0);
    return {
      headline: 'Your answer is in.',
      detail: `Results unlock at ${r.threshold} answers to protect everyone’s privacy — ${left} to go.`,
    };
  }
  const opts = r.options.filter((o) => typeof o.pct === 'number');
  const first = opts[0];
  const mine = opts.find((o) => o.id === r.my_option);
  const minePct = Math.round(Number(mine?.pct ?? 0));

  let headline: string;
  if (minePct >= 60) headline = 'You’re not alone.';
  else if (minePct >= 40) headline = 'It’s a close one.';
  else if (minePct >= 15) headline = 'You’re in the minority.';
  else headline = 'You’re one of the rare ones.';

  let detail: string;
  if (r.insight_template && first) {
    detail = r.insight_template
      .replaceAll('{pct}', String(Math.round(Number(first.pct))))
      .replaceAll('{label}', first.label);
  } else {
    detail = `${minePct}% answered the same as you.`;
  }
  if (minePct >= 70 && minePct < 100) {
    const n = Math.round(minePct / 25);
    if (n >= 3) detail += ` Almost ${n} out of 4 people agree with you.`;
  }
  return { headline, detail };
}

/** Rounds a list of percentages so the visible numbers add to exactly 100. */
export function roundTo100(values: number[]): number[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0) return values.map(() => 0);
  const scaled = values.map((v) => (v * 100) / total);
  const floors = scaled.map(Math.floor);
  let rest = 100 - floors.reduce((a, b) => a + b, 0);
  const order = scaled.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (rest <= 0) break;
    floors[i] += 1;
    rest -= 1;
  }
  return floors;
}

export function compactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}K`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}
