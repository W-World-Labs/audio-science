import assert from 'node:assert/strict';
import test from 'node:test';
import { createSpectrumLayout, reduceSpectrum } from '../src/utils/spectrumLayout.ts';
import { detectDominantFrequency, frequencyToPitch } from '../src/utils/pitchDetection.ts';
import { parseSpectrumPayload } from '../src/utils/externalSpectrumProtocol.ts';
import { loadAppPreferences, saveAppPreferences } from '../src/utils/appPreferences.ts';
import { loadCalibrationPresets, saveCalibrationPresets } from '../src/utils/calibrationProfiles.ts';
import { analyzeCalibrationCapture, getCalibrationMode } from '../src/utils/audioCalibration.ts';

test('external FFT lengths and sample rates place a 1 kHz tone at the correct frequency', () => {
  for (const [count, sampleRate] of [[256, 32000], [1024, 48000], [4096, 44100]]) {
    const frame = new Uint8Array(count);
    const peakBin = Math.round(1000 * 2 * count / sampleRate);
    frame[peakBin] = 255;
    const layout = createSpectrumLayout(count, sampleRate, 0, 24000, false);
    assert.equal(layout.maxFrequency, Math.min(24000, sampleRate / 2));
    const reduced = reduceSpectrum(frame, layout);
    const index = reduced.indexOf(255);
    assert.ok(index >= 0);
    const group = layout.bins[index];
    const displayedHz = (group.z / 150 + 0.5) * layout.maxFrequency;
    assert.ok(Math.abs(displayedHz - 1000) <= sampleRate / (2 * count) * (group.end - group.start));
    assert.ok(layout.bins.length <= 512);
  }
});

test('log frequency coordinates are finite and bounded; out-of-band ranges are empty', () => {
  for (const [min, max] of [[0, 24000], [20, 60], [20000, 40000]]) {
    const layout = createSpectrumLayout(4096, 44100, min, max, true);
    for (const bin of layout.bins) {
      assert.ok(Number.isFinite(bin.z) && bin.z >= -75 && bin.z <= 75);
      assert.ok(bin.start >= 0 && bin.end <= 4096);
    }
  }
  assert.equal(createSpectrumLayout(1024, 16000, 16000, 24000, true).bins.length, 0);
  assert.equal(createSpectrumLayout(0, 48000, 20, 24000, true).bins.length, 0);
});

test('spectrum reduction preserves peaks rather than averaging them away', () => {
  const data = new Uint8Array(8192);
  data[1234] = 255;
  data[8191] = 200;
  const reduced = reduceSpectrum(data, createSpectrumLayout(data.length, 48000, 0, 24000, false));
  assert.equal(Math.max(...reduced), 255);
  assert.equal(reduced.at(-1), 200);
});

test('silence, low noise and invalid pitch inputs do not produce fabricated notes', () => {
  assert.equal(detectDominantFrequency(new Uint8Array(4096), 48000), 0);
  assert.equal(detectDominantFrequency(new Uint8Array(4096).fill(20), 48000), 0);
  assert.equal(detectDominantFrequency(new Uint8Array(), 48000), 0);
  assert.equal(detectDominantFrequency(new Uint8Array(16), NaN), 0);
  assert.equal(frequencyToPitch(0), null);
  assert.equal(frequencyToPitch(440).fullName, 'A4');
  const data = new Uint8Array(2400);
  data[43] = 100; data[44] = 200; data[45] = 100;
  assert.equal(detectDominantFrequency(data, 48000), 440);
});

test('calibration uses the same FFT bin spacing as the displayed spectra', () => {
  const mode = getCalibrationMode('voice');
  assert.ok(mode);
  const frame = new Uint8Array(1024);
  frame[100] = 100;
  const result = analyzeCalibrationCapture(Array.from({ length: 6 }, () => frame), 48000, mode);
  assert.equal(result?.peakFrequency, Math.round(100 * (48000 / 2) / 1024));
});

test('device payload aliases, normalized amplitudes and unknown metadata remain compatible', () => {
  const frame = parseSpectrumPayload({ bins: [0, 0.5, 1], sampleRate: 16000, extra: true });
  assert.deepEqual([...frame.frequencyData], [0, 128, 255]);
  assert.equal(frame.sampleRate, 16000);
  const nested = parseSpectrumPayload({ fft: { data: [0, 128, 255], sampleRate: 32000 }, name: 'Device' });
  assert.deepEqual([...nested.frequencyData], [0, 128, 255]);
  assert.equal(nested.label, 'Device');
  assert.throws(() => parseSpectrumPayload({ bins: [NaN] }));
});

test('corrupted preferences and unavailable browser storage do not break startup', () => {
  const previous = globalThis.window;
  try {
    globalThis.window = { localStorage: {
      getItem: () => JSON.stringify({ externalHttpUrl: 42, preferredInputSource: 'invalid', externalHttpPollMs: -1 }),
      setItem: () => { throw new Error('QuotaExceededError'); },
    } };
    assert.deepEqual(loadAppPreferences(), {});
    assert.doesNotThrow(() => saveAppPreferences({ preferredInputSource: 'microphone' }));
    assert.doesNotThrow(() => saveCalibrationPresets([]));
    window.localStorage.getItem = () => '[{"min":20,"max":10}]';
    assert.deepEqual(loadCalibrationPresets(), []);
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});
