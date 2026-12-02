import type { FrequencyPreset } from '../config/frequencyPresets';
import type { CalibrationModeId, CalibrationResult } from './audioCalibration';

const STORAGE_KEY = 'spectrum-calibration-profiles-v1';
const MAX_PROFILE_COUNT = 8;

export interface CalibrationPreset extends FrequencyPreset {
  createdAt: number;
  modeId: CalibrationModeId;
  peakFrequency: number;
  confidence: CalibrationResult['confidence'];
  templateId?: string;
  templateLabel?: string;
}

function isCalibrationPreset(value: unknown): value is CalibrationPreset {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const preset = value as Record<string, unknown>;
  return typeof preset.id === 'string'
    && typeof preset.label === 'string'
    && typeof preset.min === 'number' && Number.isFinite(preset.min) && preset.min >= 0
    && typeof preset.max === 'number' && Number.isFinite(preset.max) && preset.max > preset.min
    && typeof preset.description === 'string'
    && typeof preset.createdAt === 'number'
    && ['voice', 'click', 'sweep'].includes(String(preset.modeId))
    && typeof preset.peakFrequency === 'number'
    && ['低', '中', '高'].includes(String(preset.confidence));
}

function getPresetSignature(preset: CalibrationPreset): string {
  return [
    preset.modeId,
    preset.templateId ?? 'none',
    preset.min,
    preset.max,
    Math.round(preset.peakFrequency),
  ].join(':');
}

export function loadCalibrationPresets(): CalibrationPreset[] {
  if (typeof window === 'undefined') {
    return [];
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed.filter(isCalibrationPreset).sort((a, b) => b.createdAt - a.createdAt).slice(0, MAX_PROFILE_COUNT);
  } catch {
    return [];
  }
}

export function saveCalibrationPresets(presets: CalibrationPreset[]): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(presets.slice(0, MAX_PROFILE_COUNT)));
  } catch {
    // Keep analysis available even when browser storage cannot persist profiles.
  }
}

export function upsertCalibrationPreset(
  presets: CalibrationPreset[],
  nextPreset: CalibrationPreset,
): CalibrationPreset[] {
  const signature = getPresetSignature(nextPreset);
  return [nextPreset, ...presets.filter((preset) => getPresetSignature(preset) !== signature)].slice(0, MAX_PROFILE_COUNT);
}
