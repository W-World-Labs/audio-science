import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExternalTransportId } from '../config/externalDeviceTransports';
import { parseSpectrumPayload } from '../utils/externalSpectrumProtocol';

interface ExternalSpectrumState {
  isCapturing: boolean;
  isConnecting: boolean;
  error: string | null;
  frequencyData: Uint8Array<ArrayBuffer> | null;
  sampleRate: number | null;
  sourceLabel: string | null;
  activeTransport: ExternalTransportId | null;
}

interface SerialPort {
  readable: ReadableStream<Uint8Array> | null;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
}

const IDLE: ExternalSpectrumState = {
  isCapturing: false, isConnecting: false, error: null, frequencyData: null,
  sampleRate: null, sourceLabel: null, activeTransport: null,
};
const CONNECTION_TIMEOUT_MS = 8000;

export function useExternalSpectrumCapture() {
  const [state, setState] = useState<ExternalSpectrumState>(IDLE);
  const sessionIdRef = useRef(0);
  const cleanupRef = useRef<(() => void) | null>(null);

  const stopCapture = useCallback(() => {
    sessionIdRef.current += 1;
    cleanupRef.current?.();
    cleanupRef.current = null;
    setState(IDLE);
  }, []);

  const applyFrame = useCallback((payload: unknown, label: string, transport: ExternalTransportId, sessionId: number) => {
    if (sessionId !== sessionIdRef.current) return;
    const frame = parseSpectrumPayload(payload, label);
    setState({
      isCapturing: true, isConnecting: false, error: null, frequencyData: frame.frequencyData,
      sampleRate: frame.sampleRate, sourceLabel: frame.label ?? label, activeTransport: transport,
    });
  }, []);

  const startWebSocketCapture = useCallback(({ url, label }: { url: string; label?: string }) => {
    stopCapture();
    const sessionId = sessionIdRef.current;
    const address = url.trim();
    setState({ ...IDLE, isConnecting: true, sourceLabel: label ?? address, activeTransport: 'websocket' });
    return new Promise<boolean>((resolve) => {
      let socket: WebSocket;
      let opened = false;
      let timeout: number | undefined;
      const cleanup = () => {
        window.clearTimeout(timeout);
        if (socket) {
          socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
          socket.close();
        }
        // Stopping a connection also settles the caller awaiting its open event.
        resolve(false);
      };
      const fail = (error: string) => {
        if (sessionId !== sessionIdRef.current) return;
        cleanup();
        cleanupRef.current = null;
        setState({ ...IDLE, error });
      };
      try {
        if (!address) throw new Error('请输入 WebSocket 地址');
        socket = new WebSocket(address);
        cleanupRef.current = cleanup;
        timeout = window.setTimeout(() => fail('WebSocket 连接超时'), CONNECTION_TIMEOUT_MS);
        socket.onopen = () => {
          if (sessionId !== sessionIdRef.current) return;
          window.clearTimeout(timeout);
          opened = true;
          setState((previous) => ({ ...previous, isConnecting: false, isCapturing: true }));
          resolve(true);
        };
        socket.onmessage = (event) => {
          try {
            applyFrame(typeof event.data === 'string' ? JSON.parse(event.data) : event.data,
              label ?? address, 'websocket', sessionId);
          } catch (error) {
            if (sessionId === sessionIdRef.current) {
              setState((previous) => ({ ...previous, error: error instanceof Error ? error.message : 'WebSocket 数据格式错误' }));
            }
          }
        };
        socket.onerror = () => fail('WebSocket 连接失败');
        socket.onclose = () => fail(opened ? 'WebSocket 已断开' : 'WebSocket 未能连接');
      } catch (error) {
        fail(error instanceof Error ? error.message : '无法创建 WebSocket 连接');
      }
    });
  }, [applyFrame, stopCapture]);

  const startHttpPollingCapture = useCallback(({ url, pollMs, label }: { url: string; pollMs: number; label?: string }) => {
    stopCapture();
    const address = url.trim();
    if (!address) {
      setState({ ...IDLE, error: '请输入 HTTP 地址' });
      return false;
    }
    const sessionId = sessionIdRef.current;
    const interval = Number.isFinite(pollMs) ? Math.max(120, pollMs) : 250;
    let request: AbortController | null = null;
    let timer: number | undefined;
    let timeout: number | undefined;
    let failures = 0;
    cleanupRef.current = () => {
      request?.abort();
      window.clearTimeout(timer);
      window.clearTimeout(timeout);
    };
    setState({ ...IDLE, isConnecting: true, sourceLabel: label ?? address, activeTransport: 'http-poll' });
    const poll = async () => {
      request = new AbortController();
      let timedOut = false;
      timeout = window.setTimeout(() => { timedOut = true; request?.abort(); }, CONNECTION_TIMEOUT_MS);
      try {
        const response = await fetch(address, { signal: request.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const payload = await response.json();
        applyFrame(payload, label ?? address, 'http-poll', sessionId);
        failures = 0;
      } catch (error) {
        if (sessionId !== sessionIdRef.current) return;
        failures += 1;
        const message = timedOut ? 'HTTP 请求超时' : error instanceof Error ? error.message : 'HTTP 轮询失败';
        // Initial attempt plus at most two retries; stale data must not appear live.
        setState((previous) => ({ ...previous, isConnecting: false, isCapturing: false, error: message }));
        if (failures >= 3) {
          stopCapture();
          setState({ ...IDLE, error: `${message}（连续失败 3 次，已停止）` });
          return;
        }
      } finally {
        window.clearTimeout(timeout);
      }
      if (sessionId === sessionIdRef.current) timer = window.setTimeout(() => { void poll(); }, interval);
    };
    void poll();
    return true;
  }, [applyFrame, stopCapture]);

  const startSerialCapture = useCallback(async ({ baudRate, label }: { baudRate: number; label?: string }) => {
    stopCapture();
    const sessionId = sessionIdRef.current;
    const serial = (navigator as Navigator & { serial?: { requestPort(): Promise<SerialPort> } }).serial;
    if (!serial) {
      setState({ ...IDLE, error: '当前浏览器不支持 Web Serial，请使用 Chrome 系内浏览器' });
      return false;
    }
    setState({ ...IDLE, isConnecting: true, sourceLabel: label ?? `串口 ${baudRate}`, activeTransport: 'serial' });
    let port: SerialPort | null = null;
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    let closing: Promise<void> | null = null;
    const close = () => {
      if (closing) return closing;
      const activeReader = reader;
      const activePort = port;
      reader = null;
      port = null;
      closing = (async () => {
        if (activeReader) {
          await activeReader.cancel().catch(() => {});
          activeReader.releaseLock();
        }
        await activePort?.close().catch(() => {});
      })();
      return closing;
    };
    try {
      // requestPort is called before any await, preserving its user gesture.
      port = await serial.requestPort();
      if (sessionId !== sessionIdRef.current) return false;
      await port.open({ baudRate });
      if (sessionId !== sessionIdRef.current) { await close(); return false; }
      if (!port.readable) throw new Error('串口没有可读数据流');
      reader = port.readable.getReader();
      const activeReader = reader;
      cleanupRef.current = () => { void close(); };
      setState((previous) => ({ ...previous, isConnecting: false, isCapturing: true }));
      const readLoop = async () => {
        const decoder = new TextDecoder();
        let buffer = '';
        try {
          while (sessionId === sessionIdRef.current) {
            const { value, done } = await activeReader.read();
            if (sessionId !== sessionIdRef.current || done) break;
            buffer += decoder.decode(value, { stream: true });
            if (buffer.length > 1024 * 1024) throw new Error('串口单帧数据超过 1 MiB');
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() ?? '';
            for (const line of lines) {
              if (!line.trim()) continue;
              try {
                applyFrame(JSON.parse(line), label ?? `串口 ${baudRate}`, 'serial', sessionId);
              } catch (error) {
                if (sessionId === sessionIdRef.current) {
                  setState((previous) => ({ ...previous, error: error instanceof Error ? error.message : '串口数据格式错误' }));
                }
              }
            }
          }
          if (sessionId === sessionIdRef.current) setState({ ...IDLE, error: '串口已断开' });
        } catch (error) {
          if (sessionId === sessionIdRef.current) {
            setState({ ...IDLE, error: error instanceof Error ? error.message : '串口读取失败' });
          }
        } finally {
          await close();
        }
      };
      void readLoop();
      return true;
    } catch (error) {
      await close();
      if (sessionId === sessionIdRef.current) {
        setState({ ...IDLE, error: error instanceof Error ? error.message : '串口连接失败' });
      }
      return false;
    }
  }, [applyFrame, stopCapture]);

  useEffect(() => () => {
    sessionIdRef.current += 1;
    cleanupRef.current?.();
    cleanupRef.current = null;
  }, []);

  return { ...state, startWebSocketCapture, startHttpPollingCapture, startSerialCapture, stopCapture };
}
