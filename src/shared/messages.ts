import { BACKGROUND_TARGET, OFFSCREEN_TARGET } from './constants';
import type {
  BackgroundMessage,
  ClientMessage,
  ExtensionMessage,
  OffscreenMessage
} from './types';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isClientMessage(value: unknown): value is ClientMessage {
  if (!isRecord(value) || typeof value.type !== 'string') return false;
  switch (value.type) {
    case 'GET_CURRENT_VIDEO':
    case 'GET_JOB_STATE':
    case 'CANCEL_JOB':
      return true;
    case 'GET_FORMATS':
      return (
        isRecord(value.target) &&
        typeof value.target.id === 'string' &&
        typeof value.target.url === 'string' &&
        (value.target.kind === 'watch' || value.target.kind === 'shorts')
      );
    case 'START_DOWNLOAD':
      return (
        typeof value.videoId === 'string' &&
        typeof value.optionId === 'string'
      );
    default:
      return false;
  }
}

export function isOffscreenMessage(value: unknown): value is OffscreenMessage {
  if (
    !isRecord(value) ||
    value.target !== OFFSCREEN_TARGET ||
    typeof value.type !== 'string'
  ) {
    return false;
  }
  switch (value.type) {
    case 'OFFSCREEN_RESOLVE':
      return typeof value.videoId === 'string';
    case 'OFFSCREEN_START_MERGE':
      return (
        isRecord(value.job) &&
        isRecord(value.option) &&
        typeof value.filename === 'string'
      );
    case 'OFFSCREEN_CANCEL':
      return typeof value.jobId === 'string';
    case 'OFFSCREEN_REVOKE':
      return typeof value.blobUrl === 'string';
    default:
      return false;
  }
}

export function isBackgroundMessage(value: unknown): value is BackgroundMessage {
  if (
    !isRecord(value) ||
    value.target !== BACKGROUND_TARGET ||
    typeof value.type !== 'string' ||
    typeof value.jobId !== 'string'
  ) {
    return false;
  }
  switch (value.type) {
    case 'OFFSCREEN_PROGRESS':
      return (
        typeof value.progress === 'number' &&
        typeof value.processedBytes === 'number' &&
        typeof value.message === 'string'
      );
    case 'OFFSCREEN_MERGED':
      return (
        typeof value.blobUrl === 'string' &&
        typeof value.filename === 'string'
      );
    case 'OFFSCREEN_FAILED':
      return typeof value.error === 'string';
    case 'OFFSCREEN_CANCELLED':
      return true;
    default:
      return false;
  }
}

export function isExtensionMessage(value: unknown): value is ExtensionMessage {
  return isClientMessage(value) || isOffscreenMessage(value) || isBackgroundMessage(value);
}
