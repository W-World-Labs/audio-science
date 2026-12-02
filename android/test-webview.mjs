import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(path.resolve(process.env.PLAYWRIGHT_MODULE)).href : 'playwright');
const script = await readFile(new URL('app/src/main/assets/webview.js', import.meta.url), 'utf8');
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://audio.myfastools.com/**', route => route.fulfill({
    contentType: 'text/html', body: '<html><body><audio></audio></body></html>',
  }));
  await page.goto('https://audio.myfastools.com/');
  await page.evaluate(() => {
    window.pendingCaptures = [];
    navigator.mediaDevices.getUserMedia = () => new Promise(resolve => pendingCaptures.push(resolve));
    const audio = new AudioContext();
    window.makeStream = () => audio.createMediaStreamDestination().stream;
  });
  await page.addScriptTag({ content: script });
  // Deliver a MessagePort as Android's origin-targeted postWebMessage does.
  await page.evaluate(() => {
    window.downloads = [];
    const channel = new MessageChannel();
    channel.port1.onmessage = event => downloads.push(JSON.parse(event.data));
    window.postMessage('audio-science-download-port', location.origin, [channel.port2]);
  });
  await page.waitForTimeout(50);
  await page.evaluate(() => {
    const url = URL.createObjectURL(new Blob(['{"frequency":440}'], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'audio-science-analysis.json';
    link.click();
    URL.revokeObjectURL(url);
  });
  await page.waitForFunction(() => downloads.length === 1);
  const file = await page.evaluate(() => downloads[0]);
  assert.equal(file.name, 'audio-science-analysis.json');
  assert.equal(file.type, 'application/json');
  assert.equal(Buffer.from(file.data, 'base64').toString(), '{"frequency":440}');
  // A physical click on a link follows the same save path exactly once.
  await page.evaluate(() => {
    const link = document.createElement('a');
    link.textContent = 'save';
    link.href = URL.createObjectURL(new Blob(['second']));
    document.body.append(link);
  });
  await page.getByText('save', { exact: true }).click();
  await page.waitForFunction(() => downloads.length === 2);
  assert.equal(await page.evaluate(() => atob(downloads[1].data)), 'second');

  // Backgrounding stops the stream and notifies the existing capture hook.
  await page.evaluate(async () => {
    const capture = navigator.mediaDevices.getUserMedia({ audio: true });
    pendingCaptures.shift()(makeStream());
    window.stream = await capture;
    window.ended = 0;
    stream.getTracks()[0].addEventListener('ended', () => ended++);
    window.__audioSciencePause();
  });
  assert.equal(await page.evaluate(() => stream.getTracks()[0].readyState), 'ended');
  assert.equal(await page.evaluate(() => ended), 1);
  // Permission can resolve after onPause; this stream must be stopped too.
  assert.equal(await page.evaluate(async () => {
    const capture = navigator.mediaDevices.getUserMedia({ audio: true }).catch(error => error.name);
    const late = makeStream();
    pendingCaptures.shift()(late);
    return (await capture) === 'AbortError' && late.getTracks()[0].readyState === 'ended';
  }), true);
  assert.equal(await page.evaluate(async () => {
    window.__audioScienceResume();
    const capture = navigator.mediaDevices.getUserMedia({ audio: true });
    pendingCaptures.shift()(makeStream());
    const next = await capture;
    const live = next.getTracks()[0].readyState === 'live';
    window.__audioSciencePause();
    return live;
  }), true);
  assert.deepEqual(errors, []);
  console.log('WebView integration passed: blob exports, click handling, foreground lifecycle, late microphone permission.');
} finally {
  await browser.close();
}
