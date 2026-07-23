import { FFmpeg } from '@ffmpeg/ffmpeg';
import coreURL from '@ffmpeg/core?url';
import wasmURL from '@ffmpeg/core/wasm?url';
import { BACKGROUND_TARGET, OFFSCREEN_TARGET } from '../shared/constants';
import { isOffscreenMessage } from '../shared/messages';
import type {
  DownloadJob,
  DownloadOption,
  ExtensionMessage,
  MessageResponse,
  OffscreenMessage
} from '../shared/types';
import { isValidVideoId } from '../shared/url';
import { resolveVideoFormats } from '../youtube/resolver';

interface ActiveMerge {
  jobId: string;
  controller: AbortController;
  ffmpeg?: FFmpeg;
  cancelled: boolean;
}

const blobUrls = new Set<string>();
let activeMerge: ActiveMerge | undefined;

function validateMediaUrl(url: string): string {
  const parsed = new URL(url);
  if (
    parsed.protocol !== 'https:' ||
    !(
      parsed.hostname === 'googlevideo.com' ||
      parsed.hostname.endsWith('.googlevideo.com')
    )
  ) {
    throw new Error('媒体地址未通过安全检查。');
  }
  return parsed.toString();
}

async function report(message: ExtensionMessage): Promise<void> {
  await chrome.runtime.sendMessage(message);
}

async function fetchBytes(
  url: string,
  expectedBytes: number | undefined,
  baseBytes: number,
  totalBytes: number,
  active: ActiveMerge,
  label: string
): Promise<Uint8Array> {
  const response = await fetch(validateMediaUrl(url), {
    credentials: 'omit',
    signal: active.controller.signal,
    referrerPolicy: 'no-referrer'
  });
  if (!response.ok || !response.body) {
    throw new Error(`${label}下载失败：HTTP ${response.status}`);
  }

  const headerLength = Number(response.headers.get('content-length')) || undefined;
  let buffer = new Uint8Array(headerLength ?? expectedBytes ?? 1024 * 1024);
  let offset = 0;
  const reader = response.body.getReader();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (active.cancelled) throw new DOMException('任务已取消', 'AbortError');

    if (offset + value.byteLength > buffer.byteLength) {
      let nextLength = Math.max(buffer.byteLength * 2, offset + value.byteLength);
      if (nextLength > 500 * 1024 * 1024) {
        nextLength = offset + value.byteLength;
      }
      const grown = new Uint8Array(nextLength);
      grown.set(buffer);
      buffer = grown;
    }
    buffer.set(value, offset);
    offset += value.byteLength;

    const processed = baseBytes + offset;
    await report({
      type: 'OFFSCREEN_PROGRESS',
      target: BACKGROUND_TARGET,
      jobId: active.jobId,
      status: 'downloading',
      progress: Math.min(0.84, (processed / Math.max(totalBytes, processed)) * 0.84),
      processedBytes: processed,
      totalBytes,
      message: `正在下载${label}…`
    });
  }

  if (offset > 500 * 1024 * 1024) {
    throw new Error(`${label}超过浏览器内合并上限。`);
  }
  return offset === buffer.byteLength ? buffer : buffer.slice(0, offset);
}

async function cleanupFfmpeg(
  ffmpeg: FFmpeg,
  paths: string[]
): Promise<void> {
  for (const path of paths) {
    try {
      await ffmpeg.deleteFile(path);
    } catch {
      // The file may not have been created when an earlier stage failed.
    }
  }
  ffmpeg.terminate();
}

