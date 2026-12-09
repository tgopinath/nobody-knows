import { describe, expect, it } from 'vitest';
import { buildInsight, compactCount, roundTo100 } from './insight';

const base = { question_id: 'q', threshold: 20, can_edit: false, insight_template: '{pct}% admitted it.' };

describe('buildInsight', () => {
  it('never shows numbers when results are suppressed', () => {
    const r = buildInsight({ ...base, total: 7, suppressed: true, my_option: 'yes', options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] });
    expect(r.detail).toContain('13 to go');
    expect(r.detail).not.toMatch(/\d+%/);
  });
  it('uses the template with the real first-option share', () => {
    const r = buildInsight({ ...base, total: 100, suppressed: false, my_option: 'yes',
      options: [{ id: 'yes', label: 'Yes', votes: 72, pct: 72 }, { id: 'no', label: 'No', votes: 28, pct: 28 }] });
    expect(r.headline).toBe('You’re not alone.');
    expect(r.detail).toContain('72% admitted it.');
    expect(r.detail).toContain('3 out of 4');
  });
  it('flags minority answers', () => {
    const r = buildInsight({ ...base, total: 100, suppressed: false, my_option: 'no',
      options: [{ id: 'yes', label: 'Yes', votes: 80, pct: 80 }, { id: 'no', label: 'No', votes: 20, pct: 20 }] });
    expect(r.headline).toBe('You’re in the minority.');
  });
});

describe('roundTo100', () => {
  it('always sums to 100', () => {
    expect(roundTo100([1, 1, 1]).reduce((a, b) => a + b)).toBe(100);
    expect(roundTo100([72, 28])).toEqual([72, 28]);
    expect(roundTo100([0, 0])).toEqual([0, 0]);
  });
});

describe('compactCount', () => {
  it('formats', () => {
    expect(compactCount(950)).toBe('950');
    expect(compactCount(1200)).toBe('1.2K');
    expect(compactCount(48_000)).toBe('48K');
  });
});
