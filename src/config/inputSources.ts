export type InputSourceId = 'microphone' | 'audio-file' | 'external-device';

export interface InputSourceOption {
  id: InputSourceId;
  label: string;
  shortLabel: string;
  description: string;
  supportsCalibration: boolean;
  startLabel: string;
  idleHint: string;
}

export const INPUT_SOURCE_OPTIONS: InputSourceOption[] = [
  {
    id: 'microphone',
    label: '麦克风',
    shortLabel: '麦克风',
    description: '适合现场采集、说话、外放回采和设备环境分析。',
    supportsCalibration: true,
    startLabel: '开始采集',
    idleHint: '点击麦克风按钮开始现场采集',
  },
  {
    id: 'audio-file',
    label: '音频文件',
    shortLabel: '文件',
    description: '导入本地音频文件，直接分析数字音频内容。',
    supportsCalibration: false,
    startLabel: '选择文件',
    idleHint: '选择一个本地音频文件开始分析',
  },
  {
    id: 'external-device',
    label: '外部设备',
    shortLabel: '设备',
    description: '接入 WebSocket、HTTP 或串口输出的 FFT 频谱数据。',
    supportsCalibration: false,
    startLabel: '连接设备',
    idleHint: '配置接口后连接外部频谱数据源',
  },
];

export const DEFAULT_INPUT_SOURCE = INPUT_SOURCE_OPTIONS[0];
