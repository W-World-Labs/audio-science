export interface SpectrumLayout {
  minFrequency: number;
  maxFrequency: number;
  bins: { start: number; end: number; z: number }[];
}

/** FFT bins are spaced at sampleRate / (2 * binCount); the last bin is below Nyquist. */
export function createSpectrumLayout(
  binCount: number, sampleRate: number, min: number, max: number, logarithmic: boolean,
): SpectrumLayout {
  const minFrequency = Math.max(logarithmic ? 1 : 0, min);
  const maxFrequency = Math.min(max, sampleRate / 2);
  const bins: SpectrumLayout['bins'] = [];
  if (!Number.isInteger(binCount) || binCount < 1 || !Number.isFinite(sampleRate)
    || sampleRate <= 0 || !Number.isFinite(minFrequency) || !Number.isFinite(maxFrequency)
    || minFrequency >= maxFrequency) return { minFrequency, maxFrequency, bins };

  const hzPerBin = sampleRate / (2 * binCount);
  const start = Math.max(0, Math.ceil(minFrequency / hzPerBin));
  const end = Math.min(binCount, Math.ceil(maxFrequency / hzPerBin));
  const step = Math.max(1, Math.ceil((end - start) / 512));
  for (let index = start; index < end; index += step) {
    const frequency = index * hzPerBin;
    const fraction = logarithmic
      ? Math.log(frequency / minFrequency) / Math.log(maxFrequency / minFrequency)
      : (frequency - minFrequency) / (maxFrequency - minFrequency);
    bins.push({ start: index, end: Math.min(index + step, end), z: (fraction - 0.5) * 150 });
  }
  return { minFrequency, maxFrequency, bins };
}

export function reduceSpectrum(data: Uint8Array, layout: SpectrumLayout): Uint8Array {
  return Uint8Array.from(layout.bins, ({ start, end }) => {
    let peak = 0;
    for (let i = start; i < end; i += 1) peak = Math.max(peak, data[i] ?? 0);
    return peak;
  });
}
