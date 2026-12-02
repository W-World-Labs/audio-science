# Audio Science

**简体中文** · [English](README.en.md)

在浏览器里看见声音的频率、强度和变化过程。对着麦克风哼一个音，观察主频怎样随音高移动；也可以打开一段录音，在同一段声音的波形、2D 瀑布图和 3D 声谱图之间切换。

**[打开在线分析仪](https://audio.myfastools.com/)** · [下载客户端](https://github.com/W-World-Labs/audio-science/releases/latest) · [上传分析 API](docs/openapi.json)

![分析仪播放扫频音时，起伏的 3D 频谱切换为显示同一段历史的 2D 瀑布图。](docs/spectrum-demo.gif)

*浏览器实录。同一段合成扫频音持续播放，先看 3D 频谱中的峰，再看它们在 2D 瀑布图中留下的轨迹。* [查看静态截图](docs/spectrum-preview.png)

[![GitHub Actions 构建状态](https://github.com/W-World-Labs/audio-science/actions/workflows/packages.yml/badge.svg?branch=main)](https://github.com/W-World-Labs/audio-science/actions/workflows/packages.yml)

## 第一次使用

1. 打开在线分析仪，选择「麦克风」，点击「开始采集」并允许浏览器使用麦克风。
2. 持续哼一个音，再慢慢提高音调。观察主频读数，并切换到 2D 瀑布图或 3D 声谱图，比较同一段频谱历史。
3. 想分析已有录音时，把输入源切换到「音频文件」，选择本地文件即可。

麦克风采集、录音回放和本地文件分析都在浏览器内完成。只有在「上传分析」中选择文件并点击「开始分析」，才会把该文件发送到服务器。麦克风需要 HTTPS 或本机 localhost。

## 客户端下载

各客户端均通过 HTTPS 加载在线分析仪，需要联网。下列链接指向最新 Release。

| 平台 | 下载 | 安装要求 |
| --- | --- | --- |
| Windows | [安装器 EXE](https://github.com/W-World-Labs/audio-science/releases/latest/download/AudioScience-Windows-Setup.exe) | 需要 Microsoft Edge。安装后从开始菜单打开；安装器未使用 Authenticode 签名。 |
| Android 8.0+ | [签名 APK](https://github.com/W-World-Labs/audio-science/releases/latest/download/AudioScience-Android.apk) | 下载后安装。已安装旧调试版的设备需留意签名不同。 |
| iPhone / iPad | [主屏幕 Web Clip](https://github.com/W-World-Labs/audio-science/releases/latest/download/AudioScience-iOS.mobileconfig) | 用 Safari 下载，在「设置」中安装描述文件，再从主屏幕打开。 |
| iOS 16+ 原生客户端 | [供自行签名的 IPA](https://github.com/W-World-Labs/audio-science/releases/latest/download/AudioScience-iOS-resign.ipa) | 安装前需使用自己的 Apple 证书和匹配设备的描述文件重新签名。 |

[安装与校验说明](deploy/installers.md) · [下载 SHA-256 校验和](https://github.com/W-World-Labs/audio-science/releases/latest/download/SHA256SUMS)

## 分析能力

| 输入 | 可以观察或导出的内容 |
| --- | --- |
| 麦克风 | 实时波形、频谱、主频和估计音高。支持录音回放、频段预设，以及用语音、敲击或扫频估计输入链路的有效频段。 |
| 本地音频文件 | 播放时查看频谱随时间的变化，在 2D 和 3D 视图中查看同一段历史。 |
| 外部 FFT 设备 | 通过 WebSocket、HTTP 轮询或支持 Web Serial 的浏览器接收频谱帧，可随帧提供采样率和标签。 |
| 上传分析 | FFmpeg 解码 WAV、MP3、FLAC、OGG、M4A、WebM 等格式，输出 RMS、峰值 dBFS、峰均比、主频、波形和声谱图，可下载 JSON。单文件最多 25 MiB、60 秒，处理结束后删除临时文件。 |

**如何读数**　实时频谱中的 0–255 表示相对强度。上传报告中的 dBFS 以数字满刻度为参考。测量环境声压级（dB SPL）需要经过标定的设备；复杂和弦或强谐波也可能让音高估计落在泛音上。

<details>
<summary>采样、设备协议与 API 限制</summary>

- 实时频谱根据数据源采样率和 FFT 长度绘制，最高显示到 Nyquist 频率。采集最多每秒更新 30 次，历史长度以帧计。切换频段、刻度、FFT 长度或历史长度会重新开始显示历史。
- 外部 FFT 帧支持 `frequencyData`、`bins`、`data`、`values` 或 `spectrum` 字段。HTTP 请求和 WebSocket 建连超时均为 8 秒。HTTP 连续失败三次后停止轮询。串口每行一个 JSON 对象，单帧缓冲上限为 1 MiB。
- 上传分析将首个音轨混合为 48 kHz 单声道，使用 4096 点 Hann 窗，均匀选取最多 240 帧，按 256 个频率组绘制声谱。很短的瞬态可能落在采样间隔内，反相立体声也可能在混音时抵消。
- API 最多同时处理 2 个任务，每个 IP 每分钟最多 8 次。读取元数据超时为 5 秒，解码超时为 20 秒。完整字段见 [OpenAPI 契约](docs/openapi.json)。

</details>

## 本地开发

使用 Node.js 22.18+。前端基于 React、TypeScript、Vite 和 Three.js。在项目根目录运行以下命令，然后打开 Vite 输出的本机地址。

```bash
npm ci
npm run dev
```

要使用上传分析，先安装 FFmpeg 并确认 `ffmpeg`、`ffprobe` 均在 PATH 中，再在第二个终端运行 `npm run start:api`。Vite 会把 `/api` 请求代理到本机后端。

```bash
npm run lint
npm test
npm run build
```

构建后可使用已安装的 Playwright 和 Chromium 运行 `npm run test:browser`。若 Playwright 安装在其他目录，通过 `PLAYWRIGHT_MODULE` 指定其 `index.mjs` 路径。

## 构建与部署

- **部署网站与 API**　静态文件、反向代理、systemd 单元及可选遥测配置见[自行部署指南](deploy/README.md)。
- **打包网站和 Android 下载入口**　按[元数据示例](deploy/android-release.json)填写 APK 信息，将本地 APK 和元数据路径分别传入 `AUDIO_SCIENCE_ANDROID_APK`、`AUDIO_SCIENCE_ANDROID_RELEASE`，再运行 `npm run build:release`。脚本校验 APK 的 SHA-256，并生成含许可证和校验清单的网站包。
- **构建客户端**　Android 工具链和真机验收步骤见 [Android 开发指南](android/README.md)。维护者可在 main 分支手动运行 [Build installers](https://github.com/W-World-Labs/audio-science/actions/workflows/packages.yml)，选择 `publish`，按 Android 的 `versionName` 发布三个平台的安装包。

## 许可证

项目源码使用 [MIT 许可证](LICENSE)。npm 依赖、Gradle Wrapper 与 FFmpeg 的许可说明见[第三方声明](THIRD_PARTY_NOTICES.md)。
