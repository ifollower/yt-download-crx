import { Innertube, Platform } from 'youtubei.js/web';
import { buildDownloadOptions, type StreamFormat } from '../shared/format';
import { isValidVideoId } from '../shared/url';
import type { FormatResult } from '../shared/types';
import { evaluatePlayerScript } from './quickjs-evaluator';

const ALLOWED_FETCH_HOSTS = [
  'youtube.com',
  'youtubei.googleapis.com',
  'googlevideo.com'
];

let innertubePromise: Promise<Innertube> | undefined;
type VideoInfo = Awaited<ReturnType<Innertube['getBasicInfo']>>;
type Format = NonNullable<VideoInfo['streaming_data']>['formats'][number];

function isAllowedHost(hostname: string): boolean {
  return ALLOWED_FETCH_HOSTS.some(
    (host) => hostname === host || hostname.endsWith(`.${host}`)
  );
}

async function anonymousFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const requestUrl =
    input instanceof URL
      ? input
      : typeof input === 'string'
        ? new URL(input)
        : new URL(input.url);

  if (
    requestUrl.hostname === 'www.youtube.com' &&
    requestUrl.pathname.startsWith('/youtubei/')
  ) {
    requestUrl.hostname = 'youtubei.googleapis.com';
  }

  if (requestUrl.protocol !== 'https:' || !isAllowedHost(requestUrl.hostname)) {
    throw new Error(`已阻止非预期的网络请求：${requestUrl.hostname}`);
  }

  const headers = new Headers(
    init?.headers ?? (input instanceof Request ? input.headers : undefined)
  );
  headers.delete('authorization');
  headers.delete('cookie');
  headers.delete('x-goog-authuser');

  const request =
    input instanceof Request
      ? new Request(requestUrl, input)
      : new Request(requestUrl, init);

  const response = await fetch(request, {
    headers,
    credentials: 'omit',
    referrerPolicy: 'no-referrer'
  });
  if (!response.ok && requestUrl.hostname === 'youtubei.googleapis.com') {
    throw new Error(`YouTube 匿名接口返回 HTTP ${response.status}`);
  }
  return response;
}

function getInnertube(): Promise<Innertube> {
  if (!innertubePromise) {
    Platform.shim.eval = evaluatePlayerScript;
    innertubePromise = Innertube.create({
      retrieve_player: true,
      generate_session_locally: true,
      enable_session_cache: true,
      fetch: anonymousFetch
    }).catch((error) => {
      innertubePromise = undefined;
      throw error;
    });
  }
  return innertubePromise;
}

function streamFromFormat(format: Format, url: string): StreamFormat {
  return {
    itag: format.itag,
    mimeType: format.mime_type,
    hasAudio: format.has_audio,
    hasVideo: format.has_video,
    width: format.width,
    height: format.height,
    fps: format.fps,
    qualityLabel: format.quality_label,
    bitrate: format.bitrate,
    audioBitrate: format.average_bitrate,
    contentLength: format.content_length,
    url,
    isOriginalAudio: format.is_original,
    isDrc: format.is_drc
  };
}

function friendlyResolverError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  if (/private|sign in|login|members|age|region|country/i.test(message)) {
    return new Error('该视频需要登录或受到访问限制，匿名模式无法下载。');
  }
  if (/HTTP 403|匿名接口/i.test(message)) {
    return new Error(
      'YouTube 拒绝了匿名请求（HTTP 403）。请稍后重试；若持续出现，可能是当前网络触发了 YouTube 的访问保护。'
    );
  }
  if (/player|decipher|signature|nsig/i.test(message)) {
    return new Error(
      `YouTube 播放器格式已变化，暂时无法解析下载地址：${message}`
    );
  }
  return new Error(`无法读取视频信息：${message}`);
}

export async function resolveVideoFormats(videoId: string): Promise<FormatResult> {
  if (!isValidVideoId(videoId)) throw new Error('视频 ID 无效。');

  try {
    const innertube = await getInnertube();
    const info = await innertube.getBasicInfo(videoId, { client: 'TV' });
    const details = info.basic_info;
    const playability = info.playability_status;

    if (playability?.status && playability.status !== 'OK') {
      throw new Error(playability.reason || `播放状态：${playability.status}`);
    }
    if (details.is_private) throw new Error('该视频是私密视频。');
    if (details.is_live || details.is_live_content || details.is_upcoming) {
      throw new Error('首版不支持直播或预约直播。');
    }

    const player = innertube.session.player;
    const rawFormats = [
      ...(info.streaming_data?.formats ?? []),
      ...(info.streaming_data?.adaptive_formats ?? [])
    ];
    const streams: StreamFormat[] = [];

    for (const format of rawFormats) {
      if (format.drm_families?.length || format.is_type_otf) continue;
      try {
        const url = await format.decipher(player);
        if (!url) continue;
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.googlevideo.com')) {
          continue;
        }
        streams.push(streamFromFormat(format, parsed.toString()));
      } catch {
        // A single unavailable representation should not hide other valid formats.
      }
    }

    const options = buildDownloadOptions(streams);
    if (!options.length) {
      throw new Error('没有找到可直接下载或可安全合并的媒体格式。');
    }

    const thumbnails = [...(details.thumbnail ?? [])].sort(
      (left, right) => right.width * right.height - left.width * left.height
    );

    return {
      video: {
        id: videoId,
        title: details.title || `YouTube ${videoId}`,
        author: details.author || '',
        durationSeconds: details.duration || 0,
        thumbnailUrl: thumbnails[0]?.url
      },
      options
    };
  } catch (error) {
    throw friendlyResolverError(error);
  }
}

export function resetResolverForTests(): void {
  innertubePromise = undefined;
}
