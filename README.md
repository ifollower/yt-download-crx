# YT 本地下载器

一个仅供本地开发者模式使用的 Chrome Manifest V3 扩展。它在工具栏弹窗中读取当前 YouTube 普通视频或 Shorts 的公开媒体格式，并在本机下载。

> 仅下载您拥有或已获授权保存的内容。项目不用于绕过 DRM、登录、会员、年龄、地区或其他访问限制。

## 功能

- 支持 `youtube.com/watch?v=...` 和 `youtube.com/shorts/...`
- 匿名读取公开视频，不读取 Chrome 或 YouTube Cookie
- 展示画质、帧率、容器、估算大小和处理方式
- 直接下载自带音频的 MP4/WebM
- 使用 ffmpeg.wasm 在浏览器内无损封装分离的音视频流
- 合并输入超过 500MB、大小未知或合并失败时，自动分别下载视频和音频
- 弹窗关闭后任务继续；重新打开可查看进度或取消
- 所有解析、下载和合并均在本机完成

## 安装

要求 Node.js 20.19+ 或 22.12+，以及 Chrome 116+。

```bash
npm install
npm run build
```

然后在 Chrome 中：

1. 打开 `chrome://extensions`。
2. 开启右上角“开发者模式”。
3. 点击“加载已解压的扩展程序”。
4. 选择本项目生成的 `dist` 目录。

源码更新后重新执行 `npm run build`，再在扩展管理页点击刷新按钮。

## 使用

1. 打开一个非直播的 YouTube 普通视频或 Shorts 页面。
2. 点击 Chrome 工具栏中的“YT 本地下载器”。
3. 等待公开格式加载，选择需要的画质和容器。
4. 小于或等于 500MB 的分离流会在本机自动合并；其他分离流会生成视频和音频两个文件。

MP4 的独立音频文件使用 `.m4a`，WebM 的独立音频文件使用 `.webm`。文件名会自动移除 Windows、macOS 和 Linux 不兼容的字符。

## 权限说明

- `activeTab`：读取用户主动打开弹窗时的当前标签页 URL。
- `downloads`：启动、监控和取消用户选择的下载。
- `offscreen`：在隐藏的扩展页面中运行 QuickJS 和 ffmpeg.wasm。
- `storage`：保存任务状态，让弹窗关闭后仍可恢复进度。
- `youtube.com` / `youtubei.googleapis.com`：匿名读取视频元数据、播放器代码和媒体格式。
- `googlevideo.com`：获取用户选择的媒体流。

扩展不声明 `cookies`、`history`、`tabs`、内容脚本或远程代码权限。

## 开发与验证

```bash
npm run test
npm run typecheck
npm run build

# 一次完成全部检查
npm run verify
```

测试覆盖 URL 识别、格式和容器配对、500MB 回退、文件名、消息校验、任务状态以及 QuickJS WASM 隔离执行。

主要结构：

- `src/background`：任务协调、状态持久化和 Chrome 下载管理
- `src/offscreen`：匿名格式解析、媒体获取和 ffmpeg.wasm 合并
- `src/popup`：工具栏弹窗
- `src/youtube`：YouTube.js 与 QuickJS 适配层
- `src/shared`：消息、类型和纯函数

## 已知限制

- 不支持直播、预约直播、播放列表批量下载、字幕或仅音频导出。
- 不支持私密、会员、年龄限制、地区限制或要求登录的视频。
- YouTube.js 依赖 YouTube 非公开的 InnerTube/播放器接口；YouTube 更新后可能需要升级依赖或适配解析器。
- YouTube 可能对某些网络出口返回 HTTP 403 或“异常流量”页面，此时扩展会明确提示并停止，不会尝试绕过访问保护。
- ffmpeg.wasm 会占用较多内存，因此浏览器内合并限制为 500MB，且同一时间只执行一个任务。
- 首次解析和首次合并需要初始化 WASM，速度会比后续操作慢。

## 技术说明

- TypeScript 7、Vite 8、CRXJS
- `youtubei.js/web` 负责匿名 InnerTube 和媒体格式解析
- QuickJS WebAssembly 隔离执行动态播放器签名逻辑，扩展宿主不使用 `eval` 或 `new Function`
- ffmpeg.wasm 使用 `-c copy` 合并兼容容器，不重新编码
- Manifest V3 的全部 JavaScript、Worker 和 WASM 文件均打包在扩展内部
