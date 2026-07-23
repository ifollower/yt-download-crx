import { defineManifest } from '@crxjs/vite-plugin';

export default defineManifest({
  manifest_version: 3,
  name: 'YT 本地下载器',
  version: '0.1.0',
  description: '在本机下载您有权保存的 YouTube 公开视频。',
  minimum_chrome_version: '116',
  action: {
    default_title: 'YT 本地下载器',
    default_popup: 'src/popup/index.html',
    default_icon: {
      16: 'icons/icon-16.png',
      32: 'icons/icon-32.png',
      48: 'icons/icon-48.png',
      128: 'icons/icon-128.png'
    }
  },
  icons: {
    16: 'icons/icon-16.png',
    32: 'icons/icon-32.png',
    48: 'icons/icon-48.png',
    128: 'icons/icon-128.png'
  },
  background: {
    service_worker: 'src/background/index.ts',
    type: 'module'
  },
  permissions: ['activeTab', 'downloads', 'offscreen', 'storage'],
  host_permissions: [
    'https://www.youtube.com/*',
    'https://youtube.com/*',
    'https://youtubei.googleapis.com/*',
    'https://*.googlevideo.com/*'
  ],
  content_security_policy: {
    extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'"
  }
});
