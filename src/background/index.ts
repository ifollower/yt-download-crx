import {
  BACKGROUND_TARGET,
  OFFSCREEN_DOCUMENT_PATH,
  OFFSCREEN_TARGET
} from '../shared/constants';
import { buildOutputFilename, sanitizeFilenamePart } from '../shared/filename';
import {
  isBackgroundMessage,
  isClientMessage,
  isRecord
} from '../shared/messages';
import type {
  BackgroundMessage,
  ClientMessage,
  DownloadJob,
  DownloadOption,
  ExtensionMessage,
  FormatResult,
  MessageResponse,
  VideoTarget
} from '../shared/types';
import { isValidVideoId, parseYouTubeVideoUrl } from '../shared/url';
import {
  getStoredJob,
  initializeStoredJob,
  isActiveJob,
  setStoredJob
} from './job-store';

const resolvedVideos = new Map<string, FormatResult>();
const BLOB_URLS_STORAGE_KEY = 'downloadBlobUrls';

let creatingOffscreen: Promise<void> | undefined;

function ok<T>(data: T): MessageResponse<T> {
  return { ok: true, data };
}

function fail(error: unknown): MessageResponse<never> {
  return {
    ok: false,
    error: error instanceof Error ? error.message : String(error)
  };
}

function newJob(result: FormatResult, option: DownloadOption): DownloadJob {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    videoId: result.video.id,
    title: result.video.title,
    optionId: option.id,
    status: 'resolving',
    progress: 0,
    processedBytes: 0,
    totalBytes: option.estimatedBytes,
    message: '正在准备下载…',
    fallbackToSeparateFiles: false,
    startedAt: now,
    updatedAt: now
  };
}

async function patchJob(
  job: DownloadJob,
  patch: Partial<DownloadJob>
): Promise<DownloadJob> {
  const updated = { ...job, ...patch, updatedAt: Date.now() };
  await setStoredJob(updated);
  return updated;
}

function validateMediaUrl(url: string): string {
  const parsed = new URL(url);
  if (
    parsed.protocol !== 'https:' ||
    !(
      parsed.hostname === 'googlevideo.com' ||
      parsed.hostname.endsWith('.googlevideo.com')
    )
  ) {
    throw new Error('媒体下载地址无效。');
  }
  return parsed.toString();
}

async function ensureOffscreenDocument(): Promise<void> {
  const documentUrl = chrome.runtime.getURL(OFFSCREEN_DOCUMENT_PATH);
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [documentUrl]
  });
  if (contexts.length) return;

  if (!creatingOffscreen) {
    creatingOffscreen = chrome.offscreen
      .createDocument({
        url: OFFSCREEN_DOCUMENT_PATH,
        reasons: [
          chrome.offscreen.Reason.BLOBS,
          chrome.offscreen.Reason.WORKERS
        ],
        justification: '在本机下载并封装用户选择的视频和音频流'
      })
      .finally(() => {
        creatingOffscreen = undefined;
      });
  }
  await creatingOffscreen;
}

async function closeOffscreenDocument(): Promise<void> {
  try {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT]
    });
    if (contexts.length) await chrome.offscreen.closeDocument();
  } catch {
    // Cleanup is best-effort; Chrome also closes extension contexts on shutdown.
  }
}

async function resolveViaOffscreen(videoId: string): Promise<FormatResult> {
  await ensureOffscreenDocument();
  const response = (await chrome.runtime.sendMessage<ExtensionMessage>({
    type: 'OFFSCREEN_RESOLVE',
    target: OFFSCREEN_TARGET,
    videoId
  })) as MessageResponse<FormatResult>;
  if (!response?.ok) {
    throw new Error(response?.error || '视频解析后台没有响应。');
  }
  return response.data;
}

