# 自行部署

安装 Node.js、FFmpeg 和 ffprobe，按项目 README 构建网站包。在 `.release/` 中运行 `sha256sum -c SHA256SUMS`，然后将包放到自己的发布目录。反向代理通过 HTTPS 提供 `public/` 静态文件，并将 `/api/*` 转发到后端监听的本机端口。根据安装路径调整示例 systemd 单元。

通过 `/api/health` 检查后端，通过 `/release.json` 核对静态版本，并核对下载 APK 的 SHA-256。可选的服务端遥测使用自己的 `W_RADAR_ENDPOINT` 和 `W_RADAR_CODE`，设置 `W_RADAR_ENABLED=false` 可关闭。

安装 Android 测试包前，用 `apksigner verify --verbose --print-certs` 核验签名。升级时与已安装应用的证书核对，再用 `adb install -r` 安装到所选设备。
