import { describe, expect, it } from 'vitest';
import {
  isBackgroundMessage,
  isClientMessage,
  isOffscreenMessage
} from '../src/shared/messages';

describe('message validation', () => {
  it('accepts complete popup messages', () => {
    expect(isClientMessage({ type: 'GET_CURRENT_VIDEO' })).toBe(true);
    expect(
      isClientMessage({
        type: 'GET_FORMATS',
        target: {
          id: 'dQw4w9WgXcQ',
          url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          kind: 'watch'
        }
      })
    ).toBe(true);
    expect(
      isClientMessage({
        type: 'START_DOWNLOAD',
        videoId: 'dQw4w9WgXcQ',
        optionId: '137+140'
      })
    ).toBe(true);
  });

  it('rejects incomplete and unknown popup messages', () => {
    expect(isClientMessage({ type: 'GET_FORMATS' })).toBe(false);
    expect(isClientMessage({ type: 'START_DOWNLOAD', videoId: 123 })).toBe(false);
    expect(isClientMessage({ type: 'DELETE_ALL' })).toBe(false);
  });

  it('checks routed offscreen and background messages', () => {
    expect(
      isOffscreenMessage({
        type: 'OFFSCREEN_RESOLVE',
        target: 'offscreen',
        videoId: 'dQw4w9WgXcQ'
      })
    ).toBe(true);
    expect(
      isBackgroundMessage({
        type: 'OFFSCREEN_FAILED',
        target: 'background',
        jobId: 'job',
        error: 'failed'
      })
    ).toBe(true);
    expect(
      isBackgroundMessage({
        type: 'OFFSCREEN_FAILED',
        target: 'offscreen',
        jobId: 'job',
        error: 'failed'
      })
    ).toBe(false);
  });
});
