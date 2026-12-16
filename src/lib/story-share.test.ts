import { describe, expect, it, vi } from 'vitest';
import { STORY_SIZE, dataUriToBytes, storyFileName } from './story-share';

// vi.mock calls are hoisted above the imports by vitest.
vi.mock('expo-sharing', () => ({}));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('react-native-view-shot', () => ({ captureRef: vi.fn() }));

describe('story share helpers', () => {
  it('is a 9:16 story size', () => {
    expect(STORY_SIZE.width / STORY_SIZE.height).toBeCloseTo(9 / 16);
  });
  it('decodes a base64 data uri', () => {
    const { mime, bytes } = dataUriToBytes('data:image/png;base64,iVBORw0K');
    expect(mime).toBe('image/png');
    expect([...bytes.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(() => dataUriToBytes('nope')).toThrow('bad_data_uri');
  });
  it('makes safe file names', () => {
    expect(storyFileName('answer/../x', 5)).toBe('nobody-knows-answerx-5.png');
  });
});
