import { ACTIVE_JOB_STATES, JOB_STORAGE_KEY } from '../shared/constants';
import type { DownloadJob } from '../shared/types';

const LAST_JOB_STORAGE_KEY = 'lastDownloadJob';

export function isActiveJob(job?: DownloadJob | null): boolean {
  return Boolean(
    job &&
      ACTIVE_JOB_STATES.has(
        job.status as 'resolving' | 'downloading' | 'merging' | 'saving'
      )
  );
}

export async function getStoredJob(): Promise<DownloadJob | null> {
  const result = await chrome.storage.session.get(JOB_STORAGE_KEY);
  return (result[JOB_STORAGE_KEY] as DownloadJob | undefined) ?? null;
}

export async function setStoredJob(job: DownloadJob): Promise<void> {
  await Promise.all([
    chrome.storage.session.set({ [JOB_STORAGE_KEY]: job }),
    chrome.storage.local.set({ [LAST_JOB_STORAGE_KEY]: job })
  ]);
}

export async function initializeStoredJob(): Promise<DownloadJob | null> {
  const sessionJob = await getStoredJob();
  if (sessionJob) return sessionJob;

  const localResult = await chrome.storage.local.get(LAST_JOB_STORAGE_KEY);
  const localJob = localResult[LAST_JOB_STORAGE_KEY] as DownloadJob | undefined;
  if (!localJob || !isActiveJob(localJob)) return localJob ?? null;

  const interrupted: DownloadJob = {
    ...localJob,
    status: 'failed',
    progress: 0,
    message: '任务已中断',
    error: '浏览器在任务完成前关闭，下载未自动恢复。',
    updatedAt: Date.now()
  };
  await setStoredJob(interrupted);
  return interrupted;
}
