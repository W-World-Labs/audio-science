所有客户端通过 HTTPS 加载 Audio Science 官网，需要联网。首次采集音频时，请按系统提示授予麦克风权限。

- **Windows** — 安装 Microsoft Edge 后运行 `AudioScience-Windows-Setup.exe`。从开始菜单打开 Audio Science。安装器未使用 Authenticode 签名。
- **iPhone / iPad** — 用 Safari 下载 `AudioScience-iOS.mobileconfig`，在「设置」中检查并安装描述文件，主屏幕会出现 Audio Science。该描述文件只包含一个可移除的 Web Clip。
- **原生 iOS 客户端** — `AudioScience-iOS-resign.ipa` 适用于 iOS 16+，需用自己的 Apple 证书及匹配设备的 provisioning profile 重新签名后安装。
- **Android** — 下载 `AudioScience-Android.apk` 安装，支持 Android 8.0+。这是使用项目发布密钥签名的 APK；之前安装的调试版使用不同证书。
- **完整性校验** — 下载所需文件及 `SHA256SUMS`，使用 `sha256sum` 或 PowerShell 的 `Get-FileHash -Algorithm SHA256` 对照摘要。
