import { describe, expect, it } from 'vitest';
import { isActiveJob } from '../src/background/job-store';
import type { DownloadJob } from '../src/shared/types';

function job(status: DownloadJob['status']): DownloadJob {
  return {
    id: 'job',
    videoId: 'dQw4w9WgXcQ',
    title: 'Demo',
    optionId: '18',
    status,
    progress: 0,
    processedBytes: 0,
    message: '',
    fallbackToSeparateFiles: false,
    startedAt: 1,
    updatedAt: 1
  };
}

describe('isActiveJob', () => {
  it.each(['resolving', 'downloading', 'merging', 'saving'] as const)(
    'treats %s as active',
    (status) => expect(isActiveJob(job(status))).toBe(true)
  );

  it.each(['completed', 'cancelled', 'failed'] as const)(
    'treats %s as terminal',
    (status) => expect(isActiveJob(job(status))).toBe(false)
  );
});
