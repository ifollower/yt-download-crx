import { describe, expect, it } from 'vitest';
import { isValidVideoId, parseYouTubeVideoUrl } from '../src/shared/url';

describe('parseYouTubeVideoUrl', () => {
  it('parses normal watch URLs', () => {
    expect(
      parseYouTubeVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12')
    ).toMatchObject({ id: 'dQw4w9WgXcQ', kind: 'watch' });
  });

  it('parses Shorts URLs', () => {
    expect(
      parseYouTubeVideoUrl('https://youtube.com/shorts/dQw4w9WgXcQ?feature=share')
    ).toMatchObject({ id: 'dQw4w9WgXcQ', kind: 'shorts' });
  });

  it('rejects playlists, channels, foreign hosts and malformed ids', () => {
    expect(parseYouTubeVideoUrl('https://www.youtube.com/playlist?list=PL123')).toBeNull();
    expect(parseYouTubeVideoUrl('https://www.youtube.com/watch?v=short')).toBeNull();
    expect(parseYouTubeVideoUrl('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseYouTubeVideoUrl('not a url')).toBeNull();
  });
});

describe('isValidVideoId', () => {
  it('accepts only eleven YouTube id characters', () => {
    expect(isValidVideoId('abc_DEF-123')).toBe(true);
    expect(isValidVideoId('abc/DEF-123')).toBe(false);
    expect(isValidVideoId('abc_DEF-12')).toBe(false);
  });
});