async function rememberBlobUrl(downloadId: number, blobUrl: string): Promise<void> {
  const result = await chrome.storage.session.get(BLOB_URLS_STORAGE_KEY);
  const urls = (result[BLOB_URLS_STORAGE_KEY] as Record<string, string> | undefined) ?? {};
  urls[String(downloadId)] = blobUrl;
  await chrome.storage.session.set({ [BLOB_URLS_STORAGE_KEY]: urls });
}

async function releaseBlobUrl(downloadId: number): Promise<void> {
  const result = await chrome.storage.session.get(BLOB_URLS_STORAGE_KEY);
  const urls = (result[BLOB_URLS_STORAGE_KEY] as Record<string, string> | undefined) ?? {};
  const blobUrl = urls[String(downloadId)];
  if (!blobUrl) return;
  delete urls[String(downloadId)];
  await chrome.storage.session.set({ [BLOB_URLS_STORAGE_KEY]: urls });
  await chrome.runtime.sendMessage<ExtensionMessage>({
    type: 'OFFSCREEN_REVOKE',
    target: OFFSCREEN_TARGET,
    blobUrl
  });
}

async function startChromeDownload(
  url: string,
  filename: string
): Promise<number> {
  const id = await chrome.downloads.download({
    url,
    filename,
    conflictAction: 'uniquify',
    saveAs: false
  });
  if (id === undefined) throw new Error('Chrome 未能启动下载。');
  return id;
}

async function startDirectDownload(
  job: DownloadJob,
  option: DownloadOption
): Promise<DownloadJob> {
  const filename = buildOutputFilename(
    job.title,
    option.qualityLabel,
    option.container
  );
  const downloadId = await startChromeDownload(
    validateMediaUrl(option.videoUrl),
    filename
  );
  return patchJob(job, {
    status: 'downloading',
    message: 'Chrome 正在下载视频…',
    downloadIds: [downloadId]
  });
}

function separateAudioFilename(
  title: string,
  qualityLabel: string,
  container: DownloadOption['container']
): string {
  const safeTitle = sanitizeFilenamePart(title);
  const safeQuality = sanitizeFilenamePart(qualityLabel, 24);
  const extension = container === 'mp4' ? 'm4a' : 'webm';
  return `${safeTitle} [${safeQuality}] 音频.${extension}`;
}

async function startSeparateDownloads(
  job: DownloadJob,
  option: DownloadOption,
  reason: string
): Promise<DownloadJob> {
  if (!option.audioUrl) throw new Error('该格式没有可用的音频流。');
  const videoFilename = buildOutputFilename(
    job.title,
    option.qualityLabel,
    option.container,
    '视频'
  );
  const videoId = await startChromeDownload(
    validateMediaUrl(option.videoUrl),
    videoFilename
  );

  try {
    const audioId = await startChromeDownload(
      validateMediaUrl(option.audioUrl),
      separateAudioFilename(job.title, option.qualityLabel, option.container)
    );
    return patchJob(job, {
      status: 'downloading',
      progress: 0,
      message: reason,
      fallbackToSeparateFiles: true,
      downloadIds: [videoId, audioId]
    });
  } catch (error) {
    await chrome.downloads.cancel(videoId).catch(() => undefined);
    throw error;
  }
}

async function startMerge(
  job: DownloadJob,
  option: DownloadOption
): Promise<DownloadJob> {
  if (!option.audioUrl) throw new Error('该格式没有可用的音频流。');
  await ensureOffscreenDocument();
  const updated = await patchJob(job, {
    status: 'downloading',
    message: '正在下载视频和音频流…'
  });
  await chrome.runtime.sendMessage<ExtensionMessage>({
    type: 'OFFSCREEN_START_MERGE',
    target: OFFSCREEN_TARGET,
    job: updated,
    option,
    filename: buildOutputFilename(
      job.title,
      option.qualityLabel,
      option.container
    )
  });
  return updated;
}

