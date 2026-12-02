export const ANALYSIS_SAMPLE_RATE = 48000;
export const MAX_DURATION_SECONDS = 60;
const FFT_SIZE = 4096;
const FLOOR_DBFS = -100;

// In-place radix-2 FFT. A Hann window is applied by the caller.
export function fft(real, imaginary) {
  const size = real.length;
  for (let i = 1, j = 0; i < size; i += 1) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [real[i], real[j]] = [real[j], real[i]];
      [imaginary[i], imaginary[j]] = [imaginary[j], imaginary[i]];
    }
  }
  for (let length = 2; length <= size; length *= 2) {
    const angle = -2 * Math.PI / length;
    const stepReal = Math.cos(angle);
    const stepImaginary = Math.sin(angle);
    for (let offset = 0; offset < size; offset += length) {
      let wr = 1, wi = 0;
      for (let j = 0; j < length / 2; j += 1) {
        const a = offset + j, b = a + length / 2;
        const tr = wr * real[b] - wi * imaginary[b];
        const ti = wr * imaginary[b] + wi * real[b];
        real[b] = real[a] - tr; imaginary[b] = imaginary[a] - ti;
        real[a] += tr; imaginary[a] += ti;
        const nextReal = wr * stepReal - wi * stepImaginary;
        wi = wr * stepImaginary + wi * stepReal;
        wr = nextReal;
      }
    }
  }
}

function db(value) {
  return value > 0 ? 20 * Math.log10(value) : null;
}

export function analyzeSamples(samples, sampleRate = ANALYSIS_SAMPLE_RATE) {
  if (!samples.length) throw new Error('音频没有可分析的采样数据');
  let sumSquares = 0, peak = 0, clipped = 0;
  for (const value of samples) {
    if (!Number.isFinite(value)) throw new Error('音频包含无效采样');
    sumSquares += value * value;
    peak = Math.max(peak, Math.abs(value));
    if (Math.abs(value) >= 0.999) clipped += 1;
  }
  const rms = Math.sqrt(sumSquares / samples.length);
  const size = FFT_SIZE;
  const binCount = size / 2 + 1;
  const real = new Float64Array(size), imaginary = new Float64Array(size);
  const window = Float64Array.from({ length: size }, (_, i) => 0.5 * (1 - Math.cos(2 * Math.PI * i / (size - 1))));
  const coherentGain = window.reduce((sum, value) => sum + value, 0);
  const powers = new Float64Array(binCount);
  const frameCount = Math.min(240, Math.max(1, Math.ceil(samples.length / (size / 2))));
  const rows = [];
  const times = [];
  const columns = 256;
  for (let frame = 0; frame < frameCount; frame += 1) {
    const start = frameCount === 1 ? 0 : Math.round(frame / (frameCount - 1) * Math.max(0, samples.length - size));
    real.fill(0); imaginary.fill(0);
    for (let i = 0; i < size && start + i < samples.length; i += 1) real[i] = samples[start + i] * window[i];
    fft(real, imaginary);
    const row = new Uint8Array(columns);
    for (let i = 0; i < binCount; i += 1) {
      const amplitude = Math.hypot(real[i], imaginary[i]) * (i === 0 || i === size / 2 ? 1 : 2) / coherentGain;
      powers[i] += amplitude * amplitude;
      const level = Math.max(FLOOR_DBFS, Math.min(0, db(amplitude) ?? FLOOR_DBFS));
      const column = Math.min(columns - 1, Math.floor(i / binCount * columns));
      row[column] = Math.max(row[column], Math.round((level - FLOOR_DBFS) / -FLOOR_DBFS * 255));
    }
    rows.push([...row]);
    times.push(Math.min(samples.length, start + size / 2) / sampleRate);
  }
  const levels = Array.from(powers, (power) => Math.max(FLOOR_DBFS, db(Math.sqrt(power / frameCount)) ?? FLOOR_DBFS));
  let peakBin = 1;
  for (let i = 2; i < binCount; i += 1) if (powers[i] > powers[peakBin]) peakBin = i;
  let delta = 0;
  if (peakBin < binCount - 1) {
    const a = levels[peakBin - 1], b = levels[peakBin], c = levels[peakBin + 1];
    const denominator = a - 2 * b + c;
    if (denominator) delta = Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / denominator));
  }
  const waveform = [];
  const points = Math.min(500, samples.length);
  for (let i = 0; i < points; i += 1) {
    const start = Math.floor(i * samples.length / points), end = Math.floor((i + 1) * samples.length / points);
    let min = Infinity, max = -Infinity;
    for (let j = start; j < end; j += 1) { min = Math.min(min, samples[j]); max = Math.max(max, samples[j]); }
    waveform.push({ timeSeconds: start / sampleRate, min, max });
  }
  return {
    durationSeconds: samples.length / sampleRate,
    analysis: { sampleRate, channels: 1, fftSize: size, frequencyResolutionHz: sampleRate / size },
    levels: { rmsDbfs: db(rms), peakDbfs: db(peak), crestFactorDb: rms > 0 ? db(peak / rms) : null,
      clippedSampleRatio: clipped / samples.length },
    dominantFrequencyHz: rms > 0.00001 && levels[peakBin] > -80 ? (peakBin + delta) * sampleRate / size : null,
    spectrum: { frequencyHz: levels.map((_, i) => i * sampleRate / size), dbfs: levels },
    spectrogram: { timesSeconds: times, maxFrequencyHz: sampleRate / 2, floorDbfs: FLOOR_DBFS, ceilingDbfs: 0, rows },
    waveform,
  };
}
