import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { createAudioServer } from '../server/server.mjs';
const api = createAudioServer();
await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));

// Reuse an operator-installed Playwright without adding it to the product's dependencies.
const playwright = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(path.resolve(process.env.PLAYWRIGHT_MODULE)).href : 'playwright');
const root = fileURLToPath(new URL('../', import.meta.url));
const harness = await build({
  stdin: {
    contents: `
      import { StrictMode, useEffect } from 'react';
      import { createRoot } from 'react-dom/client';
      import { useAudioCapture } from './src/hooks/useAudioCapture';
      import { useExternalSpectrumCapture } from './src/hooks/useExternalSpectrumCapture';
      import { SpectrogramCanvas } from './src/components/SpectrogramCanvas';
      import { WaveformOverlay } from './src/components/WaveformOverlay';
      import * as THREE from 'three';
      window.meshes = new Set();
      window.lastMemory = {};
      THREE.Scene.prototype.onAfterRender = function(renderer) {
        this.traverse(object => { if (object instanceof THREE.Mesh) window.meshes.add(object); });
        window.lastMemory = { ...renderer.info.memory };
      };
      function Probe() {
        const capture = useAudioCapture();
        const external = useExternalSpectrumCapture();
        useEffect(() => { window.capture = capture; window.external = external; });
        return null;
      }
      const probe = createRoot(document.getElementById('probe'));
      probe.render(<StrictMode><Probe /></StrictMode>);
      window.unmountProbe = () => probe.unmount();
      const plot = createRoot(document.getElementById('plot'));
      window.updatePlot = (options = {}) => plot.render(<StrictMode><SpectrogramCanvas
        frequencyData={new Uint8Array(1024).fill(100)} isCapturing={true}
        historyLength={50} sampleRate={32000} {...options} /></StrictMode>);
      const waveform = createRoot(document.getElementById('waveform'));
      window.updateWaveform = (data) => waveform.render(<StrictMode><WaveformOverlay timeDomainData={data} /></StrictMode>);
    `,
    resolveDir: root, sourcefile: 'browser-probe.tsx', loader: 'tsx',
  },
  bundle: true, write: false, format: 'iife', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"development"' },
});
const browser = await playwright.chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('https://audio-science.test/**', (route) => route.fulfill({
    contentType: 'text/html',
    body: '<div id="probe"></div><div id="waveform"></div><div id="plot" style="position:relative;width:800px;height:600px"></div>',
  }));
  await page.goto('https://audio-science.test/');
  await page.evaluate(() => {
    window.pendingMicrophones = [];
    window.testStreams = [];
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: () => new Promise((resolve) => window.pendingMicrophones.push(resolve)),
    });
    window.resolveMicrophone = () => {
      const context = new AudioContext();
      const oscillator = context.createOscillator();
      oscillator.frequency.value = 440;
      const destination = context.createMediaStreamDestination();
      oscillator.connect(destination);
      oscillator.start();
      void context.resume();
      const stream = destination.stream;
      window.testStreams.push(stream);
      window.pendingMicrophones.shift()(stream);
    };
  });
  await page.addScriptTag({ content: harness.outputFiles[0].text });
  await page.waitForFunction(() => window.capture && window.external);

  await page.evaluate(() => { window.startResult = window.capture.startMicrophoneCapture(); });
  await page.waitForFunction(() => window.capture.isStarting);
  await page.evaluate(() => { window.capture.stopCapture(); window.resolveMicrophone(); });
  assert.equal(await page.evaluate(() => window.startResult), false);
  await page.waitForFunction(() => !window.capture.isStarting && !window.capture.isCapturing);
  assert.equal(await page.evaluate(() => window.testStreams[0].getAudioTracks()[0].readyState), 'ended');

  // A newer microphone request must survive a late result from an older one.
  await page.evaluate(() => {
    window.firstStart = window.capture.startMicrophoneCapture();
    window.secondStart = window.capture.startMicrophoneCapture();
    window.resolveMicrophone();
    window.resolveMicrophone();
  });
  assert.deepEqual(await page.evaluate(async () => [await window.firstStart, await window.secondStart]), [false, true]);
  await page.waitForFunction(() => window.capture.isCapturing && window.capture.frequencyData);
  assert.equal(await page.evaluate(() => window.testStreams[1].getAudioTracks()[0].readyState), 'ended');
  assert.equal(await page.evaluate(() => window.testStreams[2].getAudioTracks()[0].readyState), 'live');
  await page.waitForFunction(() => window.capture.frequencyData?.some((value) => value > 30), null, { timeout: 5000 });

  assert.equal(await page.evaluate(() => window.capture.startRecording()), true);
  await page.waitForFunction(() => window.capture.isRecording);
  await page.waitForTimeout(150);
  await page.evaluate(() => window.capture.stopCapture());
  await page.waitForFunction(() => !!window.capture.recordedAudioUrl);
  const recordedSize = await page.evaluate(async () => (await (await fetch(window.capture.recordedAudioUrl)).blob()).size);
  assert.ok(recordedSize > 0, 'stopping capture preserves final recording data');
  await page.evaluate(() => window.capture.clearRecording());
  await page.waitForFunction(() => !window.capture.recordedAudioUrl);

  await page.evaluate(() => {
    window.WebSocket = class { close() {} };
    window.socketResult = window.external.startWebSocketCapture({ url: 'wss://device.test/fft' });
  });
  await page.waitForFunction(() => window.external.isConnecting);
  await page.evaluate(() => window.external.stopCapture());
  assert.equal(await page.evaluate(() => window.socketResult), false);
  await page.waitForFunction(() => !window.external.isConnecting);

  await page.evaluate(() => {
    window.fetch = async () => { throw new Error('device offline'); };
    window.external.startHttpPollingCapture({ url: 'https://device.test/fft', pollMs: 120 });
  });
  await page.waitForFunction(() => window.external.error?.includes('连续失败 3 次'));
  assert.equal(await page.evaluate(() => window.external.isCapturing), false);

  // Accelerate only the documented 8-second deadlines, leaving polling intervals intact.
  await page.evaluate(() => {
    const schedule = window.setTimeout.bind(window);
    window.setTimeout = (callback, delay, ...args) => schedule(callback, delay === 8000 ? 20 : delay, ...args);
    window.socketResult = window.external.startWebSocketCapture({ url: 'wss://device.test/fft' });
  });
  assert.equal(await page.evaluate(() => window.socketResult), false);
  await page.waitForFunction(() => window.external.error?.includes('连接超时'));
  await page.evaluate(() => {
    window.fetch = (_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    });
    window.external.startHttpPollingCapture({ url: 'https://device.test/stalled', pollMs: 120 });
  });
  await page.waitForFunction(() => window.external.error?.includes('请求超时（连续失败 3 次'));

  // An opening serial port is closed if Stop wins the race with open().
  await page.evaluate(() => {
    window.portClosed = 0;
    Object.defineProperty(navigator, 'serial', { value: {
      requestPort: async () => ({
        open: () => window.failPortOpen ? Promise.reject(new Error('port unavailable'))
          : new Promise((resolve) => { window.finishOpen = resolve; }),
        close: async () => { window.portClosed += 1; },
      }),
    } });
    window.serialResult = window.external.startSerialCapture({ baudRate: 115200 });
  });
  await page.waitForFunction(() => !!window.finishOpen);
  await page.evaluate(() => { window.external.stopCapture(); window.finishOpen(); });
  assert.equal(await page.evaluate(() => window.serialResult), false);
  assert.equal(await page.evaluate(() => window.portClosed), 1);
  await page.evaluate(() => { window.failPortOpen = true; });
  assert.equal(await page.evaluate(() => window.external.startSerialCapture({ baudRate: 115200 })), false);
  await page.waitForFunction(() => window.external.error === 'port unavailable');

  await page.evaluate(() => {
    const data = new Uint8Array(100);
    data.fill(0, 0, 50);
    data.fill(255, 50);
    window.updateWaveform(data);
  });
  await page.waitForTimeout(100);
  const polarity = await page.evaluate(() => {
    const canvas = document.querySelector('#waveform canvas');
    const context = canvas.getContext('2d');
    const pixel = (x, y) => [...context.getImageData(x, y, 1, 1).data];
    return {
      leftTop: pixel(10, 2), leftBottom: pixel(10, canvas.height - 2),
      rightTop: pixel(canvas.width - 10, 2), rightBottom: pixel(canvas.width - 10, canvas.height - 2),
    };
  });
  const cyan = (pixel) => pixel[3] > 100 && pixel[1] > 80 && pixel[2] > 150;
  assert.equal(cyan(polarity.leftBottom), true, 'minimum byte values stay at the bottom');
  assert.equal(cyan(polarity.rightTop), true, 'maximum byte values rise to the top');
  assert.equal(cyan(polarity.leftTop), false);
  assert.equal(cyan(polarity.rightBottom), false);

  // Geometry and textures remain bounded across frames and scale changes.
  await page.evaluate(() => window.updatePlot());
  await page.waitForFunction(() => window.lastMemory.geometries > 0, null, { timeout: 5000 }).catch((error) => { console.error(errors); throw error; });
  for (let i = 0; i < 40; i += 1) {
    await page.evaluate(() => window.updatePlot());
    await page.waitForTimeout(10);
  }
  assert.equal(await page.evaluate(() => window.meshes.size), 1);
  const baselineMemory = await page.evaluate(() => window.lastMemory);
  for (const logScale of [false, true, false, true]) {
    await page.evaluate((logScale) => window.updatePlot({ logScale }), logScale);
    await page.waitForTimeout(100);
  }
  const finalMemory = await page.evaluate(() => window.lastMemory);
  assert.deepEqual(finalMemory, baselineMemory, 'changing scale releases old geometry and label textures');

  await page.evaluate(() => {
    window.rafRequests = 0;
    const nativeRequestAnimationFrame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => {
      window.rafRequests += 1;
      return nativeRequestAnimationFrame(callback);
    };
    window.updatePlot({ viewMode: '2d' });
  });
  await page.getByRole('img', { name: /^2D 瀑布/ }).waitFor({ state: 'visible' });
  assert.ok(await page.evaluate(() => { const c = document.querySelector('#plot canvas[aria-label]'); const pixel = c.getContext('2d').getImageData(350 * devicePixelRatio, 35 * devicePixelRatio, 1, 1).data; return pixel[0] !== 10 || pixel[1] !== 10 || pixel[2] !== 15; }), 'waterfall contains real spectrum colors');
  await page.waitForTimeout(100);
  const idleFrames = await page.evaluate(async () => {
    const count = window.rafRequests;
    await new Promise((resolve) => setTimeout(resolve, 120));
    return window.rafRequests - count;
  });
  assert.equal(idleFrames, 0, 'hidden WebGL view does not keep requesting animation frames in 2D mode');
  await page.evaluate(() => window.updatePlot({ frequencyData: null, isCapturing: false, frames: [new Uint8Array(256).fill(80), new Uint8Array(256).fill(160)], historyLength: 2, viewMode: '3d', logScale: false, durationSeconds: 2 }));
  await page.waitForTimeout(100);
  const resumedFrames = await page.evaluate(async () => {
    const count = window.rafRequests;
    await new Promise((resolve) => setTimeout(resolve, 120));
    return window.rafRequests - count;
  });
  assert.ok(resumedFrames > 0, 'returning to 3D resumes rendering');
  assert.ok(await page.evaluate(() => [...window.meshes].some(m => m.geometry.drawRange.count > 0 && m.geometry.getAttribute('position').array.some((v, i) => i % 3 === 1 && v > 0))), 'uploaded frames form a non-empty 3D surface without live capture');

  await page.evaluate(() => { window.startResult = window.capture.startMicrophoneCapture(); });
  await page.waitForFunction(() => window.capture.isStarting);
  await page.evaluate(() => { window.unmountProbe(); window.resolveMicrophone(); });
  assert.equal(await page.evaluate(() => window.startResult), false);
  assert.equal(await page.evaluate(() => window.testStreams.at(-1).getAudioTracks()[0].readyState), 'ended');
  assert.deepEqual(errors, []);
  console.log('PASS browser capture cancellation, replacement, recording finalization, transport cleanup and persistent geometry');
  await context.close();

  // Load the production build through browser routing, with no listening server or reserved port.
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 3 });
  const app = await mobile.newPage();
  const appErrors = [];
  app.on('pageerror', (error) => appErrors.push(error.message));
  await app.route('https://audio-science.test/**', async (route) => {
    const relative = new URL(route.request().url()).pathname.slice(1) || 'index.html';
    if (relative.startsWith('api/')) {
      const response = await fetch(`http://127.0.0.1:${api.address().port}/${relative}`, { method: route.request().method(), headers: { 'Content-Type': route.request().headers()['content-type'] || 'audio/wav' }, body: route.request().postDataBuffer() });
      await route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text() }); return;
    }
    const file = path.join(root, 'dist', relative);
    const contentType = relative.endsWith('.js') ? 'text/javascript' : relative.endsWith('.css') ? 'text/css'
      : relative.endsWith('.svg') ? 'image/svg+xml' : 'text/html';
    await route.fulfill({ contentType, body: await readFile(file) });
  });
  await app.goto('https://audio-science.test/');
  await app.getByRole('heading', { name: 'Audio Science' }).waitFor();
  assert.match(await app.title(), /Audio Science/);
  assert.equal(await app.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await app.getByTitle(/适合现场采集/).click();
  await app.getByRole('button', { name: /音频文件.*直接分析/ }).click();
  await app.getByRole('button', { name: '选择文件', exact: true }).waitFor();
  assert.equal(await app.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const sampleRate = 44100;
  const samples = sampleRate * 2;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24); wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i += 1) wav.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 440 / sampleRate) * 12000), 44 + i * 2);
  await app.locator('input[type=file]').setInputFiles({ name: 'tone-440.wav', mimeType: 'audio/wav', buffer: wav });
  await app.getByRole('button', { name: '停止', exact: true }).waitFor();
  await app.locator('.stats-inline').waitFor();
  await app.getByRole('button', { name: '停止', exact: true }).click();
  await app.getByRole('heading', { name: 'Audio Science' }).waitFor();
  assert.deepEqual(appErrors, []);
  console.log('PASS production build at 390 px / DPR 3, branding, source menu and real WAV file playback');
  await app.getByRole('button', { name: '上传分析', exact: true }).click();
  await app.locator('.upload-analysis input[type=file]').setInputFiles({ name: 'tone-440.wav', mimeType: 'audio/wav', buffer: wav });
  await app.getByRole('button', { name: '开始分析', exact: true }).click();
  await app.getByRole('button', { name: /下载.*JSON/ }).waitFor();
  const displayed = (await app.locator('.upload-analysis').innerText()).match(/主频估计\s+([\d.]+) Hz/);
  assert.ok(displayed && Math.abs(Number(displayed[1]) - 440) < 1);
  assert.equal(await app.locator('.analysis-plot').count(), 2);
  const uploaded = app.getByRole('group', { name: '上传结果频谱视图' });
  await app.locator('.uploaded-spectrogram').getByRole('img', { name: /^2D 瀑布/ }).waitFor({ state: 'visible' });
  await uploaded.getByRole('button', { name: '3D 频谱图', exact: true }).click();
  await app.locator('.uploaded-spectrogram').getByRole('img', { name: /^3D 频谱/ }).waitFor({ state: 'visible' });
  await uploaded.getByRole('button', { name: '2D 瀑布频谱图', exact: true }).click();
  await app.getByRole('button', { name: '关闭上传分析', exact: true }).click();
  const liveViews = app.getByRole('group', { name: '实时频谱视图' });
  await liveViews.getByRole('button', { name: '2D 瀑布频谱图', exact: true }).click();
  await app.locator('main').getByRole('img', { name: /^2D 瀑布/ }).waitFor({ state: 'visible' });
  await liveViews.getByRole('button', { name: '3D 频谱图', exact: true }).click();
  assert.deepEqual(appErrors, []);
  console.log('PASS mobile upload through real FFmpeg backend, 440Hz report and live/uploaded 3D/2D switching');
  await mobile.close();
} finally {
  await browser.close();
  await new Promise(resolve => api.close(resolve));
}
