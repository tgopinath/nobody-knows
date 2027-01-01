import { describe, expect, it } from 'vitest';
import { AFTER_DARK_PROMPTS, AFTER_DARK_THEMES, pickPrompts } from './after-dark';
import { hasPII, isRisky } from './rules-mirror';

// Words that must never appear in a built-in prompt: explicit, about minors, violence, drugs or hate.
const BANNED = /\b(sex|sexual|sexy|nude|nudes|naked|porn|horny|orgasm|boobs?|dick|penis|vagina|hookup|one-night|bed|kink|fetish|school|teen|kid|child|minor|student|class|drunk|alcohol|beer|vodka|weed|drug|high|pill|hit|punch|fight|hate|gun|blood|kill|die|dead)\b/i;

describe('After dark prompts', () => {
  it('has about 150 prompts across all four themes, for polls and links', () => {
    expect(AFTER_DARK_PROMPTS.length).toBeGreaterThanOrEqual(150);
    for (const t of AFTER_DARK_THEMES) {
      expect(AFTER_DARK_PROMPTS.filter((p) => p.theme === t.key && p.kind === 'poll').length).toBeGreaterThanOrEqual(20);
      expect(AFTER_DARK_PROMPTS.filter((p) => p.theme === t.key && p.kind === 'ask').length).toBeGreaterThanOrEqual(12);
    }
  });

  it('ids and texts are unique', () => {
    expect(new Set(AFTER_DARK_PROMPTS.map((p) => p.id)).size).toBe(AFTER_DARK_PROMPTS.length);
    expect(new Set(AFTER_DARK_PROMPTS.map((p) => p.text.toLowerCase())).size).toBe(AFTER_DARK_PROMPTS.length);
  });

  it('fits the limits the rules enforce and passes the same checks', () => {
    for (const p of AFTER_DARK_PROMPTS) {
      if (p.kind === 'poll') { expect(p.text.length).toBeGreaterThanOrEqual(8); expect(p.text.length).toBeLessThanOrEqual(200); }
      else expect(p.text.length).toBeLessThanOrEqual(80);
      expect(hasPII(p.text), p.text).toBe(false);
      expect(isRisky(p.text), p.text).toBe(false);
    }
  });

  it('stays suggestive at most: nothing explicit, about minors, violent, drug-related or hateful', () => {
    for (const p of AFTER_DARK_PROMPTS) expect(BANNED.test(p.text), p.text).toBe(false);
  });

  it('poll prompts use an answer type the Create screen has presets for', () => {
    for (const p of AFTER_DARK_PROMPTS.filter((x) => x.kind === 'poll')) expect(['yes_no', 'agree_disagree', 'frequency']).toContain(p.type);
  });

  it('picks distinct prompts of the asked kind and theme', () => {
    for (const seed of [0, 3, 17, 999]) {
      const six = pickPrompts('ask', 6, seed, 'flirty');
      expect(six).toHaveLength(6);
      expect(new Set(six.map((p) => p.id)).size).toBe(6);
      expect(six.every((p) => p.kind === 'ask' && p.theme === 'flirty')).toBe(true);
      const all = pickPrompts('poll', 200, seed);
      expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
      expect(all.length).toBe(AFTER_DARK_PROMPTS.filter((p) => p.kind === 'poll').length);
    }
  });
});
