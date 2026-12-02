# Audio Science

[简体中文](README.zh-CN.md) · **English**

Explore how sound changes in frequency and intensity, right in your browser. Hum a note and watch its dominant frequency rise with your pitch, or open a recording and explore the same passage as a waveform, a 2D waterfall, and a 3D spectrum.

**[Open the analyzer](https://audio.myfastools.com/)** · [Download a client](https://github.com/W-World-Labs/audio-science/releases/latest) · [Upload analysis API](docs/openapi.json)

![The running analyzer switches from a 3D spectrum to a 2D waterfall while a local frequency sweep continues playing.](docs/spectrum-demo.gif)

*Recorded in the browser. Follow the peaks in the 3D spectrum, then watch their paths in the 2D waterfall as the same synthesized sweep continues playing.* [View the still image](docs/spectrum-preview.png)

[![GitHub Actions build status](https://github.com/W-World-Labs/audio-science/actions/workflows/packages.yml/badge.svg?branch=main)](https://github.com/W-World-Labs/audio-science/actions/workflows/packages.yml)

## Try it

1. Open the analyzer, choose the microphone (麦克风), and select **开始采集** to start capture. Allow microphone access when your browser asks.
2. Hum a steady note and slowly raise your pitch. Watch the dominant frequency and switch between the 2D and 3D views to compare the same spectral history.
3. To explore a recording, switch the input to **音频文件** and choose a local audio file.

Microphone capture, recording playback, and local file analysis run in your browser. A file is sent to the server only when you select it under **上传分析** (upload analysis) and click **开始分析** (start analysis). Microphone access requires HTTPS or localhost.

## Downloads

Each client opens the online analyzer over HTTPS and requires an internet connection. These links point to the latest release.

| Platform | Download | Installation |
| --- | --- | --- |
| Windows | [Setup EXE](https://github.com/W-World-Labs/audio-science/releases/latest/download/AudioScience-Windows-Setup.exe) | Requires Microsoft Edge. Run the installer and open Audio Science from Start. The installer is unsigned. |
| Android 8.0+ | [Signed APK](https://github.com/W-World-Labs/audio-science/releases/latest/download/AudioScience-Android.apk) | Download and install the APK. Earlier debug builds use a different signing certificate. |
| iPhone / iPad | [Home Screen Web Clip](https://github.com/W-World-Labs/audio-science/releases/latest/download/AudioScience-iOS.mobileconfig) | Download in Safari, install the profile in Settings, then open Audio Science from the Home Screen. |
| Native iOS client, iOS 16+ | [IPA for re-signing](https://github.com/W-World-Labs/audio-science/releases/latest/download/AudioScience-iOS-resign.ipa) | Re-sign with your Apple certificate and a provisioning profile that covers your device before installing. |

[Installation and verification guide (Chinese)](deploy/installers.md) · [SHA-256 checksums](https://github.com/W-World-Labs/audio-science/releases/latest/download/SHA256SUMS)

## What you can measure

| Input | What you get |
| --- | --- |
| Microphone | Live waveform, spectrum, dominant frequency, and estimated pitch. Record and replay audio, select frequency bands, or estimate your input chain’s usable range with speech, taps, or a sweep. |
| Local audio file | Inspect the spectrum during playback. The 2D and 3D views share the same history. |
| External FFT device | Receive spectral frames over WebSocket, HTTP polling, or Web Serial in supported browsers. Frames can include a sample rate and label. |
| Upload analysis | FFmpeg decodes WAV, MP3, FLAC, OGG, M4A, WebM, and other supported formats. Export RMS, peak dBFS, crest factor, dominant frequency, waveform, and spectrogram as JSON. The limit is 25 MiB and 60 seconds per file. Temporary files are deleted after processing. |

**Reading the scales.** The live spectrum shows relative intensity from 0 to 255. Uploaded reports use dBFS, referenced to digital full scale. Measuring environmental sound pressure in dB SPL requires calibrated equipment. For chords or sounds with strong harmonics, the pitch estimate can land on an overtone.

<details>
<summary>Sampling, device protocols, and API limits</summary>

- The live spectrum uses the source sample rate and FFT length, up to the Nyquist frequency. Capture updates up to 30 times per second. History is measured in frames and resets when you change the band, scale, FFT length, or history length.
- Device frames accept the fields `frequencyData`, `bins`, `data`, `values`, or `spectrum`. HTTP requests and WebSocket connection attempts time out after 8 seconds. HTTP polling stops after three consecutive failures. Serial input accepts one JSON object per line with a 1 MiB frame buffer limit.
- Upload analysis mixes the first audio track down to 48 kHz mono. It uses a 4096-point Hann window, samples up to 240 evenly spaced frames, and displays 256 frequency groups. Brief transients can fall between frames, and stereo signals in opposite phase can cancel during mixing.
- The API handles two concurrent jobs and up to eight requests per IP per minute. Metadata reads time out after 5 seconds and decoding after 20 seconds. See the [OpenAPI specification](docs/openapi.json).

</details>

## Local development

Use Node.js 22.18 or later. The frontend uses React, TypeScript, Vite, and Three.js. From the project root, run the following commands and open the local URL printed by Vite.

```bash
npm ci
npm run dev
```

For upload analysis, install FFmpeg with both `ffmpeg` and `ffprobe` on your PATH. Run `npm run start:api` in a second terminal. Vite proxies `/api` requests to the local backend.

```bash
npm run lint
npm test
npm run build
```

After building, run `npm run test:browser` with Playwright and Chromium installed. If Playwright is installed elsewhere, set `PLAYWRIGHT_MODULE` to its `index.mjs` path.

## Build and deploy

- **Host the website and API.** The [deployment guide (Chinese)](deploy/README.md) covers static files, reverse proxying, the systemd unit, and optional telemetry.
- **Package the website with an Android download.** Fill in the [APK metadata](deploy/android-release.json), set `AUDIO_SCIENCE_ANDROID_APK` and `AUDIO_SCIENCE_ANDROID_RELEASE` to the local APK and metadata paths, then run `npm run build:release`. The script checks the APK’s SHA-256 and includes licenses and checksums in the website package.
- **Build the clients.** The [Android guide (Chinese)](android/README.md) covers the toolchain and device checks. Maintainers can run [Build installers](https://github.com/W-World-Labs/audio-science/actions/workflows/packages.yml) on main and select `publish` to release all three platforms using the Android `versionName`.

## License

The project source is available under the [MIT License](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for npm dependencies, the Gradle Wrapper, and FFmpeg.
