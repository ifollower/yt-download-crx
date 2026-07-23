import { MERGE_LIMIT_BYTES } from './constants';
import type { DownloadOption, MediaContainer } from './types';

export interface StreamFormat {
  itag: number;
  mimeType: string;
  hasAudio: boolean;
  hasVideo: boolean;
  width?: number;
  height?: number;
  fps?: number;
  qualityLabel?: string;
  bitrate: number;
  audioBitrate?: number;
  contentLength?: number;
  url: string;
  isOriginalAudio?: boolean;
  isDrc?: boolean;
}

function getContainer(mimeType: string): MediaContainer | null {
  const normalized = mimeType.toLowerCase();
  if (normalized.startsWith('video/mp4') || normalized.startsWith('audio/mp4')) {
    return 'mp4';
  }
  if (normalized.startsWith('video/webm') || normalized.startsWith('audio/webm')) {
    return 'webm';
  }
  return null;
}

function getQualityLabel(format: StreamFormat): string {
  if (format.qualityLabel) return format.qualityLabel.replace(/\s+/g, '');
  if (format.height) return `${format.height}p${format.fps && format.fps > 30 ? format.fps : ''}`;
  return '未知画质';
}

function optionId(videoItag: number, audioItag?: number): string {
  return audioItag ? `${videoItag}+${audioItag}` : String(videoItag);
}

function estimateSize(video: StreamFormat, audio?: StreamFormat): number | undefined {
  if (!video.contentLength || (audio && !audio.contentLength)) return undefined;
  return video.contentLength + (audio?.contentLength ?? 0);
}

function pickBestAudio(
  audios: StreamFormat[],
  container: MediaContainer
): StreamFormat | undefined {
  return audios
    .filter((format) => getContainer(format.mimeType) === container)
    .sort((left, right) => {
      const originalDelta = Number(right.isOriginalAudio !== false) - Number(left.isOriginalAudio !== false);
      if (originalDelta) return originalDelta;
      const drcDelta = Number(left.isDrc === true) - Number(right.isDrc === true);
      if (drcDelta) return drcDelta;
      return (right.audioBitrate ?? right.bitrate) - (left.audioBitrate ?? left.bitrate);
    })[0];
}

export function buildDownloadOptions(
  formats: StreamFormat[],
  mergeLimitBytes = MERGE_LIMIT_BYTES
): DownloadOption[] {
  const progressive = formats.filter(
    (format) => format.hasVideo && format.hasAudio && getContainer(format.mimeType)
  );
  const videoOnly = formats.filter(
    (format) => format.hasVideo && !format.hasAudio && getContainer(format.mimeType)
  );
  const audioOnly = formats.filter(
    (format) => format.hasAudio && !format.hasVideo && getContainer(format.mimeType)
  );

  const options: DownloadOption[] = [];

  for (const format of progressive) {
    const container = getContainer(format.mimeType);
    if (!container || !format.height) continue;
    options.push({
      id: optionId(format.itag),
      qualityLabel: getQualityLabel(format),
      height: format.height,
      fps: format.fps ?? 30,
      container,
      estimatedBytes: format.contentLength,
      videoBytes: format.contentLength,
      requiresMerge: false,
      exceedsMergeLimit: false,
      videoItag: format.itag,
      videoUrl: format.url
    });
  }

  for (const video of videoOnly) {
    const container = getContainer(video.mimeType);
    if (!container || !video.height) continue;
    const audio = pickBestAudio(audioOnly, container);
    if (!audio) continue;
    const estimatedBytes = estimateSize(video, audio);
    options.push({
      id: optionId(video.itag, audio.itag),
      qualityLabel: getQualityLabel(video),
      height: video.height,
      fps: video.fps ?? 30,
      container,
      estimatedBytes,
      videoBytes: video.contentLength,
      audioBytes: audio.contentLength,
      requiresMerge: true,
      exceedsMergeLimit: estimatedBytes === undefined || estimatedBytes > mergeLimitBytes,
      videoItag: video.itag,
      audioItag: audio.itag,
      videoUrl: video.url,
      audioUrl: audio.url
    });
  }

  const seen = new Set<string>();
  return options
    .sort((left, right) => {
      if (right.height !== left.height) return right.height - left.height;
      if (right.fps !== left.fps) return right.fps - left.fps;
      if (left.requiresMerge !== right.requiresMerge) return Number(left.requiresMerge) - Number(right.requiresMerge);
      return left.container.localeCompare(right.container);
    })
    .filter((option) => {
      const key = `${option.qualityLabel}:${option.container}:${option.requiresMerge}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function formatBytes(bytes?: number): string {
  if (bytes === undefined) return '大小未知';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[index]}`;
}
