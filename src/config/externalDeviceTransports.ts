export type ExternalTransportId = 'websocket' | 'http-poll' | 'serial';

export interface ExternalTransportOption {
  id: ExternalTransportId;
  label: string;
  shortLabel: string;
  description: string;
}

export const EXTERNAL_TRANSPORT_OPTIONS: ExternalTransportOption[] = [
  {
    id: 'websocket',
    label: 'WebSocket',
    shortLabel: 'WS',
    description: '适合设备持续推送 FFT 数据，实时性最好。',
  },
  {
    id: 'http-poll',
    label: 'HTTP 轮询',
    shortLabel: 'HTTP',
    description: '适合设备提供 REST 接口，按固定间隔请求最新频谱。',
  },
  {
    id: 'serial',
    label: '串口',
    shortLabel: 'Serial',
    description: '适合 USB 串口设备持续输出逐帧 JSON 频谱。',
  },
];

export const DEFAULT_EXTERNAL_TRANSPORT = EXTERNAL_TRANSPORT_OPTIONS[0];
