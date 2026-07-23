import { formatBytes } from '../shared/format';
import type {
  ClientMessage,
  DownloadJob,
  DownloadOption,
  FormatResult,
  MessageResponse,
  VideoTarget
} from '../shared/types';

const elements = {
  refresh: document.querySelector<HTMLButtonElement>('#refresh-button')!,
  loading: document.querySelector<HTMLElement>('#loading-card')!,
  error: document.querySelector<HTMLElement>('#error-card')!,
  errorMessage: document.querySelector<HTMLElement>('#error-message')!,
  videoCard: document.querySelector<HTMLElement>('#video-card')!,
  thumbnail: document.querySelector<HTMLImageElement>('#thumbnail')!,
  videoTitle: document.querySelector<HTMLElement>('#video-title')!,
  videoMeta: document.querySelector<HTMLElement>('#video-meta')!,
  formats: document.querySelector<HTMLElement>('#formats-section')!,
  formatCount: document.querySelector<HTMLElement>('#format-count')!,
  formatList: document.querySelector<HTMLElement>('#format-list')!,
  statusCard: document.querySelector<HTMLElement>('#status-card')!,
  statusTitle: document.querySelector<HTMLElement>('#status-title')!,
  statusPercent: document.querySelector<HTMLElement>('#status-percent')!,
  statusMessage: document.querySelector<HTMLElement>('#status-message')!,
  statusDetail: document.querySelector<HTMLElement>('#status-detail')!,
  progress: document.querySelector<HTMLElement>('#progress-bar')!,
  cancel: document.querySelector<HTMLButtonElement>('#cancel-button')!
};

let currentResult: FormatResult | undefined;
let pollTimer: number | undefined;

async function send<T>(message: ClientMessage): Promise<T> {
  const response = (await chrome.runtime.sendMessage(message)) as MessageResponse<T>;
  if (!response?.ok) throw new Error(response?.error || '扩展后台没有响应。');
  return response.data;
}

function showError(message: string): void {
  elements.loading.classList.add('hidden');
  elements.error.classList.remove('hidden');
  elements.errorMessage.textContent = message;
}

function hideError(): void {
  elements.error.classList.add('hidden');
  elements.errorMessage.textContent = '';
}