async function getOptionForJob(job: DownloadJob): Promise<DownloadOption> {
  let result = resolvedVideos.get(job.videoId);
  if (!result) {
    result = await resolveViaOffscreen(job.videoId);
    resolvedVideos.set(job.videoId, result);
  }
  const option = result.options.find((item) => item.id === job.optionId);
  if (!option) throw new Error('原下载格式已经失效，请重新打开弹窗选择。');
  return option;
}

async function handleStartDownload(
  videoId: string,
  optionId: string
): Promise<DownloadJob> {
  if (!isValidVideoId(videoId) || !optionId || optionId.length > 40) {
    throw new Error('下载参数无效。');
  }
  const existing = await getStoredJob();
  if (isActiveJob(existing)) throw new Error('已有下载任务正在进行。');

  const result = resolvedVideos.get(videoId);
  if (!result) throw new Error('格式信息已过期，请重新获取。');
  const option = result.options.find((item) => item.id === optionId);
  if (!option) throw new Error('没有找到所选格式。');

  let job = newJob(result, option);
  await setStoredJob(job);

  try {
    if (!option.requiresMerge) {
      return await startDirectDownload(job, option);
    }
    if (option.exceedsMergeLimit) {
      return await startSeparateDownloads(
        job,
        option,
        option.estimatedBytes
          ? '文件超过 500MB，已分别下载视频和音频。'
          : '文件大小未知，已分别下载视频和音频。'
      );
    }
    return await startMerge(job, option);
  } catch (error) {
    job = await patchJob(job, {
      status: 'failed',
      message: '下载启动失败',
      error: error instanceof Error ? error.message : String(error)
    });
    throw new Error(job.error);
  }
}

async function getCurrentVideo(): Promise<VideoTarget> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const target = tab?.url ? parseYouTubeVideoUrl(tab.url) : null;
  if (!target) {
    throw new Error('请先打开一个 YouTube 普通视频或 Shorts 页面。');
  }
  return target;
}

async function handleClientMessage(message: ClientMessage): Promise<unknown> {
  switch (message.type) {
    case 'GET_CURRENT_VIDEO':
      return getCurrentVideo();
    case 'GET_FORMATS': {
      if (
        !isRecord(message.target) ||
        !isValidVideoId(String(message.target.id ?? ''))
      ) {
        throw new Error('视频目标无效。');
      }
      const result = await resolveViaOffscreen(message.target.id);
      resolvedVideos.set(result.video.id, result);
      return result;
    }
    case 'START_DOWNLOAD':
      return handleStartDownload(message.videoId, message.optionId);
    case 'GET_JOB_STATE':
      return getStoredJob();
    case 'CANCEL_JOB': {
      const job = await getStoredJob();
      if (!job || !isActiveJob(job)) return job;
      if (job.downloadIds?.length) {
        await Promise.all(
          job.downloadIds.map((id) =>
            chrome.downloads.cancel(id).catch(() => undefined)
          )
        );
        await Promise.all(job.downloadIds.map(releaseBlobUrl));
      }
      await chrome.runtime.sendMessage<ExtensionMessage>({
        type: 'OFFSCREEN_CANCEL',
        target: OFFSCREEN_TARGET,
        jobId: job.id
      }).catch(() => undefined);
      const cancelled = await patchJob(job, {
        status: 'cancelled',
        message: '任务已取消',
        error: undefined
      });
      await closeOffscreenDocument();
      return cancelled;
    }
  }
}

async function fallbackAfterMergeFailure(
  job: DownloadJob,
  error: string
): Promise<void> {
  try {
    const option = await getOptionForJob(job);
    await startSeparateDownloads(
      job,
      option,
      `浏览器内合并失败，已分别下载视频和音频：${error}`
    );
  } catch (fallbackError) {
    await patchJob(job, {
      status: 'failed',
      message: '合并和回退下载均失败',
      error: fallbackError instanceof Error ? fallbackError.message : String(fallbackError)
    });
  } finally {
    await closeOffscreenDocument();
  }
}

