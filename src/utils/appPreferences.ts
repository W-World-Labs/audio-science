import type { InputSourceId } from '../config/inputSources';
import type { ExternalTransportId } from '../config/externalDeviceTransports';

const STORAGE_KEY = 'spectrum-app-preferences-v1';

export interface AppPreferences {
  defaultTemplateId?: string;
  defaultCalibrationPresetId?: string;
  preferredInputSource?: InputSourceId;
  preferredMicrophoneDeviceId?: string;
  externalTransportId?: ExternalTransportId;
  externalWebSocketUrl?: string;
  externalHttpUrl?: string;
  externalHttpPollMs?: number;
  externalSerialBaudRate?: number;
}

export function loadAppPreferences(): AppPreferences {
  if (typeof window === 'undefined') {
    return {};
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {};
    }

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return {};
    }

    const preferences: AppPreferences = {};
    for (const key of ['defaultTemplateId', 'defaultCalibrationPresetId', 'preferredMicrophoneDeviceId',
      'externalWebSocketUrl', 'externalHttpUrl'] as const) {
      if (typeof parsed[key] === 'string') preferences[key] = parsed[key];
    }
    if (['microphone', 'audio-file', 'external-device'].includes(parsed.preferredInputSource)) {
      preferences.preferredInputSource = parsed.preferredInputSource;
    }
    if (['websocket', 'http-poll', 'serial'].includes(parsed.externalTransportId)) {
      preferences.externalTransportId = parsed.externalTransportId;
    }
    for (const key of ['externalHttpPollMs', 'externalSerialBaudRate'] as const) {
      if (Number.isFinite(parsed[key]) && parsed[key] > 0) preferences[key] = parsed[key];
    }
    return preferences;
  } catch {
    return {};
  }
}

export function saveAppPreferences(preferences: AppPreferences): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Private browsing or a full storage quota must not interrupt audio analysis.
  }
}