function formatDuration(seconds: number): string {
  if (!seconds) return '';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remaining = Math.floor(seconds % 60);
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}`
    : `${minutes}:${String(remaining).padStart(2, '0')}`;
}

function optionNote(option: DownloadOption): { text: string; warning: boolean } {
  if (!option.requiresMerge) {
    return { text: '包含音频，直接由 Chrome 下载', warning: false };
  }
  if (option.exceedsMergeLimit) {
    return {
      text: option.estimatedBytes
        ? '超过 500MB，将分别下载视频和音频'
        : '大小未知，将分别下载视频和音频',
      warning: true
    };
  }
  return { text: '下载后在本机自动合并音视频', warning: false };
}

function renderOption(option: DownloadOption): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'format-button';
  button.dataset.optionId = option.id;

  const quality = document.createElement('span');
  quality.className = 'format-quality';
  quality.textContent = `${option.qualityLabel} · ${option.container.toUpperCase()}`;

  const size = document.createElement('span');
  size.className = 'format-size';
  size.textContent = formatBytes(option.estimatedBytes);

  const noteData = optionNote(option);
  const note = document.createElement('span');
  note.className = `format-note${noteData.warning ? ' warning' : ''}`;
  note.textContent = noteData.text;

  button.append(quality, size, note);
  button.addEventListener('click', () => void startDownload(option.id));
  return button;
}

function renderFormats(result: FormatResult): void {
  currentResult = result;
  elements.videoCard.classList.remove('hidden');
  elements.formats.classList.remove('hidden');
  elements.videoTitle.textContent = result.video.title;
  elements.videoMeta.textContent = [
    result.video.author,
    formatDuration(result.video.durationSeconds)
  ]
    .filter(Boolean)
    .join(' · ');

  if (result.video.thumbnailUrl) {
    elements.thumbnail.src = result.video.thumbnailUrl;
    elements.thumbnail.alt = `${result.video.title} 缩略图`;
  } else {
    elements.thumbnail.removeAttribute('src');
    elements.thumbnail.alt = '';
  }

  elements.formatCount.textContent = `${result.options.length} 个可用选项`;
  elements.formatList.replaceChildren(...result.options.map(renderOption));
}

function statusLabel(job: DownloadJob): string {
  const labels: Record<DownloadJob['status'], string> = {
    resolving: '准备中',
    downloading: '下载中',
    merging: '合并中',
    saving: '保存中',
    completed: '已完成',
    cancelled: '已取消',
    failed: '失败'
  };
  return labels[job.status];
}

function renderJob(job: DownloadJob | null): void {
  if (!job) {
    elements.statusCard.classList.add('hidden');
    stopPolling();
    return;
  }

  elements.statusCard.classList.remove('hidden');
  elements.statusTitle.textContent = statusLabel(job);
  elements.statusMessage.textContent = job.error
    ? `${job.message}：${job.error}`
    : job.message;
  const percent = Math.round(Math.max(0, Math.min(1, job.progress)) * 100);
  elements.statusPercent.textContent =
    ['failed', 'cancelled'].includes(job.status) ? '' : `${percent}%`;
  elements.progress.style.width = `${percent}%`;
  elements.statusDetail.textContent = job.totalBytes
    ? `${formatBytes(job.processedBytes)} / ${formatBytes(job.totalBytes)}`
    : job.processedBytes
      ? `已处理 ${formatBytes(job.processedBytes)}`
      : '';

  const active = ['resolving', 'downloading', 'merging', 'saving'].includes(
    job.status
  );
  elements.cancel.classList.toggle('hidden', !active);
  if (active) startPolling();
  else stopPolling();
}

async function refreshJob(): Promise<void> {
  try {
    renderJob(await send<DownloadJob | null>({ type: 'GET_JOB_STATE' }));
  } catch {
    // The video format UI remains useful even if the status request races a reload.
  }
}

function startPolling(): void {
  if (pollTimer !== undefined) return;
  pollTimer = window.setInterval(() => void refreshJob(), 600);
}

function stopPolling(): void {
  if (pollTimer === undefined) return;
  window.clearInterval(pollTimer);
  pollTimer = undefined;
}

async function loadVideo(): Promise<void> {
  hideError();
  elements.loading.classList.remove('hidden');
  elements.videoCard.classList.add('hidden');
  elements.formats.classList.add('hidden');
  currentResult = undefined;

  try {
    const target = await send<VideoTarget>({ type: 'GET_CURRENT_VIDEO' });
    const result = await send<FormatResult>({ type: 'GET_FORMATS', target });
    elements.loading.classList.add('hidden');
    renderFormats(result);
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
  }
}

async function startDownload(optionId: string): Promise<void> {
  if (!currentResult) return;
  const buttons = elements.formatList.querySelectorAll<HTMLButtonElement>('button');
  buttons.forEach((button) => {
    button.disabled = true;
  });
  hideError();

  try {
    const job = await send<DownloadJob>({
      type: 'START_DOWNLOAD',
      videoId: currentResult.video.id,
      optionId
    });
    renderJob(job);
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
  } finally {
    buttons.forEach((button) => {
      button.disabled = false;
    });
  }
}

elements.refresh.addEventListener('click', () => {
  void Promise.all([loadVideo(), refreshJob()]);
});

elements.cancel.addEventListener('click', async () => {
  elements.cancel.disabled = true;
  try {
    renderJob(await send<DownloadJob | null>({ type: 'CANCEL_JOB' }));
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
  } finally {
    elements.cancel.disabled = false;
  }
});

void Promise.all([loadVideo(), refreshJob()]);

window.addEventListener('unload', stopPolling);
