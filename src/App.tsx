import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useAudioCapture } from './hooks/useAudioCapture';
import { SpectrogramCanvas } from './components/SpectrogramCanvas';
import { WaveformOverlay } from './components/WaveformOverlay';
import { UploadAnalysis } from './components/UploadAnalysis';
import { frequencyToPitch, detectDominantFrequency } from './utils/pitchDetection';
import {
  DEFAULT_FREQUENCY_PRESET,
  FREQUENCY_PRESET_GROUPS,
  FREQUENCY_PRESETS,
  type FrequencyPreset,
} from './config/frequencyPresets';
import {
  DEFAULT_VISUALIZATION_TEMPLATE,
  VISUALIZATION_TEMPLATE_GROUPS,
  VISUALIZATION_TEMPLATES,
  type VisualizationTemplate,
} from './config/visualizationTemplates';
import {
  DEFAULT_INPUT_SOURCE,
  INPUT_SOURCE_OPTIONS,
  type InputSourceId,
} from './config/inputSources';
import {
  DEFAULT_EXTERNAL_TRANSPORT,
  EXTERNAL_TRANSPORT_OPTIONS,
  type ExternalTransportId,
} from './config/externalDeviceTransports';
import {
  CALIBRATION_MODES,
  analyzeCalibrationCapture,
  getCalibrationMode,
  type CalibrationMode,
  type CalibrationModeId,
  type CalibrationResult,
} from './utils/audioCalibration';
import {
  loadCalibrationPresets,
  saveCalibrationPresets,
  upsertCalibrationPreset,
  type CalibrationPreset,
} from './utils/calibrationProfiles';
import {
  loadAppPreferences,
  saveAppPreferences,
  type AppPreferences,
} from './utils/appPreferences';
import { useExternalSpectrumCapture } from './hooks/useExternalSpectrumCapture';
import './App.css';

const FFT_SIZE = 8192;

const TIME_PRESETS = [
  { label: '短', value: 50 },
  { label: '中', value: 100 },
  { label: '长', value: 200 },
  { label: '超长', value: 300 },
];

function formatCompactFrequency(freq: number): string {
  if (freq >= 1000) {
    return `${(freq / 1000).toFixed(freq >= 10000 ? 0 : 1)}kHz`;
  }
  return `${Math.round(freq)}Hz`;
}

function formatCalibrationArchiveTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDuration(durationMs: number | null): string {
  if (!durationMs || durationMs <= 0) {
    return '0:00';
  }

  const totalSeconds = Math.round(durationMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function App() {
  const [initialPreferences] = useState(() => {
    const preferences = loadAppPreferences();
    if (!loadCalibrationPresets().some((preset) => preset.id === preferences.defaultCalibrationPresetId)) {
      delete preferences.defaultCalibrationPresetId;
    }
    return preferences;
  });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const {
    isCapturing: audioIsCapturing,
    isStarting: audioIsStarting,
    error: audioError,
    frequencyData: audioFrequencyData,
    timeDomainData: audioTimeDomainData,
    sampleRate: audioSampleRate,
    gain,
    updateGain,
    availableInputDevices,
    isRecording,
    recordedAudioUrl,
    recordedAudioLabel,
    recordingDurationMs,
    refreshInputDevices,
    startMicrophoneCapture,
    startAudioFileCapture,
    startRecording,
    stopRecording,
    clearRecording,
    stopCapture: stopAudioCapture,
    sourceKind: audioSourceKind,
    sourceLabel: audioSourceLabel,
  } = useAudioCapture(FFT_SIZE);

  const {
    isCapturing: externalIsCapturing,
    isConnecting: externalIsConnecting,
    error: externalError,
    frequencyData: externalFrequencyData,
    sampleRate: externalSampleRate,
    sourceLabel: externalSourceLabel,
    activeTransport: activeExternalTransport,
    startWebSocketCapture,
    startHttpPollingCapture,
    startSerialCapture,
    stopCapture: stopExternalCapture,
  } = useExternalSpectrumCapture();

  const [appPreferences, setAppPreferences] = useState<AppPreferences>(initialPreferences);
  const [autoRotate, setAutoRotate] = useState(false);
  const [showUploadAnalysis, setShowUploadAnalysis] = useState(false);
  const [logScale, setLogScale] = useState(true);
  const [selectedInputSource, setSelectedInputSource] = useState<InputSourceId>(
    initialPreferences.preferredInputSource ?? DEFAULT_INPUT_SOURCE.id,
  );
  const [selectedMicrophoneDeviceId, setSelectedMicrophoneDeviceId] = useState(
    initialPreferences.preferredMicrophoneDeviceId ?? '',
  );
  const [externalTransportId, setExternalTransportId] = useState<ExternalTransportId>(
    initialPreferences.externalTransportId ?? DEFAULT_EXTERNAL_TRANSPORT.id,
  );
  const [externalWebSocketUrl, setExternalWebSocketUrl] = useState(
    initialPreferences.externalWebSocketUrl ?? 'ws://localhost:8787/fft',
  );
  const [externalHttpUrl, setExternalHttpUrl] = useState(
    initialPreferences.externalHttpUrl ?? 'http://localhost:8787/fft',
  );
  const [externalHttpPollMs, setExternalHttpPollMs] = useState(
    initialPreferences.externalHttpPollMs ?? 250,
  );
  const [externalSerialBaudRate, setExternalSerialBaudRate] = useState(
    initialPreferences.externalSerialBaudRate ?? 115200,
  );
  const [selectedPresetId, setSelectedPresetId] = useState(
    initialPreferences.defaultCalibrationPresetId ?? DEFAULT_FREQUENCY_PRESET.id,
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState(
    initialPreferences.defaultTemplateId ?? DEFAULT_VISUALIZATION_TEMPLATE.id,
  );
  const [savedCalibrationPresets, setSavedCalibrationPresets] = useState<CalibrationPreset[]>(() => loadCalibrationPresets());
  const [showSources, setShowSources] = useState(false);
  const [showMicDevices, setShowMicDevices] = useState(false);
  const [showDeviceConfig, setShowDeviceConfig] = useState(false);
  const [showPresets, setShowPresets] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showPitch, setShowPitch] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');
  const [historyLength, setHistoryLength] = useState(200);
  const [showTimePresets, setShowTimePresets] = useState(false);
  const [showGainSlider, setShowGainSlider] = useState(false);
  const [showCalibrationTools, setShowCalibrationTools] = useState(false);
  const [activeCalibrationId, setActiveCalibrationId] = useState<CalibrationModeId | null>(null);
  const [calibrationProgress, setCalibrationProgress] = useState(0);
  const [calibrationResult, setCalibrationResult] = useState<CalibrationResult | null>(null);
  const [calibrationError, setCalibrationError] = useState<string | null>(null);

  const calibrationFramesRef = useRef<Uint8Array[]>([]);
  const calibrationSampleRateRef = useRef(48000);
  const calibrationTimeoutRef = useRef<number | null>(null);
  const calibrationProgressIntervalRef = useRef<number | null>(null);
  const calibrationOutputContextRef = useRef<AudioContext | null>(null);
  const calibrationSweepCleanupRef = useRef<(() => void) | null>(null);

  const currentInputSource = INPUT_SOURCE_OPTIONS.find((source) => source.id === selectedInputSource)
    ?? DEFAULT_INPUT_SOURCE;
  const currentExternalTransport = EXTERNAL_TRANSPORT_OPTIONS.find((transport) => transport.id === externalTransportId)
    ?? DEFAULT_EXTERNAL_TRANSPORT;
  const currentMicrophoneDevice = availableInputDevices.find((device) => device.deviceId === selectedMicrophoneDeviceId) ?? null;
  const currentTemplate = VISUALIZATION_TEMPLATES.find((template) => template.id === selectedTemplateId)
    ?? DEFAULT_VISUALIZATION_TEMPLATE;
  const activeCalibrationMode = activeCalibrationId ? getCalibrationMode(activeCalibrationId) ?? null : null;
  const isExternalInput = selectedInputSource === 'external-device';
  const isCapturing = isExternalInput ? externalIsCapturing : audioIsCapturing;
  const error = isExternalInput ? externalError : audioError;
  const frequencyData = isExternalInput ? externalFrequencyData : audioFrequencyData;
  const timeDomainData = isExternalInput ? null : audioTimeDomainData;
  const sampleRate = isExternalInput ? externalSampleRate : audioSampleRate;
  const sourceLabel = isExternalInput ? externalSourceLabel : audioSourceLabel;
  const currentPreset = savedCalibrationPresets.find((preset) => preset.id === selectedPresetId)
    ?? FREQUENCY_PRESETS.find((preset) => preset.id === selectedPresetId)
    ?? DEFAULT_FREQUENCY_PRESET;
  const freqRange = currentPreset;

  useEffect(() => {
    saveCalibrationPresets(savedCalibrationPresets);
  }, [savedCalibrationPresets]);

  useEffect(() => {
    saveAppPreferences({
      ...appPreferences,
      preferredMicrophoneDeviceId: selectedMicrophoneDeviceId || undefined,
      externalTransportId, externalWebSocketUrl, externalHttpUrl, externalHttpPollMs, externalSerialBaudRate,
    });
  }, [appPreferences, selectedMicrophoneDeviceId, externalTransportId, externalWebSocketUrl,
    externalHttpUrl, externalHttpPollMs, externalSerialBaudRate]);

  useEffect(() => {
    if (selectedInputSource === 'microphone') {
      void refreshInputDevices();
    }
  }, [refreshInputDevices, selectedInputSource]);

  const pitch = useMemo(() => {
    if (!showPitch || !frequencyData || !sampleRate || !isCapturing) return null;
    const dominantFreq = detectDominantFrequency(frequencyData, sampleRate, 50, 2000);
    const info = frequencyToPitch(dominantFreq);
    return info && dominantFreq > 50
      ? { freq: Math.round(dominantFreq * 10) / 10, note: info.fullName, cents: info.cents }
      : null;
  }, [frequencyData, sampleRate, showPitch, isCapturing]);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenEnabled) return;
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  }, []);

  useEffect(() => {
    const handleFullscreenChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const clearCalibrationTimers = useCallback(() => {
    if (calibrationTimeoutRef.current !== null) {
      window.clearTimeout(calibrationTimeoutRef.current);
      calibrationTimeoutRef.current = null;
    }
    if (calibrationProgressIntervalRef.current !== null) {
      window.clearInterval(calibrationProgressIntervalRef.current);
      calibrationProgressIntervalRef.current = null;
    }
  }, []);

  const stopCalibrationPlayback = useCallback(() => {
    if (calibrationSweepCleanupRef.current) {
      calibrationSweepCleanupRef.current();
      calibrationSweepCleanupRef.current = null;
    }
  }, []);

  const resetCalibrationSession = useCallback(() => {
    clearCalibrationTimers();
    stopCalibrationPlayback();
    calibrationFramesRef.current = [];
    setActiveCalibrationId(null);
    setCalibrationProgress(0);
  }, [clearCalibrationTimers, stopCalibrationPlayback]);

  const closeAllDropdowns = useCallback(() => {
    setShowSources(false);
    setShowMicDevices(false);
    setShowDeviceConfig(false);
    setShowPresets(false);
    setShowTemplates(false);
    setShowTimePresets(false);
    setShowGainSlider(false);
    setShowCalibrationTools(false);
  }, []);

  const getMaxAmplitude = () => frequencyData?.reduce((peak, value) => Math.max(peak, value), 0) ?? 0;
  const getAverageAmplitude = () => {
    if (!frequencyData) return 0;
    return Math.round(frequencyData.reduce((sum, value) => sum + value, 0) / frequencyData.length);
  };

  const handlePresetSelect = (preset: FrequencyPreset) => {
    setSelectedPresetId(preset.id);
    closeAllDropdowns();
  };

  const handleInputSourceSelect = async (sourceId: InputSourceId) => {
    if (sourceId === selectedInputSource) {
      closeAllDropdowns();
      return;
    }

    resetCalibrationSession();
    await Promise.all([stopAudioCapture(), stopExternalCapture()]);

    setSelectedInputSource(sourceId);
    setAppPreferences((previous) => ({
      ...previous,
      preferredInputSource: sourceId,
    }));
    closeAllDropdowns();
  };

  const handleMicrophoneDeviceSelect = async (deviceId: string) => {
    setSelectedMicrophoneDeviceId(deviceId);
    closeAllDropdowns();

    if (selectedInputSource === 'microphone' && audioSourceKind === 'microphone' && audioIsCapturing) {
      await startMicrophoneCapture(deviceId || undefined);
    }
  };

  const applyTemplate = (template: VisualizationTemplate) => {
    const preset = FREQUENCY_PRESETS.find((item) => item.id === template.presetId);

    setSelectedTemplateId(template.id);
    setAppPreferences((previous) => ({
      ...previous,
      defaultTemplateId: template.id,
    }));
    setHistoryLength(template.historyLength);
    setLogScale(template.logScale);
    setShowPitch(template.showPitch);
    updateGain(template.gain);

    if (preset) {
      setSelectedPresetId(preset.id);
    }

    closeAllDropdowns();
  };

  const renameCalibrationPreset = (preset: CalibrationPreset) => {
    const nextLabel = window.prompt('给这个校准档案起个名字', preset.label)?.trim();
    if (!nextLabel || nextLabel === preset.label) {
      return;
    }

    setSavedCalibrationPresets((previous) => previous.map((item) => (
      item.id === preset.id ? { ...item, label: nextLabel } : item
    )));
  };

  const deleteCalibrationPreset = (preset: CalibrationPreset) => {
    const shouldDelete = window.confirm(`删除校准档案“${preset.label}”？`);
    if (!shouldDelete) {
      return;
    }

    setSavedCalibrationPresets((previous) => previous.filter((item) => item.id !== preset.id));
    if (selectedPresetId === preset.id) {
      setSelectedPresetId(DEFAULT_FREQUENCY_PRESET.id);
    }
    if (appPreferences.defaultCalibrationPresetId === preset.id) {
      setAppPreferences((previous) => ({
        ...previous,
        defaultCalibrationPresetId: undefined,
      }));
    }
  };

  const pinCalibrationPreset = (preset: CalibrationPreset) => {
    setAppPreferences((previous) => ({
      ...previous,
      defaultCalibrationPresetId: previous.defaultCalibrationPresetId === preset.id ? undefined : preset.id,
    }));
  };

  const getCentsColor = (cents: number) => {
    const abs = Math.abs(cents);
    if (abs <= 5) return '#00ff88';
    if (abs <= 15) return '#ffdd00';
    return '#ff4466';
  };

  const getCurrentTimeLabel = () => {
    const preset = TIME_PRESETS.find((item) => item.value === historyLength);
    return preset ? preset.label : `${historyLength}`;
  };

  const ensureCalibrationOutputContext = useCallback(async () => {
    if (!calibrationOutputContextRef.current) {
      calibrationOutputContextRef.current = new AudioContext();
    }
    if (calibrationOutputContextRef.current.state === 'suspended') {
      await calibrationOutputContextRef.current.resume();
    }
    return calibrationOutputContextRef.current;
  }, []);

  const playCalibrationSweep = useCallback(async (mode: CalibrationMode) => {
    const audioContext = await ensureCalibrationOutputContext();
    stopCalibrationPlayback();

    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();
    const durationSeconds = mode.durationMs / 1000;
    const startTime = audioContext.currentTime + 0.05;
    const endTime = startTime + durationSeconds;

    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(40, startTime);
    oscillator.frequency.exponentialRampToValueAtTime(16000, endTime);

    gainNode.gain.setValueAtTime(0.0001, startTime);
    gainNode.gain.exponentialRampToValueAtTime(0.12, startTime + 0.22);
    gainNode.gain.setValueAtTime(0.12, Math.max(startTime + 0.22, endTime - 0.28));
    gainNode.gain.exponentialRampToValueAtTime(0.0001, endTime);

    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);

    const cleanup = () => {
      oscillator.onended = null;
      try {
        oscillator.disconnect();
      } catch {
        // noop
      }
      try {
        gainNode.disconnect();
      } catch {
        // noop
      }
    };

    calibrationSweepCleanupRef.current = () => {
      try {
        oscillator.stop();
      } catch {
        // noop
      }
      cleanup();
    };

    oscillator.onended = () => {
      cleanup();
      calibrationSweepCleanupRef.current = null;
    };

    oscillator.start(startTime);
    oscillator.stop(endTime + 0.02);
  }, [ensureCalibrationOutputContext, stopCalibrationPlayback]);

  const finishCalibration = useCallback((mode: CalibrationMode) => {
    clearCalibrationTimers();
    stopCalibrationPlayback();

    const result = analyzeCalibrationCapture(
      calibrationFramesRef.current,
      calibrationSampleRateRef.current,
      mode,
    );

    calibrationFramesRef.current = [];
    setActiveCalibrationId(null);
    setCalibrationProgress(0);

    if (!result) {
      setCalibrationError(`没有采到足够明显的${mode.shortLabel}样本，请靠近麦克风或提高外放音量后重试。`);
      return;
    }

    setCalibrationError(null);
    setCalibrationResult(result);

    const calibrationPreset: CalibrationPreset = {
      id: `calibrated-${mode.id}-${Date.now()}`,
      label: `校准·${mode.shortLabel}·${currentTemplate.shortLabel}`,
      min: result.range.min,
      max: result.range.max,
      description: `${result.summary} 当前模板：${currentTemplate.label}。`,
      createdAt: Date.now(),
      modeId: mode.id,
      peakFrequency: result.peakFrequency,
      confidence: result.confidence,
      templateId: currentTemplate.id,
      templateLabel: currentTemplate.label,
    };

    setSavedCalibrationPresets((previous) => upsertCalibrationPreset(previous, calibrationPreset));
    setSelectedPresetId(calibrationPreset.id);
  }, [clearCalibrationTimers, currentTemplate, stopCalibrationPlayback]);

  const cancelCalibration = useCallback(() => {
    resetCalibrationSession();
    setCalibrationError('已手动停止本次校准。');
  }, [resetCalibrationSession]);

  const startExternalCapture = useCallback(async () => {
    setCalibrationResult(null);
    setCalibrationError(null);

    if (audioIsCapturing) {
      await stopAudioCapture();
    }

    if (externalTransportId === 'websocket') {
      return await startWebSocketCapture({
        url: externalWebSocketUrl,
        label: 'WebSocket 设备',
      });
    }

    if (externalTransportId === 'http-poll') {
      return await startHttpPollingCapture({
        url: externalHttpUrl,
        pollMs: externalHttpPollMs,
        label: 'HTTP 设备',
      });
    }

    return await startSerialCapture({
      baudRate: externalSerialBaudRate,
      label: `串口 ${externalSerialBaudRate}`,
    });
  }, [
    audioIsCapturing,
    externalHttpPollMs,
    externalHttpUrl,
    externalSerialBaudRate,
    externalTransportId,
    externalWebSocketUrl,
    startHttpPollingCapture,
    startSerialCapture,
    startWebSocketCapture,
    stopAudioCapture,
  ]);

  const startCalibrationFlow = useCallback(async (modeId: CalibrationModeId) => {
    const mode = getCalibrationMode(modeId);
    if (!mode) {
      return;
    }

    resetCalibrationSession();
    closeAllDropdowns();
    setCalibrationResult(null);
    setCalibrationError(null);
    setSelectedInputSource('microphone');
    setAppPreferences((previous) => ({
      ...previous,
      preferredInputSource: 'microphone',
    }));

    await stopExternalCapture();

    const captureReady = audioSourceKind === 'microphone' && audioIsCapturing
      ? true
      : await startMicrophoneCapture(selectedMicrophoneDeviceId || undefined);

    if (!captureReady) {
      setCalibrationError('无法开始自动校准，请先允许麦克风访问。');
      return;
    }

    calibrationFramesRef.current = [];
    setActiveCalibrationId(mode.id);
    setCalibrationProgress(0.02);

    const startedAt = Date.now();
    calibrationProgressIntervalRef.current = window.setInterval(() => {
      const progress = Math.min((Date.now() - startedAt) / mode.durationMs, 1);
      setCalibrationProgress(progress);
    }, 120);

    calibrationTimeoutRef.current = window.setTimeout(() => {
      finishCalibration(mode);
    }, mode.durationMs);

    if (mode.playback === 'sweep') {
      try {
        await playCalibrationSweep(mode);
      } catch {
        resetCalibrationSession();
        setCalibrationError('参考扫频播放失败，请检查浏览器声音权限或输出设备后重试。');
      }
    }
  }, [audioIsCapturing, audioSourceKind, closeAllDropdowns, finishCalibration, playCalibrationSweep, resetCalibrationSession, selectedMicrophoneDeviceId, startMicrophoneCapture, stopExternalCapture]);

  const handleStartAction = () => {
    if (isCapturing || audioIsStarting || externalIsConnecting) {
      if (isExternalInput) {
        void stopExternalCapture();
      } else {
        void stopAudioCapture();
      }
      return;
    }

    if (selectedInputSource === 'microphone') {
      void startMicrophoneCapture(selectedMicrophoneDeviceId || undefined);
      return;
    }

    if (selectedInputSource === 'external-device') {
      void startExternalCapture();
      return;
    }

    fileInputRef.current?.click();
  };

  const handleAudioFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    closeAllDropdowns();
    setCalibrationResult(null);
    setCalibrationError(null);
    await startAudioFileCapture(file);
  };

  useEffect(() => {
    if (!activeCalibrationId || !frequencyData) {
      return;
    }
    calibrationFramesRef.current.push(new Uint8Array(frequencyData));
    calibrationSampleRateRef.current = sampleRate || 48000;
  }, [activeCalibrationId, frequencyData, sampleRate]);

  useEffect(() => {
    if (!activeCalibrationId || isCapturing) {
      return;
    }
    // Capture may stop outside React (device removal/file completion); cancel its timers immediately.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    resetCalibrationSession();
    setCalibrationError('采集已停止，当前校准已取消。');
  }, [activeCalibrationId, isCapturing, resetCalibrationSession]);

  useEffect(() => {
    return () => {
      clearCalibrationTimers();
      stopCalibrationPlayback();
      calibrationFramesRef.current = [];
      if (calibrationOutputContextRef.current) {
        calibrationOutputContextRef.current.close().catch(() => {});
        calibrationOutputContextRef.current = null;
      }
    };
  }, [clearCalibrationTimers, stopCalibrationPlayback]);

  const startButtonLabel = audioIsStarting || externalIsConnecting
    ? '取消连接'
    : isCapturing
    ? '停止'
    : selectedInputSource === 'microphone'
      ? '开始采集'
      : selectedInputSource === 'audio-file'
        ? '选择文件'
        : externalIsConnecting
          ? '连接中'
          : '连接设备';

  return (
    <div className={`app ${isFullscreen ? 'fullscreen' : ''}`}>
      <input
        ref={fileInputRef}
        className="hidden-file-input"
        type="file"
        accept="audio/*"
        onChange={handleAudioFileChange}
      />

      <div className="controls">
        <strong className="app-brand">Audio Science</strong>
        <a
          className="control-button"
          href="/downloads/AudioScience-0.1.0-debug.apk"
          download
          title="Android 8.0+ · 测试签名版 · 需要联网"
          aria-label="下载安卓测试版 APK，Android 8.0+，需要联网"
        >
          安卓下载 · 测试版
        </a>
        <button className="control-button" onClick={() => { closeAllDropdowns(); setShowUploadAnalysis(true); }}>上传分析</button>
        <div className="spectrum-view-switch" role="group" aria-label="实时频谱视图">
          <button className="control-button" aria-pressed={viewMode === '3d'} onClick={() => setViewMode('3d')}>3D 频谱图</button>
          <button className="control-button" aria-pressed={viewMode === '2d'} onClick={() => setViewMode('2d')}>2D 瀑布频谱图</button>
        </div>
        <button
          className={`control-button ${isCapturing || audioIsStarting || externalIsConnecting ? 'stop' : 'start'}`}
          onClick={handleStartAction}
          title={startButtonLabel}
          aria-label={startButtonLabel}
        >
          {isCapturing || audioIsStarting || externalIsConnecting ? '⏹' : selectedInputSource === 'audio-file' ? '📁' : selectedInputSource === 'external-device' ? '🛰️' : '🎤'}
        </button>

        <div className="dropdown-container">
          <button
            className="control-button"
            onClick={() => {
              closeAllDropdowns();
              setShowSources(!showSources);
            }}
            title={currentInputSource.description}
          >
            🔌 {currentInputSource.shortLabel}
          </button>
          {showSources && (
            <div className="dropdown preset-dropdown source-dropdown">
              <div className="dropdown-group">
                <div className="dropdown-group-title">输入源</div>
                {INPUT_SOURCE_OPTIONS.map((source) => (
                  <button
                    key={source.id}
                    className={`dropdown-option preset-option ${source.id === currentInputSource.id ? 'active' : ''}`}
                    onClick={() => {
                      void handleInputSourceSelect(source.id);
                    }}
                  >
                    <span className="dropdown-option-header">
                      <span>{source.label}</span>
                      <span className="dropdown-option-range">{source.supportsCalibration ? '支持校准' : '直接分析'}</span>
                    </span>
                    <span className="dropdown-option-description">{source.description}</span>
                    <span className="dropdown-option-meta">
                      <span>{source.startLabel}</span>
                      <span>{source.idleHint}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {selectedInputSource === 'microphone' && (
          <div className="dropdown-container">
            <button
              className={`control-button ${showMicDevices ? 'active' : ''}`}
              onClick={() => {
                closeAllDropdowns();
                void refreshInputDevices();
                setShowMicDevices(!showMicDevices);
              }}
              title={currentMicrophoneDevice?.label ?? '使用系统默认麦克风'}
            >
              🎙 {currentMicrophoneDevice?.label ?? '默认设备'}
            </button>
            {showMicDevices && (
              <div className="dropdown preset-dropdown source-dropdown">
                <div className="dropdown-group">
                  <div className="dropdown-group-title">输入设备</div>
                  <button
                    className={`dropdown-option preset-option ${selectedMicrophoneDeviceId === '' ? 'active' : ''}`}
                    onClick={() => {
                      void handleMicrophoneDeviceSelect('');
                    }}
                  >
                    <span className="dropdown-option-header">
                      <span>系统默认麦克风</span>
                      <span className="dropdown-option-range">默认</span>
                    </span>
                    <span className="dropdown-option-description">让浏览器自动选择当前默认输入设备。</span>
                  </button>
                  {availableInputDevices.map((device) => (
                    <button
                      key={device.deviceId}
                      className={`dropdown-option preset-option ${device.deviceId === selectedMicrophoneDeviceId ? 'active' : ''}`}
                      onClick={() => {
                        void handleMicrophoneDeviceSelect(device.deviceId);
                      }}
                    >
                      <span className="dropdown-option-header">
                        <span>{device.label}</span>
                        <span className="dropdown-option-range">设备</span>
                      </span>
                      <span className="dropdown-option-description">切换到这个麦克风进行实时采集、校准和录制。</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {selectedInputSource === 'external-device' && (
          <div className="dropdown-container">
            <button
              className={`control-button ${showDeviceConfig ? 'active' : ''}`}
              onClick={() => {
                closeAllDropdowns();
                setShowDeviceConfig(!showDeviceConfig);
              }}
              title={currentExternalTransport.description}
            >
              🛰️ {currentExternalTransport.shortLabel}
            </button>
            {showDeviceConfig && (
              <div className="dropdown preset-dropdown device-dropdown">
                <div className="dropdown-group">
                  <div className="dropdown-group-title">设备接入</div>
                  {EXTERNAL_TRANSPORT_OPTIONS.map((transport) => (
                    <button
                      key={transport.id}
                      className={`dropdown-option preset-option ${transport.id === currentExternalTransport.id ? 'active' : ''}`}
                      onClick={() => setExternalTransportId(transport.id)}
                    >
                      <span className="dropdown-option-header">
                        <span>{transport.label}</span>
                        <span className="dropdown-option-range">{transport.shortLabel}</span>
                      </span>
                      <span className="dropdown-option-description">{transport.description}</span>
                    </button>
                  ))}
                </div>

                <div className="dropdown-group">
                  <div className="dropdown-group-title">连接参数</div>

                  {currentExternalTransport.id === 'websocket' && (
                    <label className="config-field">
                      <span className="config-label">WebSocket 地址</span>
                      <input
                        className="config-input"
                        type="text"
                        value={externalWebSocketUrl}
                        onChange={(event) => setExternalWebSocketUrl(event.target.value)}
                        placeholder="ws://localhost:8787/fft"
                      />
                    </label>
                  )}

                  {currentExternalTransport.id === 'http-poll' && (
                    <>
                      <label className="config-field">
                        <span className="config-label">HTTP 地址</span>
                        <input
                          className="config-input"
                          type="text"
                          value={externalHttpUrl}
                          onChange={(event) => setExternalHttpUrl(event.target.value)}
                          placeholder="http://localhost:8787/fft"
                        />
                      </label>
                      <label className="config-field">
                        <span className="config-label">轮询间隔 (ms)</span>
                        <input
                          className="config-input"
                          type="number"
                          min="120"
                          step="10"
                          value={externalHttpPollMs}
                          onChange={(event) => setExternalHttpPollMs(Number(event.target.value) || 250)}
                        />
                      </label>
                    </>
                  )}

                  {currentExternalTransport.id === 'serial' && (
                    <label className="config-field">
                      <span className="config-label">波特率</span>
                      <input
                        className="config-input"
                        type="number"
                        min="9600"
                        step="100"
                        value={externalSerialBaudRate}
                        onChange={(event) => setExternalSerialBaudRate(Number(event.target.value) || 115200)}
                      />
                    </label>
                  )}

                  <p className="config-hint">
                    数据格式示例：
                  </p>
                  <pre className="config-preview">{`{"frequencyData":[0,12,38,90],"sampleRate":48000,"label":"FFT Device"}`}</pre>
                  <p className="config-hint">
                    也支持 `bins`、`data`、`spectrum` 字段；若设备提供 `maxFrequency` 或 `nyquist` 也会自动换算。
                  </p>

                  <div className="config-action-row">
                    <button className="archive-action-button" onClick={() => void startExternalCapture()}>
                      {externalIsConnecting ? '连接中...' : '立即连接'}
                    </button>
                    {activeExternalTransport && (
                      <span className="config-chip">已连 {activeExternalTransport}</span>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        <button
          className={`control-button ${autoRotate ? 'active' : ''}`}
          onClick={() => setAutoRotate(!autoRotate)}
          title="自动旋转"
        >
          🔄
        </button>

        <button
          className={`control-button ${logScale ? 'active' : ''}`}
          onClick={() => setLogScale(!logScale)}
          title={logScale ? '对数缩放' : '线性缩放'}
        >
          {logScale ? '📐' : '📏'}
        </button>

        <button
          className={`control-button ${showPitch ? 'active' : ''}`}
          onClick={() => setShowPitch(!showPitch)}
          title="音高检测"
        >
          🎼
        </button>

        <button className="control-button" onClick={toggleFullscreen} title="全屏" aria-label="全屏" disabled={!document.fullscreenEnabled}>
          ⛶
        </button>

        <div className="dropdown-container">
          <button
            className="control-button"
            onClick={() => {
              closeAllDropdowns();
              setShowTemplates(!showTemplates);
            }}
            title={currentTemplate.description}
          >
            🧩 {currentTemplate.shortLabel}
          </button>
          {showTemplates && (
            <div className="dropdown preset-dropdown template-dropdown">
              {VISUALIZATION_TEMPLATE_GROUPS.map((group) => (
                <div key={group.id} className="dropdown-group">
                  <div className="dropdown-group-title">{group.label}</div>
                  {group.templates.map((template) => {
                    const preset = FREQUENCY_PRESETS.find((item) => item.id === template.presetId);
                    const recommendedMode = template.recommendedCalibrationMode
                      ? getCalibrationMode(template.recommendedCalibrationMode)
                      : null;

                    return (
                      <button
                        key={template.id}
                        className={`dropdown-option preset-option template-option ${template.id === currentTemplate.id ? 'active' : ''}`}
                        onClick={() => applyTemplate(template)}
                      >
                        <span className="dropdown-option-header">
                          <span>{template.label}</span>
                          <span className="dropdown-option-range">
                            {template.logScale ? '对数' : '线性'} · {template.historyLength}帧
                          </span>
                        </span>
                        <span className="dropdown-option-meta">
                          <span>{preset ? `${preset.min}-${preset.max}Hz` : '自定义频段'}</span>
                          <span>增益 {template.gain.toFixed(1)}x</span>
                          {recommendedMode && <span>建议校准 {recommendedMode.shortLabel}</span>}
                        </span>
                        <span className="dropdown-option-description">{template.description}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="dropdown-container">
          <button
            className={`control-button ${activeCalibrationMode ? 'active' : ''}`}
            onClick={() => {
              if (!currentInputSource.supportsCalibration && !activeCalibrationMode) {
                return;
              }
              closeAllDropdowns();
              setShowCalibrationTools(!showCalibrationTools);
            }}
            title={currentInputSource.supportsCalibration ? '自动校准当前采集与播放链路' : '当前输入源不支持麦克风校准'}
            disabled={!currentInputSource.supportsCalibration && !activeCalibrationMode}
          >
            🎯 {activeCalibrationMode ? `${Math.round(calibrationProgress * 100)}%` : '校准'}
          </button>
          {showCalibrationTools && (
            <div className="dropdown preset-dropdown calibration-dropdown">
              <div className="dropdown-group">
                <div className="dropdown-group-title">自动校准</div>
                {CALIBRATION_MODES.map((mode) => (
                  <button
                    key={mode.id}
                    className={`dropdown-option preset-option calibration-option ${mode.id === activeCalibrationId ? 'active' : ''}`}
                    onClick={() => startCalibrationFlow(mode.id)}
                  >
                    <span className="dropdown-option-header">
                      <span>{mode.label}</span>
                      <span className="dropdown-option-range">{Math.round(mode.durationMs / 1000)}秒</span>
                    </span>
                    <span className="dropdown-option-description">{mode.instruction}</span>
                    <span className="dropdown-option-description calibration-option-hint">{mode.hint}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="dropdown-container">
          <button
            className="control-button"
            onClick={() => {
              closeAllDropdowns();
              setShowGainSlider(!showGainSlider);
            }}
            title="增益控制"
          >
            🔊 {Math.round(gain * 100)}%
          </button>
          {showGainSlider && (
            <div className="dropdown gain-dropdown">
              <input
                type="range"
                min="0.1"
                max="5"
                step="0.1"
                value={gain}
                onChange={(event) => updateGain(Number(event.target.value))}
              />
              <div className="gain-labels">
                <span>0.1x</span>
                <span>{gain.toFixed(1)}x</span>
                <span>5x</span>
              </div>
            </div>
          )}
        </div>

        <div className="dropdown-container">
          <button
            className="control-button"
            onClick={() => {
              closeAllDropdowns();
              setShowPresets(!showPresets);
            }}
            title={currentPreset.description}
          >
            🎚️ {currentPreset.label}
          </button>
          {showPresets && (
            <div className="dropdown preset-dropdown">
              {savedCalibrationPresets.length > 0 && (
                <div className="dropdown-group">
                  <div className="dropdown-group-title">校准档案</div>
                  {savedCalibrationPresets.map((preset) => {
                    const mode = getCalibrationMode(preset.modeId);
                    const isDefaultPreset = appPreferences.defaultCalibrationPresetId === preset.id;

                    return (
                      <div key={preset.id} className={`preset-card ${preset.id === currentPreset.id ? 'active' : ''}`}>
                        <button
                          className={`dropdown-option preset-option ${preset.id === currentPreset.id ? 'active' : ''}`}
                          onClick={() => handlePresetSelect(preset)}
                        >
                          <span className="dropdown-option-header">
                            <span>{preset.label}</span>
                            <span className="dropdown-option-range">{preset.min}-{preset.max}Hz</span>
                          </span>
                          <span className="dropdown-option-meta">
                            <span>{mode?.shortLabel ?? '校准'}</span>
                            {preset.templateLabel && <span>{preset.templateLabel}</span>}
                            <span>{formatCalibrationArchiveTime(preset.createdAt)}</span>
                            {isDefaultPreset && <span>默认启动</span>}
                          </span>
                          <span className="dropdown-option-description">{preset.description}</span>
                        </button>
                        <div className="archive-actions">
                          <button className="archive-action-button" onClick={() => renameCalibrationPreset(preset)}>
                            改名
                          </button>
                          <button className="archive-action-button" onClick={() => pinCalibrationPreset(preset)}>
                            {isDefaultPreset ? '取消默认' : '设为默认'}
                          </button>
                          <button className="archive-action-button danger" onClick={() => deleteCalibrationPreset(preset)}>
                            删除
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {FREQUENCY_PRESET_GROUPS.map((group) => (
                <div key={group.id} className="dropdown-group">
                  <div className="dropdown-group-title">{group.label}</div>
                  {group.presets.map((preset) => (
                    <button
                      key={preset.id}
                      className={`dropdown-option preset-option ${preset.id === currentPreset.id ? 'active' : ''}`}
                      onClick={() => handlePresetSelect(preset)}
                    >
                      <span className="dropdown-option-header">
                        <span>{preset.label}</span>
                        <span className="dropdown-option-range">{preset.min}-{preset.max}Hz</span>
                      </span>
                      <span className="dropdown-option-description">{preset.description}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="dropdown-container">
          <button
            className="control-button"
            onClick={() => {
              closeAllDropdowns();
              setShowTimePresets(!showTimePresets);
            }}
          >
            ⏱️ {getCurrentTimeLabel()}
          </button>
          {showTimePresets && (
            <div className="dropdown">
              {TIME_PRESETS.map((preset, index) => (
                <button
                  key={index}
                  className={`dropdown-option ${preset.value === historyLength ? 'active' : ''}`}
                  onClick={() => {
                    setHistoryLength(preset.value);
                    closeAllDropdowns();
                  }}
                >
                  {preset.label} ({preset.value}帧)
                </button>
              ))}
            </div>
          )}
        </div>

        {error && <div className="error" role="alert">{error}</div>}

        {isCapturing && frequencyData && (
          <div className="stats-inline">
            <span>{currentTemplate.shortLabel}</span>
            {selectedInputSource === 'external-device' && <span>{activeExternalTransport ?? currentExternalTransport.id}</span>}
            <span>{sourceLabel ?? currentInputSource.label}</span>
            <span>{freqRange.min}-{freqRange.max}Hz</span>
            <span>峰:{getMaxAmplitude()}</span>
            <span>均:{getAverageAmplitude()}</span>
          </div>
        )}
      </div>

      {showPitch && isCapturing && pitch && (
        <div className="pitch-floating">
          <span className="pitch-note">{pitch.note}</span>
          <span className="pitch-freq">{pitch.freq}Hz</span>
          <span style={{ color: getCentsColor(pitch.cents) }}>
            {pitch.cents > 0 ? '+' : ''}
            {pitch.cents}¢
          </span>
        </div>
      )}

      {(activeCalibrationMode || calibrationResult || calibrationError) && (
        <div className={`calibration-floating ${activeCalibrationMode ? 'running' : ''} ${calibrationError ? 'error-state' : ''}`}>
          <div className="calibration-floating-header">
            <span className="calibration-badge">
              {activeCalibrationMode ? '自动校准中' : calibrationResult ? '最近校准' : '校准提示'}
            </span>
            {activeCalibrationMode && (
              <button className="calibration-inline-button" onClick={cancelCalibration}>
                停止
              </button>
            )}
          </div>

          {activeCalibrationMode && (
            <>
              <div className="calibration-title">{activeCalibrationMode.label}</div>
              <div className="calibration-progress">
                <span style={{ width: `${Math.max(calibrationProgress * 100, 4)}%` }} />
              </div>
              <div className="calibration-range-row">
                <span>{Math.round(calibrationProgress * 100)}%</span>
                <span>{Math.round(activeCalibrationMode.durationMs / 1000)}秒任务</span>
              </div>
              <div className="calibration-range-row muted">
                <span>当前模板 {currentTemplate.label}</span>
                <span>输入源 麦克风</span>
              </div>
              <p className="calibration-text">{activeCalibrationMode.instruction}</p>
              <p className="calibration-text calibration-hint">{activeCalibrationMode.hint}</p>
            </>
          )}

          {!activeCalibrationMode && calibrationResult && (
            <>
              <div className="calibration-title">校准·{getCalibrationMode(calibrationResult.modeId)?.shortLabel ?? calibrationResult.label}</div>
              <div className="calibration-range-row highlight">
                <span>{calibrationResult.range.min}-{calibrationResult.range.max}Hz</span>
                <span>主峰 {formatCompactFrequency(calibrationResult.peakFrequency)}</span>
              </div>
              <div className="calibration-range-row muted">
                <span>置信度 {calibrationResult.confidence}</span>
                <span>{calibrationResult.frameCount} 帧样本</span>
              </div>
              <p className="calibration-text">{calibrationResult.summary}</p>
            </>
          )}

          {!activeCalibrationMode && !calibrationResult && calibrationError && (
            <>
              <div className="calibration-title">自动校准未完成</div>
              <p className="calibration-text">{calibrationError}</p>
            </>
          )}
        </div>
      )}

      {!isExternalInput && (
        <div className={`waveform-floating ${isRecording ? 'recording' : ''}`}>
          <div className="waveform-header-row">
            <div>
              <span className="waveform-badge">{isRecording ? '录制中' : '波形'}</span>
              <div className="waveform-title">{selectedInputSource === 'audio-file' ? '文件波形' : '实时波形'}</div>
            </div>
            {selectedInputSource === 'microphone' && (
              <button
                className="waveform-action-button"
                onClick={() => {
                  if (isRecording) {
                    stopRecording();
                  } else {
                    startRecording();
                  }
                }}
                disabled={!audioIsCapturing && !isRecording}
              >
                {isRecording ? '停止录制' : '开始录制'}
              </button>
            )}
          </div>

          <div className="waveform-meta-row">
            <span>{sourceLabel ?? (selectedInputSource === 'audio-file' ? '音频文件' : currentMicrophoneDevice?.label ?? '默认麦克风')}</span>
            {recordingDurationMs && <span>最近录制 {formatDuration(recordingDurationMs)}</span>}
          </div>

          <WaveformOverlay timeDomainData={timeDomainData} />

          {selectedInputSource === 'microphone' && !audioIsCapturing && !isRecording && (
            <p className="waveform-hint">开始麦克风采集后可同时查看波形并录制原始音频。</p>
          )}

          {recordedAudioUrl && (
            <div className="waveform-playback-block">
              <div className="waveform-meta-row">
                <span>{recordedAudioLabel ?? '最近录音'}</span>
                <button className="archive-action-button danger" onClick={clearRecording}>
                  清除录音
                </button>
              </div>
              <audio className="waveform-audio" controls src={recordedAudioUrl} />
            </div>
          )}
        </div>
      )}

      {showUploadAnalysis && <UploadAnalysis onClose={() => setShowUploadAnalysis(false)} />}

      <main className="visualization">
        <SpectrogramCanvas
          viewMode={viewMode}
          frequencyData={frequencyData}
          isCapturing={isCapturing}
          historyLength={historyLength}
          autoRotate={autoRotate}
          sampleRate={sampleRate || 48000}
          logScale={logScale}
          freqMin={freqRange.min}
          freqMax={freqRange.max}
        />

        {!isCapturing && (
          <div className="placeholder">
            <div className="placeholder-icon">
              {selectedInputSource === 'audio-file' ? '📁' : selectedInputSource === 'external-device' ? '🛰️' : '🎤'}
            </div>
            <h1>Audio Science</h1>
            <p>{audioIsStarting ? '正在等待麦克风或音频权限…' : externalIsConnecting ? '正在连接外部设备…' : currentInputSource.idleHint}</p>
          </div>
        )}
      </main>

      <footer className="legend-bar">
        <span>低</span>
        <div className="gradient-bar"></div>
        <span>高</span>
      </footer>
    </div>
  );
}

export default App;