async function runMerge(
  job: DownloadJob,
  option: DownloadOption,
  filename: string
): Promise<void> {
  if (activeMerge) throw new Error('已有合并任务正在运行。');
  if (!option.audioUrl || !option.estimatedBytes) {
    throw new Error('缺少合并所需的音频或大小信息。');
  }

  const active: ActiveMerge = {
    jobId: job.id,
    controller: new AbortController(),
    cancelled: false
  };
  activeMerge = active;

  const videoPath = `video.${option.container}`;
  const audioPath = option.container === 'mp4' ? 'audio.m4a' : 'audio.webm';
  const outputPath = `output.${option.container}`;
  const paths = [videoPath, audioPath, outputPath];

  try {
    const videoBytes = await fetchBytes(
      option.videoUrl,
      option.videoBytes,
      0,
      option.estimatedBytes,
      active,
      '视频流'
    );
    const audioBase = videoBytes.byteLength;
    const audioBytes = await fetchBytes(
      option.audioUrl,
      option.audioBytes ?? Math.max(0, option.estimatedBytes - audioBase),
      audioBase,
      option.estimatedBytes,
      active,
      '音频流'
    );

    if (videoBytes.byteLength + audioBytes.byteLength > 500 * 1024 * 1024) {
      throw new Error('实际文件大小超过 500MB 合并上限。');
    }

    const ffmpeg = new FFmpeg();
    active.ffmpeg = ffmpeg;
    ffmpeg.on('progress', ({ progress }) => {
      void report({
        type: 'OFFSCREEN_PROGRESS',
        target: BACKGROUND_TARGET,
        jobId: job.id,
        status: 'merging',
        progress: 0.85 + Math.max(0, Math.min(1, progress)) * 0.14,
        processedBytes: option.estimatedBytes ?? 0,
        totalBytes: option.estimatedBytes,
        message: '正在本机合并音视频…'
      });
    });

    await report({
      type: 'OFFSCREEN_PROGRESS',
      target: BACKGROUND_TARGET,
      jobId: job.id,
      status: 'merging',
      progress: 0.85,
      processedBytes: option.estimatedBytes,
      totalBytes: option.estimatedBytes,
      message: '正在加载本地媒体处理器…'
    });

    await ffmpeg.load(
      { coreURL, wasmURL },
      { signal: active.controller.signal }
    );
    await ffmpeg.writeFile(videoPath, videoBytes, {
      signal: active.controller.signal
    });
    await ffmpeg.writeFile(audioPath, audioBytes, {
      signal: active.controller.signal
    });

    const args = [
      '-i',
      videoPath,
      '-i',
      audioPath,
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-c',
      'copy'
    ];
    if (option.container === 'mp4') {
      args.push('-movflags', '+faststart');
    }
    args.push(outputPath);

    const exitCode = await ffmpeg.exec(args, -1, {
      signal: active.controller.signal
    });
    if (exitCode !== 0) throw new Error(`媒体处理器返回错误码 ${exitCode}`);

    const output = await ffmpeg.readFile(outputPath, undefined, {
      signal: active.controller.signal
    });
    if (typeof output === 'string') throw new Error('合并结果格式无效。');

    const copy = new Uint8Array(output.byteLength);
    copy.set(output);
    const blob = new Blob([copy.buffer], {
      type: option.container === 'mp4' ? 'video/mp4' : 'video/webm'
    });
    const blobUrl = URL.createObjectURL(blob);
    blobUrls.add(blobUrl);

    await report({
      type: 'OFFSCREEN_MERGED',
      target: BACKGROUND_TARGET,
      jobId: job.id,
      blobUrl,
      filename
    });
    await cleanupFfmpeg(ffmpeg, paths);
  } catch (error) {
    if (active.ffmpeg) {
      await cleanupFfmpeg(active.ffmpeg, paths).catch(() => undefined);
    }
    if (active.cancelled || (error instanceof DOMException && error.name === 'AbortError')) {
      await report({
        type: 'OFFSCREEN_CANCELLED',
        target: BACKGROUND_TARGET,
        jobId: job.id
      });
    } else {
      await report({
        type: 'OFFSCREEN_FAILED',
        target: BACKGROUND_TARGET,
        jobId: job.id,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  } finally {
    activeMerge = undefined;
  }
}

function cancelMerge(jobId: string): void {
  if (!activeMerge || activeMerge.jobId !== jobId) return;
  activeMerge.cancelled = true;
  activeMerge.controller.abort();
  activeMerge.ffmpeg?.terminate();
}

function revokeBlob(blobUrl: string): void {
  if (!blobUrls.has(blobUrl)) return;
  URL.revokeObjectURL(blobUrl);
  blobUrls.delete(blobUrl);
}

chrome.runtime.onMessage.addListener(
  (
    message: unknown,
    sender,
    sendResponse: (response: MessageResponse) => void
  ) => {
    if (sender.id !== chrome.runtime.id || !isOffscreenMessage(message)) {
      return false;
    }

    const typed = message as OffscreenMessage;
    if (typed.target !== OFFSCREEN_TARGET) return false;

    if (typed.type === 'OFFSCREEN_RESOLVE') {
      if (!isValidVideoId(typed.videoId)) {
        sendResponse({ ok: false, error: '视频 ID 无效。' });
        return false;
      }
      void resolveVideoFormats(typed.videoId)
        .then((data) => sendResponse({ ok: true, data }))
        .catch((error) =>
          sendResponse({
            ok: false,
            error: error instanceof Error ? error.message : String(error)
          })
        );
      return true;
    }

    if (typed.type === 'OFFSCREEN_START_MERGE') {
      void runMerge(typed.job, typed.option, typed.filename).catch((error) =>
        report({
          type: 'OFFSCREEN_FAILED',
          target: BACKGROUND_TARGET,
          jobId: typed.job.id,
          error: error instanceof Error ? error.message : String(error)
        })
      );
      sendResponse({ ok: true, data: null });
      return false;
    }
    if (typed.type === 'OFFSCREEN_CANCEL') {
      cancelMerge(typed.jobId);
      sendResponse({ ok: true, data: null });
      return false;
    }
    if (typed.type === 'OFFSCREEN_REVOKE') {
      revokeBlob(typed.blobUrl);
      sendResponse({ ok: true, data: null });
      return false;
    }
    return false;
  }
);

window.addEventListener('unload', () => {
  activeMerge?.controller.abort();
  activeMerge?.ffmpeg?.terminate();
  for (const url of blobUrls) URL.revokeObjectURL(url);
  blobUrls.clear();
});
