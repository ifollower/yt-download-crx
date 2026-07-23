export const MERGE_LIMIT_BYTES = 500 * 1024 * 1024;
export const JOB_STORAGE_KEY = 'activeDownloadJob';
export const OFFSCREEN_DOCUMENT_PATH = 'src/offscreen/index.html';
export const OFFSCREEN_TARGET = 'offscreen';
export const BACKGROUND_TARGET = 'background';

export const ACTIVE_JOB_STATES = new Set([
  'resolving',
  'downloading',
  'merging',
  'saving'
] as const);
