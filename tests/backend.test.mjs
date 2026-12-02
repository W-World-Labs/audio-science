import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { fft, analyzeSamples } from '../server/analysis.mjs';
import { createAudioServer } from '../server/server.mjs';

export function makeWav({ frequency = 440, amplitude = 0.5, sampleRate = 44100, seconds = 1, channels = 1 } = {}) {
  const count = Math.round(sampleRate * seconds);
  const wav = Buffer.alloc(44 + count * 2 * channels);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(channels, 22);
  wav.writeUInt32LE(sampleRate, 24); wav.writeUInt32LE(sampleRate * channels * 2, 28);
  wav.writeUInt16LE(channels * 2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36);
  wav.writeUInt32LE(count * channels * 2, 40);
  for (let i = 0; i < count; i += 1) {
    const sample = Math.round(Math.sin(i * 2 * Math.PI * frequency / sampleRate) * amplitude * 32767);
    for (let channel = 0; channel < channels; channel += 1) wav.writeInt16LE(sample, 44 + (i * channels + channel) * 2);
  }
  return wav;
}

async function withServer(callback, options = {}) {
  const tempRoot = await mkdtemp(path.join(tmpdir(), 'audio-science-test-'));
  const server = createAudioServer({ tempRoot, ...options });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await callback(base, tempRoot); }
  finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); await rm(tempRoot, { recursive: true, force: true }); }
}

async function assertClean(directory) {
  for (let i = 0; i < 50; i += 1) {
    if ((await readdir(directory)).length === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.deepEqual(await readdir(directory), []);
}

test('FFT agrees with direct DFT for arbitrary small signals', () => {
  const source = [0.3, -0.1, 0.8, 0.2, -0.4, 0.6, 0.1, -0.8];
  const real = Float64Array.from(source), imaginary = new Float64Array(source.length);
  fft(real, imaginary);
  for (let k = 0; k < source.length; k += 1) {
    const expectedReal = source.reduce((sum, x, n) => sum + x * Math.cos(-2 * Math.PI * k * n / source.length), 0);
    const expectedImaginary = source.reduce((sum, x, n) => sum + x * Math.sin(-2 * Math.PI * k * n / source.length), 0);
    assert.ok(Math.abs(real[k] - expectedReal) < 1e-12);
    assert.ok(Math.abs(imaginary[k] - expectedImaginary) < 1e-12);
  }
});

test('digital level and spectrum match an analytical bin-centered sine; silence has no pitch', () => {
  const frequency = 48000 / 4096 * 40;
  const signal = Float32Array.from({ length: 48000 }, (_, i) => 0.5 * Math.sin(2 * Math.PI * frequency * i / 48000));
  const result = analyzeSamples(signal);
  assert.ok(Math.abs(result.levels.rmsDbfs - 20 * Math.log10(0.5 / Math.sqrt(2))) < 0.02);
  assert.ok(Math.abs(result.levels.peakDbfs - 20 * Math.log10(0.5)) < 0.01);
  assert.ok(Math.abs(result.spectrum.dbfs[40] - 20 * Math.log10(0.5)) < 0.01);
  assert.ok(Math.abs(result.dominantFrequencyHz - frequency) < 0.01);
  const silence = analyzeSamples(new Float32Array(4800));
  assert.equal(silence.dominantFrequencyHz, null);
  assert.equal(silence.levels.rmsDbfs, null);
  assert.equal(silence.levels.peakDbfs, null);
  assert.throws(() => analyzeSamples(new Float32Array([NaN])));
});

test('real FFmpeg upload analyzes stereo 44.1k WAV and deletes temporary data', async () => {
  await withServer(async (base, tempRoot) => {
    const response = await fetch(`${base}/api/analyze`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' },
      body: makeWav({ channels: 2 }) });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.schemaVersion, 1);
    assert.equal(result.source.sampleRate, 44100);
    assert.equal(result.source.channels, 2);
    assert.equal(result.analysis.sampleRate, 48000);
    assert.ok(Math.abs(result.durationSeconds - 1) < 0.001);
    assert.ok(Math.abs(result.dominantFrequencyHz - 440) < 1);
    assert.ok(result.spectrogram.rows.every((row) => row.length === 256));
    assert.ok(result.spectrum.dbfs.every(Number.isFinite));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    await assertClean(tempRoot);
  });
});

test('unsupported files, empty bodies, cross-origin uploads, methods and size limits fail explicitly', async () => {
  await withServer(async (base, tempRoot) => {
    const upload = (body, headers = {}) => fetch(`${base}/api/analyze`, { method: 'POST', headers: { 'Content-Type': 'audio/wav', ...headers }, body });
    assert.equal((await fetch(`${base}/api/analyze`)).status, 405);
    assert.equal((await upload('', {})).status, 400);
    assert.equal((await upload('not audio')).status, 422);
    assert.equal((await upload('x', { Origin: 'https://foreign.test' })).status, 403);
    assert.equal((await upload('x', { 'Content-Type': 'text/plain' })).status, 415);
    assert.equal((await upload(Buffer.alloc(4097))).status, 413);
    await assertClean(tempRoot);
  }, { maxUploadBytes: 4096 });
});

test('chunked oversized upload returns 413 and removes its temporary file', async () => {
  await withServer(async (base, tempRoot) => {
    const status = await new Promise((resolve, reject) => {
      const request = http.request(`${base}/api/analyze`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' } }, (response) => {
        response.resume(); resolve(response.statusCode);
      });
      request.on('error', reject);
      request.write(Buffer.alloc(1000));
      request.end(Buffer.alloc(1000));
    });
    assert.equal(status, 413);
    await assertClean(tempRoot);
  }, { maxUploadBytes: 1024 });
});

test('busy and rate-limited requests do not invoke a decoder', async () => {
  await withServer(async (base, tempRoot) => {
    const response = await fetch(`${base}/api/analyze`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: 'x' });
    assert.equal(response.status, 503);
    assert.deepEqual(await readdir(tempRoot), []);
  }, { maxConcurrent: 0 });
  await withServer(async (base) => {
    const upload = () => fetch(`${base}/api/analyze`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: 'invalid' });
    assert.equal((await upload()).status, 422);
    assert.equal((await upload()).status, 429);
    assert.equal((await fetch(`${base}/api/health`)).status, 200);
  }, { perMinute: 1 });
});

test('audio over 60 seconds is rejected instead of silently truncated', async () => {
  await withServer(async (base, tempRoot) => {
    const response = await fetch(`${base}/api/analyze`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' },
      body: makeWav({ sampleRate: 8000, seconds: 61 }) });
    assert.equal(response.status, 422);
    assert.equal((await response.json()).error.code, 'duration_limit');
    await assertClean(tempRoot);
  });
});

test('OpenAPI documents the video container types accepted by the implementation', async () => {
  const specification = JSON.parse(await readFile(new URL('../docs/openapi.json', import.meta.url), 'utf8'));
  const content = specification.paths['/api/analyze'].post.requestBody.content;
  for (const type of ['video/webm', 'video/mp4']) assert.ok(content[type], `${type} is documented`);
});
