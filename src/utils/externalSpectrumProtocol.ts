export interface ParsedSpectrumFrame {
  frequencyData: Uint8Array<ArrayBuffer>;
  sampleRate: number;
  label?: string;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function isNumberArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'number' && Number.isFinite(item));
}

function getNumberArrayCandidate(payload: Record<string, unknown>): number[] | null {
  const directCandidates = [
    payload.frequencyData,
    payload.bins,
    payload.data,
    payload.values,
    payload.spectrum,
  ];

  for (const candidate of directCandidates) {
    if (isNumberArray(candidate)) {
      return candidate;
    }
  }

  if (payload.fft && typeof payload.fft === 'object') {
    const fftPayload = payload.fft as Record<string, unknown>;
    const nestedCandidates = [fftPayload.data, fftPayload.bins, fftPayload.values];
    for (const candidate of nestedCandidates) {
      if (isNumberArray(candidate)) {
        return candidate;
      }
    }
  }

  return null;
}

function inferSampleRate(payload: Record<string, unknown>): number {
  const sampleRate = asFiniteNumber(payload.sampleRate);
  if (sampleRate && sampleRate > 0) {
    return sampleRate;
  }

  const maxFrequency = asFiniteNumber(payload.maxFrequency);
  if (maxFrequency && maxFrequency > 0) {
    return maxFrequency * 2;
  }

  const nyquist = asFiniteNumber(payload.nyquist);
  if (nyquist && nyquist > 0) {
    return nyquist * 2;
  }

  if (payload.fft && typeof payload.fft === 'object') {
    const fftPayload = payload.fft as Record<string, unknown>;
    const fftSampleRate = asFiniteNumber(fftPayload.sampleRate);
    if (fftSampleRate && fftSampleRate > 0) {
      return fftSampleRate;
    }
  }

  return 48000;
}

function inferLabel(payload: Record<string, unknown>, fallbackLabel?: string): string | undefined {
  const candidates = [payload.label, payload.sourceLabel, payload.deviceLabel, payload.name];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim();
    }
  }

  if (payload.meta && typeof payload.meta === 'object') {
    const meta = payload.meta as Record<string, unknown>;
    if (typeof meta.label === 'string' && meta.label.trim()) {
      return meta.label.trim();
    }
  }

  return fallbackLabel;
}

function normalizeSpectrum(values: number[]): Uint8Array<ArrayBuffer> {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;

  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }

  const normalized = new Uint8Array(values.length);
  if (!Number.isFinite(min) || !Number.isFinite(max) || values.length === 0) {
    return normalized;
  }

  const zeroToOne = min >= 0 && max <= 1.000001;
  const byteRange = min >= 0 && max <= 255;
  const span = Math.max(max - min, 0.000001);

  for (let index = 0; index < values.length; index += 1) {
    const rawValue = values[index];
    let scaledValue: number;

    if (zeroToOne) {
      scaledValue = rawValue * 255;
    } else if (byteRange) {
      scaledValue = rawValue;
    } else {
      scaledValue = ((rawValue - min) / span) * 255;
    }

    normalized[index] = Math.max(0, Math.min(255, Math.round(scaledValue)));
  }

  return normalized;
}

export function parseSpectrumPayload(payload: unknown, fallbackLabel?: string): ParsedSpectrumFrame {
  if (!payload || typeof payload !== 'object') {
    throw new Error('设备数据不是有效 JSON 对象');
  }

  const record = payload as Record<string, unknown>;
  const values = getNumberArrayCandidate(record);
  if (!values) {
    throw new Error('设备数据缺少 frequencyData/bins/data 数组');
  }

  return {
    frequencyData: normalizeSpectrum(values),
    sampleRate: inferSampleRate(record),
    label: inferLabel(record, fallbackLabel),
  };
}
