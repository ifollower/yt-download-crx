import { describe, expect, it } from 'vitest';
import {
  buildDownloadOptions,
  formatBytes,
  type StreamFormat
} from '../src/shared/format';

function stream(overrides: Partial<StreamFormat>): StreamFormat {
  return {
    itag: 1,
    mimeType: 'video/mp4; codecs="avc1"',
    hasAudio: false,
    hasVideo: true,
    height: 1080,
    fps: 30,
    qualityLabel: '1080p',
    bitrate: 1_000_000,
    contentLength: 100,
    url: 'https://r1.googlevideo.com/videoplayback',
    ...overrides
  };
}

describe('buildDownloadOptions', () => {
  it('keeps progressive formats and pairs adaptive formats by container', () => {
    const options = buildDownloadOptions([
      stream({
        itag: 18,
        height: 720,
        qualityLabel: '720p',
        hasAudio: true,
        contentLength: 80
      }),
      stream({ itag: 137, contentLength: 100 }),
      stream({
        itag: 140,
        mimeType: 'audio/mp4; codecs="mp4a"',
        hasVideo: false,
        hasAudio: true,
        height: undefined,
        qualityLabel: undefined,
        bitrate: 128_000,
        contentLength: 20,
        isOriginalAudio: true
      }),
      stream({
        itag: 251,
        mimeType: 'audio/webm; codecs="opus"',
        hasVideo: false,
        hasAudio: true,
        height: undefined,
        qualityLabel: undefined,
        bitrate: 160_000,
        contentLength: 20
      })
    ]);

    expect(options).toHaveLength(2);
    expect(options[0]).toMatchObject({
      id: '137+140',
      qualityLabel: '1080p',
      container: 'mp4',
      estimatedBytes: 120,
      videoBytes: 100,
      audioBytes: 20,
      requiresMerge: true
    });
    expect(options[1]).toMatchObject({
      id: '18',
      qualityLabel: '720p',
      requiresMerge: false
    });
  });

  it('uses the preferred original non-DRC audio stream', () => {
    const options = buildDownloadOptions([
      stream({ itag: 137 }),
      stream({
        itag: 141,
        mimeType: 'audio/mp4',
        hasVideo: false,
        hasAudio: true,
        height: undefined,
        qualityLabel: undefined,
        bitrate: 256_000,
        contentLength: 20,
        isOriginalAudio: false
      }),
      stream({
        itag: 140,
        mimeType: 'audio/mp4',
        hasVideo: false,
        hasAudio: true,
        height: undefined,
        qualityLabel: undefined,
        bitrate: 128_000,
        contentLength: 10,
        isOriginalAudio: true,
        isDrc: false
      })
    ]);
    expect(options[0]?.audioItag).toBe(140);
  });

  it('marks oversized and unknown adaptive pairs for separate download', () => {
    const overLimit = buildDownloadOptions(
      [
        stream({ itag: 137, contentLength: 90 }),
        stream({
          itag: 140,
          mimeType: 'audio/mp4',
          hasVideo: false,
          hasAudio: true,
          height: undefined,
          qualityLabel: undefined,
          bitrate: 1,
          contentLength: 20
        })
      ],
      100
    );
    expect(overLimit[0]?.exceedsMergeLimit).toBe(true);

    const unknown = buildDownloadOptions([
      stream({ itag: 137, contentLength: undefined }),
      stream({
        itag: 140,
        mimeType: 'audio/mp4',
        hasVideo: false,
        hasAudio: true,
        height: undefined,
        qualityLabel: undefined,
        bitrate: 1,
        contentLength: 20
      })
    ]);
    expect(unknown[0]).toMatchObject({
      estimatedBytes: undefined,
      exceedsMergeLimit: true
    });
  });

  it('does not pair incompatible MP4 and WebM streams', () => {
    const options = buildDownloadOptions([
      stream({ itag: 248, mimeType: 'video/webm' }),
      stream({
        itag: 140,
        mimeType: 'audio/mp4',
        hasVideo: false,
        hasAudio: true,
        height: undefined,
        qualityLabel: undefined,
        bitrate: 1
      })
    ]);
    expect(options).toEqual([]);
  });
});

describe('formatBytes', () => {
  it('formats known and unknown sizes', () => {
    expect(formatBytes()).toBe('大小未知');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1024 * 1024 * 2.5)).toBe('2.5 MB');
  });
});
