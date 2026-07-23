import type { MediaContainer } from './types';

const INVALID_FILENAME_CHARS = /[<>:"/\\|?*\u0000-\u001F]/g;
const RESERVED_WINDOWS_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export function sanitizeFilenamePart(input: string, maxLength = 150): string {
  let value = input
    .normalize('NFKC')
    .replace(INVALID_FILENAME_CHARS, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .trim();

  if (!value) value = 'YouTube 视频';
  if (RESERVED_WINDOWS_NAMES.test(value)) value = `_${value}`;

  return Array.from(value).slice(0, maxLength).join('').replace(/[. ]+$/g, '');
}

export function buildOutputFilename(
  title: string,
  qualityLabel: string,
  container: MediaContainer,
  suffix = ''
): string {
  const safeTitle = sanitizeFilenamePart(title);
  const safeQuality = sanitizeFilenamePart(qualityLabel, 24);
  const safeSuffix = suffix ? ` ${sanitizeFilenamePart(suffix, 24)}` : '';
  return `${safeTitle} [${safeQuality}]${safeSuffix}.${container}`;
}
