import type { CalibrationModeId } from '../utils/audioCalibration';

export interface VisualizationTemplate {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  presetId: string;
  historyLength: number;
  gain: number;
  logScale: boolean;
  showPitch: boolean;
  recommendedCalibrationMode?: CalibrationModeId;
}

export interface VisualizationTemplateGroup {
  id: string;
  label: string;
  templates: VisualizationTemplate[];
}

function template(
  id: string,
  label: string,
  shortLabel: string,
  description: string,
  presetId: string,
  historyLength: number,
  gain: number,
  logScale: boolean,
  showPitch: boolean,
  recommendedCalibrationMode?: CalibrationModeId,
): VisualizationTemplate {
  return {
    id,
    label,
    shortLabel,
    description,
    presetId,
    historyLength,
    gain,
    logScale,
    showPitch,
    recommendedCalibrationMode,
  };
}

export const VISUALIZATION_TEMPLATE_GROUPS: VisualizationTemplateGroup[] = [
  {
    id: 'general',
    label: '通用模式',
    templates: [
      template('universal-scanner', '全能扫描', '全能', '适合第一次接入未知声源，优先看全局分布与主要峰值。', 'full-spectrum', 200, 1.0, true, false),
      template('wideband-monitor', '宽带观察', '宽带', '适合看整体趋势、频谱外形和宽带异常。', 'broadband-diagnostic', 240, 1.2, true, false, 'click'),
      template('detail-inspector', '高频细查', '细查', '适合查齿音、啸叫、摩擦尖峰和高频毛刺。', 'high-detail', 180, 1.3, true, false, 'click'),
    ],
  },
  {
    id: 'voice',
    label: '语音/拾音',
    templates: [
      template('speech-dialogue', '语音对话', '对话', '适合人声主体和语音清晰度观察。', 'speech-core', 220, 1.4, true, false, 'voice'),
      template('vocal-pitch', '音高校准', '音高', '适合说话、哼唱和单音基频跟踪。', 'vowel-formants', 180, 1.5, true, true, 'voice'),
      template('conference-room', '会议拾音', '会议', '适合会议室、多人口播和室内语音环境。', 'indoor-ambience', 260, 1.6, true, false, 'voice'),
    ],
  },
  {
    id: 'music',
    label: '音乐/演奏',
    templates: [
      template('music-overview', '音乐总览', '音乐', '适合监听整体频谱平衡和编曲分布。', 'full-spectrum', 180, 1.0, true, false, 'sweep'),
      template('bass-focus', '低频聚焦', '低频', '适合底鼓、贝斯、低频节奏和轰鸣排查。', 'bass-rhythm', 220, 1.3, true, false, 'click'),
      template('instrument-practice', '乐器练习', '练习', '适合吉他、钢琴、木管等演奏主体观察。', 'instrument-body', 180, 1.1, true, true, 'voice'),
    ],
  },
  {
    id: 'diagnostic',
    label: '设备诊断',
    templates: [
      template('power-harmonics', '工频诊断', '工频', '适合看 50/60Hz 基波、谐波污染和供电异常。', 'mains-harmonics', 300, 2.0, false, false, 'sweep'),
      template('mechanical-vibration', '机械振动', '振动', '适合转动、共振、轴承与结构振动分析。', 'mechanical-vibration', 320, 2.2, false, false, 'click'),
      template('fan-noise', '风机/通风', '风机', '适合风机叶片、风道共振和持续噪声。', 'fan-hvac', 260, 1.8, true, false, 'sweep'),
      template('loopback-check', '扫频回采', '回采', '适合播放参考扫频并评估扬声器加麦克风链路响应。', 'full-spectrum', 160, 1.0, true, false, 'sweep'),
    ],
  },
];

export const DEFAULT_VISUALIZATION_TEMPLATE = VISUALIZATION_TEMPLATE_GROUPS[0].templates[0];

export const VISUALIZATION_TEMPLATES = VISUALIZATION_TEMPLATE_GROUPS.flatMap((group) => group.templates);
