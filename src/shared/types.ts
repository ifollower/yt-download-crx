export type VideoPageKind = 'watch' | 'shorts';
export type MediaContainer = 'mp4' | 'webm';

export interface VideoTarget {
  id: string;
  url: string;
  kind: VideoPageKind;
}

export interface VideoMetadata {
  id: string;
  title: string;
  author: string;
  durationSeconds: number;
  thumbnailUrl?: string;
}

export interface DownloadOption {
  id: string;
  qualityLabel: string;
  height: number;
  fps: number;
  container: MediaContainer;
  estimatedBytes?: number;
  videoBytes?: number;
  audioBytes?: number;
  requiresMerge: boolean;
  exceedsMergeLimit: boolean;
  videoItag: number;
  audioItag?: number;
  videoUrl: string;
  audioUrl?: string;
}

export interface FormatResult {
  video: VideoMetadata;
  options: DownloadOption[];
}

export type DownloadJobStatus =
  | 'resolving'
  | 'downloading'
  | 'merging'
  | 'saving'
  | 'completed'
  | 'cancelled'
  | 'failed';

export interface DownloadJob {
  id: string;
  videoId: string;
  title: string;
  optionId: string;
  status: DownloadJobStatus;
  progress: number;
  processedBytes: number;
  totalBytes?: number;
  message: string;
  error?: string;
  fallbackToSeparateFiles: boolean;
  startedAt: number;
  updatedAt: number;
  downloadIds?: number[];
}

export type ClientMessage =
  | { type: 'GET_CURRENT_VIDEO' }
  | { type: 'GET_FORMATS'; target: VideoTarget }
  | { type: 'START_DOWNLOAD'; videoId: string; optionId: string }
  | { type: 'GET_JOB_STATE' }
  | { type: 'CANCEL_JOB' };

export type OffscreenMessage =
  | {
      type: 'OFFSCREEN_RESOLVE';
      target: typeof import('./constants').OFFSCREEN_TARGET;
      videoId: string;
    }
  | {
      type: 'OFFSCREEN_START_MERGE';
      target: typeof import('./constants').OFFSCREEN_TARGET;
      job: DownloadJob;
      option: DownloadOption;
      filename: string;
    }
  | {
      type: 'OFFSCREEN_CANCEL';
      target: typeof import('./constants').OFFSCREEN_TARGET;
      jobId: string;
    }
  | {
      type: 'OFFSCREEN_REVOKE';
      target: typeof import('./constants').OFFSCREEN_TARGET;
      blobUrl: string;
    };

export type BackgroundMessage =
  | {
      type: 'OFFSCREEN_PROGRESS';
      target: typeof import('./constants').BACKGROUND_TARGET;
      jobId: string;
      status: Extract<DownloadJobStatus, 'downloading' | 'merging' | 'saving'>;
      progress: number;
      processedBytes: number;
      totalBytes?: number;
      message: string;
    }
  | {
      type: 'OFFSCREEN_MERGED';
      target: typeof import('./constants').BACKGROUND_TARGET;
      jobId: string;
      blobUrl: string;
      filename: string;
    }
  | {
      type: 'OFFSCREEN_FAILED';
      target: typeof import('./constants').BACKGROUND_TARGET;
      jobId: string;
      error: string;
    }
  | {
      type: 'OFFSCREEN_CANCELLED';
      target: typeof import('./constants').BACKGROUND_TARGET;
      jobId: string;
    };

export type ExtensionMessage = ClientMessage | OffscreenMessage | BackgroundMessage;

export type MessageResponse<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: string };
