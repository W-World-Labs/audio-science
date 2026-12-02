export type CalibrationModeId = 'voice' | 'click' | 'sweep';

export interface CalibrationMode {
  id: CalibrationModeId;
  label: string;
  shortLabel: string;
  durationMs: number;
  instruction: string;
  hint: string;
  playback?: 'sweep';
  minPeak: number;
  absoluteThreshold: number;
  relativeThreshold: number;
  lowQuantile: number;
  highQuantile: number;
  paddingRatio: number;
}

export interface CalibrationResult {
  modeId: CalibrationModeId;
  label: string;
  range: {
    min: number;
    max: number;
  };
  peakFrequency: number;
  confidence: '低' | '中' | '高';
  frameCount: number;
  averagePeak: number;
  summary: string;
}

export const CALIBRATION_MODES: CalibrationMode[] = [
  {
    id: 'voice',
    label: '语音校准',
    shortLabel: '语音',
    durationMs: 4200,
    instruction: '开始后连续说话 4 秒，系统会根据主要能量和共振峰自动估算语音有效频段。',
    hint: '建议自然说话，距离麦克风 15 到 40 厘米。',
    minPeak: 38,
    absoluteThreshold: 24,
    relativeThreshold: 0.38,
    lowQuantile: 0.04,
    highQuantile: 0.97,
    paddingRatio: 0.18,
  },
  {
    id: 'click',
    label: '点击/敲击校准',
    shortLabel: '点击',
    durationMs: 3200,
    instruction: '开始后点击鼠标、敲桌面或打响指，系统会据此估算瞬态和宽带响应。',
    hint: '适合校准高频细节、攻击感和设备瞬态范围。',
    minPeak: 45,
    absoluteThreshold: 28,
    relativeThreshold: 0.34,
    lowQuantile: 0.02,
    highQuantile: 0.992,
    paddingRatio: 0.12,
  },
  {
    id: 'sweep',
    label: '参考扫频校准',
    shortLabel: '扫频',
    durationMs: 5200,
    instruction: '网页会播放一段参考扫频，同时用麦克风采集，可估算当前外放加采集链路的稳定响应范围。',
    hint: '建议打开扬声器外放并保持环境安静。',
    playback: 'sweep',
    minPeak: 32,
    absoluteThreshold: 20,
    relativeThreshold: 0.24,
    lowQuantile: 0.015,
    highQuantile: 0.985,
    paddingRatio: 0.08,
  },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function binToFrequency(bin: number, binCount: number, sampleRate: number): number {
  const nyquist = sampleRate / 2;
  return (bin / Math.max(binCount, 1)) * nyquist;
}

function weightedIndexAtQuantile(values: Float32Array, quantile: number): number {
  let total = 0;
  for (let index = 0; index < values.length; index += 1) {
    total += values[index];
  }

  if (total <= 0) {
    return 0;
  }

  const target = total * quantile;
  let cumulative = 0;
  for (let index = 0; index < values.length; index += 1) {
    cumulative += values[index];
    if (cumulative >= target) {
      return index;
    }
  }

  return values.length - 1;
}

function getConfidence(frameCount: number, averagePeak: number): '低' | '中' | '高' {
  if (frameCount >= 30 && averagePeak >= 95) {
    return '高';
  }
  if (frameCount >= 14 && averagePeak >= 65) {
    return '中';
  }
  return '低';
}

export function getCalibrationMode(modeId: CalibrationModeId): CalibrationMode | undefined {
  return CALIBRATION_MODES.find((mode) => mode.id === modeId);
}

export function analyzeCalibrationCapture(
  frames: Uint8Array[],
  sampleRate: number,
  mode: CalibrationMode,
): CalibrationResult | null {
  if (frames.length === 0) {
    return null;
  }

  const binCount = frames[0].length;
  const weightedEnergy = new Float32Array(binCount);
  let acceptedFrames = 0;
  let peakAccumulator = 0;

  for (const frame of frames) {
    let framePeak = 0;
    for (let index = 0; index < frame.length; index += 1) {
      framePeak = Math.max(framePeak, frame[index]);
    }

    if (framePeak < mode.minPeak) {
      continue;
    }

    acceptedFrames += 1;
    peakAccumulator += framePeak;
    const threshold = Math.max(mode.absoluteThreshold, framePeak * mode.relativeThreshold);

    for (let index = 0; index < frame.length; index += 1) {
      const value = frame[index];
      if (value < threshold) {
        continue;
      }
      weightedEnergy[index] += (value - threshold + 1) ** 1.08;
    }
  }

  if (acceptedFrames < 6) {
    return null;
  }

  let maxEnergy = 0;
  let peakBin = 0;
  let totalEnergy = 0;
  for (let index = 0; index < weightedEnergy.length; index += 1) {
    const value = weightedEnergy[index];
    totalEnergy += value;
    if (value > maxEnergy) {
      maxEnergy = value;
      peakBin = index;
    }
  }

  if (totalEnergy <= 0 || maxEnergy <= 0) {
    return null;
  }

  const lowerBin = weightedIndexAtQuantile(weightedEnergy, mode.lowQuantile);
  const upperBin = weightedIndexAtQuantile(weightedEnergy, mode.highQuantile);
  const paddingBins = Math.round(Math.max(upperBin - lowerBin, 8) * mode.paddingRatio);
  const minBin = clamp(lowerBin - paddingBins, 0, binCount - 1);
  const maxBin = clamp(upperBin + paddingBins, minBin + 1, binCount - 1);

  let minFrequency = Math.max(20, Math.round(binToFrequency(minBin, binCount, sampleRate)));
  let maxFrequency = Math.round(binToFrequency(maxBin, binCount, sampleRate));
  const peakFrequency = Math.round(binToFrequency(peakBin, binCount, sampleRate));

  if (maxFrequency - minFrequency < 120) {
    minFrequency = Math.max(20, peakFrequency - 80);
    maxFrequency = Math.min(Math.round(sampleRate / 2), peakFrequency + 120);
  }

  const averagePeak = Math.round(peakAccumulator / acceptedFrames);
  const confidence = getConfidence(acceptedFrames, averagePeak);

  return {
    modeId: mode.id,
    label: mode.label,
    range: {
      min: minFrequency,
      max: maxFrequency,
    },
    peakFrequency,
    confidence,
    frameCount: acceptedFrames,
    averagePeak,
    summary: `已根据${mode.shortLabel}样本自动校准当前链路，建议先聚焦 ${minFrequency}-${maxFrequency}Hz，主能量约在 ${peakFrequency}Hz，已可直接作为当前可视化频段。`,
  };
}
