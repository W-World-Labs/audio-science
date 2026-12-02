# Audio Science Android

Android 8.0+ 的轻量 WebView 壳，直接加载 `https://audio.myfastools.com/`，网页更新后 App 同步更新。无需改动服务器，无第三方 Android 运行时依赖。

支持网页麦克风采集/录音、文件选择、JSON 等 Blob 文件的系统另存为（上限 16 MiB）、网页返回、横竖屏和前台屏幕常亮。麦克风仅授权给该 HTTPS 来源；其他 HTTPS 链接交给浏览器，明文 HTTP 不开放。切到后台（包括打开系统文件窗口）停止采集及播放，返回后需手动重新开始。权限弹窗在后台才返回的采集流也会被释放。

需要联网；没有离线网页、后台/锁屏录音和原生 USB 串口支持。外部 FFT 的 WebSocket/HTTP 接入继续受 HTTPS 页面的混合内容及跨域规则限制。实际麦克风、录音格式和 3D 性能需要安卓真机验收。

## 构建

需要 JDK 17、Android SDK 36 / Build Tools 36，设置 `JAVA_HOME` 和 `ANDROID_HOME`，或在本目录的未跟踪 `local.properties` 中配置 `sdk.dir`。

```bash
cd android
./gradlew :app:assembleDebug :app:lintDebug
```

APK 位于 `app/build/outputs/apk/debug/app-debug.apk`。这是开发签名的安装测试包；正式分发前使用受控的发布签名，签名文件不能提交进仓库。

## 签名与验证

`AUDIO_SCIENCE_DEBUG_KEYSTORE` 保留受控测试签名入口。正式签名、与已安装版本的签名兼容及真机验收仍需独立验证。网站包保留同次 CI APK 下载入口；不能用本机 APK 冒充 CI 产物。安装/部署约定见 [../deploy/README.md](../deploy/README.md)。

保留的 wrapper JAR 是官方 Gradle 9.3.1 bootstrap，SHA-256 为 `b3a875ddc1f044746e1b1a55f645584505f4a10438c1afea9f15e92a7c42ec13`。它使用 Apache-2.0；完整 LICENSE 和 NOTICE 位于 `gradle/wrapper/`。显式运行 wrapper 时才下载 Gradle 9.8.1，分发 ZIP 的官方 SHA-256 已固定在 `gradle-wrapper.properties`。Android Gradle Plugin 保持 9.4.1，无应用库依赖。

源码保留官方 Audio Science HTTPS 来源 allowlist；自行部署时需审阅并调整 `MainActivity.java` 及其桥接测试。CI 只有实际成功后才能证明对应源码的编译、Lint 与签名检查；不代表模拟器、真机麦克风或性能验收。

网页桥接回归测试复用本机 Playwright，不向产品添加依赖：

```bash
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs node android/test-webview.mjs
```

## 真机验收

1. 安装 APK，检查首页、竖屏/横屏、2D/3D 切换及返回键。
2. 开始麦克风采集，分别验证拒绝和允许授权、波形/频谱及录音回放。
3. 切换到后台，确认麦克风占用解除；回到前台重新开始。
4. 选择本地音频，验证文件分析及上传分析；点击下载 JSON，选择保存位置并核对文件内容。
5. 断网打开 App，检查重试页面，恢复网络后重试。