async function handleBackgroundMessage(message: BackgroundMessage): Promise<void> {
  const job = await getStoredJob();
  if (!job || job.id !== message.jobId || !isActiveJob(job)) return;

  switch (message.type) {
    case 'OFFSCREEN_PROGRESS':
      await patchJob(job, {
        status: message.status,
        progress: Math.max(0, Math.min(1, message.progress)),
        processedBytes: Math.max(0, message.processedBytes),
        totalBytes: message.totalBytes,
        message: message.message
      });
      break;
    case 'OFFSCREEN_MERGED': {
      const downloadId = await startChromeDownload(
        message.blobUrl,
        message.filename
      );
      await rememberBlobUrl(downloadId, message.blobUrl);
      await patchJob(job, {
        status: 'saving',
        progress: 1,
        message: '正在保存合并后的文件…',
        downloadIds: [downloadId]
      });
      break;
    }
    case 'OFFSCREEN_FAILED':
      await fallbackAfterMergeFailure(job, message.error);
      break;
    case 'OFFSCREEN_CANCELLED':
      await patchJob(job, {
        status: 'cancelled',
        message: '任务已取消',
        error: undefined
      });
      await closeOffscreenDocument();
      break;
  }
}

async function refreshChromeDownloadJob(job: DownloadJob): Promise<void> {
  if (!job.downloadIds?.length || !isActiveJob(job)) return;
  const items = (
    await Promise.all(
      job.downloadIds.map((id) => chrome.downloads.search({ id }))
    )
  ).flat();
  if (!items.length) return;

  const interrupted = items.find((item) => item.state === 'interrupted');
  if (interrupted) {
    await patchJob(job, {
      status: 'failed',
      message: 'Chrome 下载已中断',
      error: interrupted.error || '下载被浏览器或网络中断。'
    });
    await Promise.all(job.downloadIds.map(releaseBlobUrl));
    await closeOffscreenDocument();
    return;
  }

  const processedBytes = items.reduce(
    (total, item) => total + Math.max(0, item.bytesReceived),
    0
  );
  const knownTotals = items.map((item) => item.totalBytes).filter((size) => size > 0);
  const totalBytes =
    knownTotals.length === items.length
      ? knownTotals.reduce((total, size) => total + size, 0)
      : job.totalBytes;

  if (items.every((item) => item.state === 'complete')) {
    await patchJob(job, {
      status: 'completed',
      progress: 1,
      processedBytes,
      totalBytes,
      message: job.fallbackToSeparateFiles
        ? '视频和音频已分别下载完成'
        : '下载完成',
      error: undefined
    });
    await Promise.all(job.downloadIds.map(releaseBlobUrl));
    await closeOffscreenDocument();
    return;
  }

  await patchJob(job, {
    progress: totalBytes ? Math.min(1, processedBytes / totalBytes) : job.progress,
    processedBytes,
    totalBytes
  });
}

chrome.runtime.onMessage.addListener(
  (
    message: unknown,
    sender,
    sendResponse: (response: MessageResponse) => void
  ) => {
    if (sender.id !== chrome.runtime.id) return false;

    if (isBackgroundMessage(message) && message.target === BACKGROUND_TARGET) {
      void handleBackgroundMessage(message)
        .then(() => sendResponse(ok(null)))
        .catch((error) => sendResponse(fail(error)));
      return true;
    }

    if (!isClientMessage(message)) return false;
    const senderUrl = sender.url ?? '';
    if (!senderUrl.startsWith(chrome.runtime.getURL('src/popup/'))) {
      sendResponse(fail('消息来源无效。'));
      return false;
    }

    void handleClientMessage(message)
      .then((data) => sendResponse(ok(data)))
      .catch((error) => sendResponse(fail(error)));
    return true;
  }
);

chrome.downloads.onChanged.addListener((delta) => {
  if (!delta.state && !delta.error) return;
  void getStoredJob().then((job) => {
    if (job?.downloadIds?.includes(delta.id)) {
      return refreshChromeDownloadJob(job);
    }
  });
});

void initializeStoredJob();
