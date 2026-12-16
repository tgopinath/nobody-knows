import { describe, expect, it } from 'vitest';
import { AGE_LOCK_MS, ageOn, checkAge, lockActive } from './age';

const NOW = new Date(Date.UTC(2026, 11, 16));

describe('age gate', () => {
  it('counts whole years, birthday-exact', () => {
    expect(ageOn(16, 12, 2008, NOW)).toBe(18);
    expect(ageOn(17, 12, 2008, NOW)).toBe(17);
    expect(ageOn(29, 2, 2000, NOW)).toBe(26);
  });
  it('rejects impossible or future dates', () => {
    expect(ageOn(31, 2, 2000, NOW)).toBeNull();
    expect(ageOn(1, 1, 2030, NOW)).toBeNull();
    expect(ageOn(1, 13, 2000, NOW)).toBeNull();
    expect(ageOn(1, 1, 1850, NOW)).toBeNull();
  });
  it('checks text input', () => {
    expect(checkAge('16', '12', '2008', NOW)).toBe('ok');
    expect(checkAge('17', '12', '2008', NOW)).toBe('under');
    expect(checkAge('', '12', '2008', NOW)).toBe('invalid');
    expect(checkAge('1e1', '1', '2000', NOW)).toBe('invalid');
  });
  it('locks for a day after an under-18 answer', () => {
    expect(lockActive(null, 1000)).toBe(false);
    expect(lockActive('1000', 1000 + AGE_LOCK_MS - 1)).toBe(true);
    expect(lockActive('1000', 1000 + AGE_LOCK_MS)).toBe(false);
  });
});
