import { useRef, useState, useCallback, useEffect } from 'react';
import type { InputSourceId } from '../config/inputSources';

type AudioBuffer = Uint8Array<ArrayBuffer>;

export interface AudioInputDeviceOption {
  deviceId: string;
  label: string;
}

interface AudioCaptureState {
  isCapturing: boolean;
  isStarting: boolean;
  error: string | null;
  frequencyData: AudioBuffer | null;
  timeDomainData: AudioBuffer | null;
  sampleRate: number | null;
  sourceKind: InputSourceId | null;
  sourceLabel: string | null;
  availableInputDevices: AudioInputDeviceOption[];
  isRecording: boolean;
  recordedAudioUrl: string | null;
  recordedAudioLabel: string | null;
  recordingDurationMs: number | null;
}

const IDLE_CAPTURE = {
  isCapturing: false,
  isStarting: false,
  frequencyData: null,
  timeDomainData: null,
  sampleRate: null,
  sourceKind: null,
  sourceLabel: null,
};

export function useAudioCapture(fftSize: number = 8192) {
  const [state, setState] = useState<AudioCaptureState>({
    ...IDLE_CAPTURE,
    error: null,
    availableInputDevices: [],
    isRecording: false,
    recordedAudioUrl: null,
    recordedAudioLabel: null,
    recordingDurationMs: null,
  });
  const [gain, setGain] = useState(1);
  const gainRef = useRef(1);
  const mountedRef = useRef(true);
  const sessionIdRef = useRef(0);
  const recordingIdRef = useRef(0);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | MediaElementAudioSourceNode | null>(null);
  const audioElementRef = useRef<HTMLAudioElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioFileUrlRef = useRef<string | null>(null);
  const recordedAudioUrlRef = useRef<string | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);

  const refreshInputDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs = devices.filter((device) => device.kind === 'audioinput').map((device, index) => ({
        deviceId: device.deviceId,
        label: device.label || `麦克风 ${index + 1}`,
      }));
      if (mountedRef.current) {
        setState((previous) => ({ ...previous, availableInputDevices: inputs }));
      }
      return inputs;
    } catch {
      return [];
    }
  }, []);

  const clearRecordedAudioUrl = useCallback(() => {
    if (recordedAudioUrlRef.current) URL.revokeObjectURL(recordedAudioUrlRef.current);
    recordedAudioUrlRef.current = null;
  }, []);

  const clearRecording = useCallback(() => {
    // Invalidate a queued onstop event as well as the previous playback URL.
    recordingIdRef.current += 1;
    clearRecordedAudioUrl();
    setState((previous) => ({
      ...previous, recordedAudioUrl: null, recordedAudioLabel: null, recordingDurationMs: null,
    }));
  }, [clearRecordedAudioUrl]);

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }, []);

  const cleanupResources = useCallback(() => {
    // Detach everything synchronously so a closing context cannot clear a newer session.
    if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
    animationFrameRef.current = null;
    stopRecording();
    mediaRecorderRef.current = null;
    sourceRef.current?.disconnect();
    sourceRef.current = null;
    gainNodeRef.current?.disconnect();
    gainNodeRef.current = null;
    analyserRef.current?.disconnect();
    analyserRef.current = null;
    if (audioElementRef.current) {
      audioElementRef.current.onended = null;
      audioElementRef.current.pause();
      audioElementRef.current.removeAttribute('src');
      audioElementRef.current.load();
      audioElementRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    const context = audioContextRef.current;
    audioContextRef.current = null;
    if (context && context.state !== 'closed') void context.close().catch(() => {});
    if (audioFileUrlRef.current) URL.revokeObjectURL(audioFileUrlRef.current);
    audioFileUrlRef.current = null;
  }, [stopRecording]);

  const stopCapture = useCallback(() => {
    sessionIdRef.current += 1;
    cleanupResources();
    setState((previous) => ({ ...previous, ...IDLE_CAPTURE, error: null, isRecording: false }));
  }, [cleanupResources]);

  const initializeAnalyser = useCallback((context: AudioContext) => {
    const gainNode = context.createGain();
    gainNode.gain.value = gainRef.current;
    gainNodeRef.current = gainNode;
    const analyser = context.createAnalyser();
    analyser.fftSize = fftSize;
    analyser.smoothingTimeConstant = 0.5;
    analyser.minDecibels = -100;
    analyser.maxDecibels = -10;
    analyserRef.current = analyser;
    gainNode.connect(analyser);
    return { gainNode, analyser };
  }, [fftSize]);

  const startAnalysis = useCallback((context: AudioContext, analyser: AnalyserNode, sessionId: number,
    sourceKind: InputSourceId, sourceLabel: string) => {
    const frequencies = new Uint8Array(analyser.frequencyBinCount);
    const waveform = new Uint8Array(analyser.fftSize);
    let lastUpdate = -Infinity;
    const update = (time: number) => {
      if (sessionId !== sessionIdRef.current || !mountedRef.current) return;
      // Limit React updates and spectrum uploads to 30 Hz, including on 120 Hz phones.
      if (time - lastUpdate >= 1000 / 30) {
        lastUpdate = time;
        analyser.getByteFrequencyData(frequencies);
        analyser.getByteTimeDomainData(waveform);
        setState((previous) => ({
          ...previous, frequencyData: frequencies.slice(), timeDomainData: waveform.slice(),
        }));
      }
      animationFrameRef.current = requestAnimationFrame(update);
    };
    setState((previous) => ({
      ...previous, isStarting: false, isCapturing: true, error: null,
      sampleRate: context.sampleRate, sourceKind, sourceLabel,
    }));
    animationFrameRef.current = requestAnimationFrame(update);
  }, []);

  const startMicrophoneCapture = useCallback(async (deviceId?: string) => {
    const sessionId = ++sessionIdRef.current;
    cleanupResources();
    setState((previous) => ({ ...previous, ...IDLE_CAPTURE, isStarting: true, isRecording: false, error: null }));
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('麦克风需要 HTTPS 安全连接及支持音频采集的浏览器');
      }
      // Create/resume inside the click gesture, before waiting for microphone permission.
      const context = new AudioContext();
      audioContextRef.current = context;
      const resumed = context.resume();
      // Observe rejection immediately while the permission dialog is pending.
      void resumed.catch(() => {});
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false, noiseSuppression: false, autoGainControl: false,
          sampleRate: { ideal: 48000 }, channelCount: { ideal: 1 },
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        },
      });
      if (sessionId !== sessionIdRef.current || !mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return false;
      }
      streamRef.current = stream;
      await resumed;
      if (sessionId !== sessionIdRef.current) return false;
      const { gainNode, analyser } = initializeAnalyser(context);
      const source = context.createMediaStreamSource(stream);
      sourceRef.current = source;
      source.connect(gainNode);
      const track = stream.getAudioTracks()[0];
      if (!track || track.readyState === 'ended') throw new Error('麦克风未提供有效音轨');
      track.onended = () => {
        if (sessionId === sessionIdRef.current) stopCapture();
      };
      startAnalysis(context, analyser, sessionId, 'microphone', track.label || '麦克风');
      void refreshInputDevices();
      return true;
    } catch (error) {
      if (sessionId !== sessionIdRef.current || !mountedRef.current) return false;
      cleanupResources();
      setState((previous) => ({
        ...previous, ...IDLE_CAPTURE, error: error instanceof Error ? error.message : '无法访问麦克风',
      }));
      return false;
    }
  }, [cleanupResources, initializeAnalyser, refreshInputDevices, startAnalysis, stopCapture]);

  const startAudioFileCapture = useCallback(async (file: File) => {
    const sessionId = ++sessionIdRef.current;
    cleanupResources();
    setState((previous) => ({ ...previous, ...IDLE_CAPTURE, isStarting: true, isRecording: false, error: null }));
    try {
      const context = new AudioContext();
      audioContextRef.current = context;
      const { gainNode, analyser } = initializeAnalyser(context);
      const audio = new Audio();
      const url = URL.createObjectURL(file);
      audioFileUrlRef.current = url;
      audioElementRef.current = audio;
      audio.src = url;
      const source = context.createMediaElementSource(audio);
      sourceRef.current = source;
      source.connect(gainNode);
      gainNode.connect(context.destination);
      audio.onended = () => {
        if (sessionId === sessionIdRef.current) stopCapture();
      };
      // Both calls originate from the file selection gesture for mobile autoplay rules.
      await Promise.all([context.resume(), audio.play()]);
      if (sessionId !== sessionIdRef.current || !mountedRef.current) return false;
      startAnalysis(context, analyser, sessionId, 'audio-file', file.name);
      return true;
    } catch (error) {
      if (sessionId !== sessionIdRef.current || !mountedRef.current) return false;
      cleanupResources();
      setState((previous) => ({
        ...previous, ...IDLE_CAPTURE, error: error instanceof Error ? error.message : '无法加载音频文件',
      }));
      return false;
    }
  }, [cleanupResources, initializeAnalyser, startAnalysis, stopCapture]);

  const updateGain = useCallback((value: number) => {
    gainRef.current = value;
    setGain(value);
    if (gainNodeRef.current) gainNodeRef.current.gain.value = value;
  }, []);

  const startRecording = useCallback(() => {
    const stream = streamRef.current;
    if (!stream || !stream.getAudioTracks().some((track) => track.readyState === 'live')) {
      setState((previous) => ({ ...previous, error: '只有麦克风实时采集时才可以录制' }));
      return false;
    }
    if (typeof MediaRecorder === 'undefined') {
      setState((previous) => ({ ...previous, error: '当前浏览器不支持录音' }));
      return false;
    }
    if (mediaRecorderRef.current?.state === 'recording') return true;
    try {
      clearRecording();
      const recordingId = recordingIdRef.current;
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const startedAt = Date.now();
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        // Each recorder owns its chunks; stopping capture must preserve the final data event.
        if (!mountedRef.current || recordingId !== recordingIdRef.current) return;
        if (mediaRecorderRef.current === recorder) mediaRecorderRef.current = null;
        const blob = new Blob(chunks, { type: recorder.mimeType });
        clearRecordedAudioUrl();
        const url = blob.size ? URL.createObjectURL(blob) : null;
        recordedAudioUrlRef.current = url;
        setState((previous) => ({
          ...previous, isRecording: false, recordedAudioUrl: url,
          recordedAudioLabel: url ? `录音 ${new Date().toLocaleString('zh-CN')}` : null,
          recordingDurationMs: url ? Date.now() - startedAt : null,
        }));
      };
      recorder.onerror = () => {
        if (mountedRef.current && recordingId === recordingIdRef.current) {
          setState((previous) => ({ ...previous, isRecording: false, error: '录音失败，请重试' }));
        }
      };
      recorder.start(1000);
      setState((previous) => ({ ...previous, isRecording: true, error: null }));
      return true;
    } catch (error) {
      setState((previous) => ({ ...previous, error: error instanceof Error ? error.message : '无法开始录音' }));
      return false;
    }
  }, [clearRecordedAudioUrl, clearRecording]);

  useEffect(() => {
    mountedRef.current = true;
    void refreshInputDevices();
    const devices = navigator.mediaDevices;
    const onDeviceChange = () => { void refreshInputDevices(); };
    devices?.addEventListener('devicechange', onDeviceChange);
    return () => {
      mountedRef.current = false;
      sessionIdRef.current += 1;
      cleanupResources();
      clearRecordedAudioUrl();
      devices?.removeEventListener('devicechange', onDeviceChange);
    };
  }, [cleanupResources, clearRecordedAudioUrl, refreshInputDevices]);

  return {
    ...state, gain, updateGain, refreshInputDevices, startMicrophoneCapture, startAudioFileCapture,
    startRecording, stopRecording, clearRecording, stopCapture,
  };
}
