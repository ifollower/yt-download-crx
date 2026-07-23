import type { VideoTarget } from './types';

const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

export function parseYouTubeVideoUrl(input: string): VideoTarget | null {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }

  const hostname = url.hostname.toLowerCase();
  if (hostname !== 'youtube.com' && hostname !== 'www.youtube.com') {
    return null;
  }

  if (url.pathname === '/watch') {
    const id = url.searchParams.get('v') ?? '';
    return VIDEO_ID_PATTERN.test(id)
      ? { id, url: url.toString(), kind: 'watch' }
      : null;
  }

  const shortsMatch = url.pathname.match(/^\/shorts\/([A-Za-z0-9_-]{11})(?:\/|$)/);
  if (shortsMatch?.[1]) {
    return { id: shortsMatch[1], url: url.toString(), kind: 'shorts' };
  }

  return null;
}

export function isValidVideoId(value: string): boolean {
  return VIDEO_ID_PATTERN.test(value);
}
