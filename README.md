# Audio Science

浏览器里的实时音频分析工具：使用手机或电脑麦克风查看三维声谱图、时域波形和主频/音高，也可分析本地音频文件或接入外部 FFT 设备。

安卓安装包使用轻量 WebView 壳直接加载线上网页，构建方式与使用边界见 [android/README.md](android/README.md)。

## 使用与开发

Node.js 22.18+，React 19、TypeScript、Vite、Three.js。实时音频采集、分析与录音在浏览器本地进行；点击“上传分析”才将选中的文件发送到服务器。外部设备模式仅连接用户配置的接口。

```bash
npm ci
npm run start:api # 另开终端运行后端，需要 ffmpeg / ffprobe
npm run dev -- --host 127.0.0.1
npm run build
npm run lint
npm test
```

麦克风需要 HTTPS 或本机 localhost，以及用户授予的权限。手机通过局域网的普通 HTTP 地址访问时无法使用麦克风。Web Serial 的可用性取决于浏览器；不支持的设备可用 WebSocket / HTTP 数据源。生产地址：<https://audio.myfastools.com/>。

## 功能

- 麦克风与音频文件：FFT 频谱、3D 频谱图 / 2D 瀑布频谱图切换、实时波形、增益、主频/音高观察。切换视图保留同一段频谱历史，外部设备数据也支持两种视图。
- 麦克风录音、停止后回放；停止整个采集也保留最后一条录音。
- 频段预设、观察模板、语音/敲击/扫频的有效频段估计，校准档案和偏好本地保存。
- 外部 FFT：WebSocket、HTTP 轮询、Web Serial，接受既有 `frequencyData` / `bins` / `data` / `values` / `spectrum` JSON 字段及可选采样率和标签。
- HTTP 单次请求及 WebSocket 建连超时 8 秒。HTTP 连续三次失败后停止轮询，可手动重新连接。串口数据每行一个 JSON 对象，单帧缓冲上限 1 MiB。

频谱坐标使用数据源的真实采样率和 FFT 长度，并裁剪到 Nyquist 范围。切换频段、刻度、FFT 长度或历史长度时重新开始显示历史。采集更新最多 30 次/秒；历史长度表示采集帧数，不是固定秒数。

## 上传分析

支持 WAV、MP3、FLAC、OGG、M4A、WebM 等 FFmpeg 可解码音频，最多 25 MiB、60 秒。临时文件仅用于本次分析，完成、失败或取消后删除；不建立上传文件库。API 同时最多处理 2 个任务，每 IP 每分钟最多 8 次。解码超时 20 秒，元数据读取超时 5 秒。

服务将首个音轨混合为单声道 48 kHz，输出 RMS/峰值 dBFS、峰均比、近满幅采样比例、主频、频谱、声谱图及波形，可下载 JSON。上传结果同样支持 3D 旋转/缩放和 2D 瀑布切换；两种视图共用 256 个频率组的声谱数据，横轴/纵轴明确标注频率、时间及 dBFS。FFT 为 4096 点 Hann 窗，最多均匀选取 240 帧；可能遗漏很短的瞬态，立体声反相内容可能在混音时抵消。这些指标不是声压级、响度 LUFS 或 RT60。API 合同见 [docs/openapi.json](docs/openapi.json)。

## 测量边界

图中的 0–255 是浏览器 FFT 的相对强度；不能直接作为声压级 dB SPL。自动校准估计的是输入链路的有效频段，不是声级计标定。音高采用频谱峰值估计，复杂和弦/谐波可能识别为泛音。当前没有 RT60 混响测量，也没有网络测速功能；外部网络接口用于设备数据接入。

## 浏览器回归验证

`npm run test:browser` 使用已安装的 Playwright 和 Chromium，无需启动监听服务；测试通过浏览器路由加载正式构建及源代码探针。如果 Playwright 在其他工具目录，指定其入口路径：

```bash
npm run build
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs npm run test:browser
```

覆盖晚到的麦克风授权、采集替换/卸载、停止时录音保留、连接取消和失败退出、三维网格复用及纹理释放，以及 390px / DPR 3 的手机布局。音频测试使用浏览器合成音轨，不代表真实手机硬件或 iOS Safari 的验收。

## 自行部署与发布包

`deploy/audio-science.service` 是通用 systemd 示例，静态网页和 `/api/*` 入口需要由操作者自己的反向代理提供。配置自己的 Radar bootstrap URL、workspace 和项目标识；`index.html` 中的 Radar 地址和 workspace 仅是占位示例。后端在配置 `W_RADAR_ENDPOINT` 和 `W_RADAR_CODE` 后保留现有遥测能力，凭据应通过启动环境提供。

`npm run build:release` 保留网站、API、Android 下载入口和校验和打包能力。先从受审阅的 CI 获取 APK，并填写 `deploy/android-release.json` 所示的元数据格式。显式指定本地文件和元数据后运行：

```bash
AUDIO_SCIENCE_ANDROID_APK=/absolute/path/AudioScience-0.1.0-debug.apk \
AUDIO_SCIENCE_ANDROID_RELEASE=/absolute/path/android-release.json \
npm run build:release
```

脚本校验 APK SHA-256，复制锁定 React、React DOM、Scheduler、Three.js 的完整许可证及项目通知，再生成 `.release/SHA256SUMS`。缺少输入或不匹配会失败；Android 签名、实际浏览器/设备、编译产物的最终许可闭包和生产激活均需另行验收。FFmpeg 的编解码配置和 LGPL/GPL 等义务独立于项目 MIT 许可。

## 客户端安装包

从 [GitHub Releases](https://github.com/W-World-Labs/audio-science/releases) 下载 Windows、iOS 和 Android 客户端。各平台的安装及签名要求见[安装说明](deploy/installers.md)。维护者在 main 分支手动运行 Build installers 并勾选 publish 后，GitHub Actions 使用 Android versionName 创建同版本 Release。
