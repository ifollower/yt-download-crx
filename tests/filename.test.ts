import { describe, expect, it } from 'vitest';
import {
  buildOutputFilename,
  sanitizeFilenamePart
} from '../src/shared/filename';

describe('filename utilities', () => {
  it('removes cross-platform invalid characters', () => {
    expect(sanitizeFilenamePart('  A/B:C*D?  ')).toBe('A B C D');
    expect(sanitizeFilenamePart('CON')).toBe('_CON');
  });

  it('uses a fallback for empty titles and limits length', () => {
    expect(sanitizeFilenamePart(':::')).toBe('YouTube 视频');
    expect(Array.from(sanitizeFilenamePart('你'.repeat(300))).length).toBe(150);
  });

  it('builds a descriptive output filename', () => {
    expect(buildOutputFilename('演示/视频', '1080p60', 'mp4')).toBe(
      '演示 视频 [1080p60].mp4'
    );
    expect(buildOutputFilename('Demo', '720p', 'webm', '视频')).toBe(
      'Demo [720p] 视频.webm'
    );
  });
});
