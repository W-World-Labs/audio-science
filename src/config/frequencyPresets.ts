export interface FrequencyPreset {
  id: string;
  label: string;
  min: number;
  max: number;
  description: string;
}

export interface FrequencyPresetGroup {
  id: string;
  label: string;
  presets: FrequencyPreset[];
}

function preset(
  id: string,
  label: string,
  min: number,
  max: number,
  description: string,
): FrequencyPreset {
  return { id, label, min, max, description };
}

export const FREQUENCY_PRESET_GROUPS: FrequencyPresetGroup[] = [
  {
    id: 'general',
    label: '通用观察',
    presets: [
      preset('full-spectrum', '全频段', 20, 24000, '完整观察整体能量分布，适合先看全局。'),
      preset('sub-low', '超低频', 20, 60, '查看下潜、震感、低频噪声和底鼓尾部。'),
      preset('low-profile', '低频轮廓', 20, 250, '观察低频堆积、轰鸣、共振和节奏基础。'),
      preset('low-mid-body', '低中频主体', 120, 1200, '适合看主体厚度、箱体感和闷浊区。'),
      preset('mid-core', '中频主体', 250, 4000, '聚焦主体纹理、乐器主体和人声骨架。'),
      preset('high-detail', '高频细节', 4000, 16000, '查看齿音、毛刺、空气感和高频噪声。'),
      preset('ultra-high', '超高频边缘', 16000, 24000, '适合观察超高频噪声和硬件上限附近能量。'),
    ],
  },
  {
    id: 'octave',
    label: '标准倍频程',
    presets: [
      preset('octave-31', '31.5Hz 倍频程', 22, 44, '适合建筑低频、次低频和工频低端观察。'),
      preset('octave-63', '63Hz 倍频程', 44, 88, '适合底鼓、工频低谐波和低频振动观察。'),
      preset('octave-125', '125Hz 倍频程', 88, 177, '适合低频主体、嗡鸣和机壳共振分析。'),
      preset('octave-250', '250Hz 倍频程', 177, 355, '适合浑浊感、低中频共振和结构传递。'),
      preset('octave-500', '500Hz 倍频程', 355, 710, '适合主体厚度、机械声染色和语音骨架。'),
      preset('octave-1k', '1kHz 倍频程', 710, 1420, '适合可懂度核心、音色存在感和异常尖峰。'),
      preset('octave-2k', '2kHz 倍频程', 1420, 2840, '适合攻击感、告警音和语音清晰区。'),
      preset('octave-4k', '4kHz 倍频程', 2840, 5680, '适合齿音、金属摩擦和尖锐噪声。'),
      preset('octave-8k', '8kHz 倍频程', 5680, 11360, '适合亮度、漏气声、风噪和高频异常。'),
      preset('octave-16k', '16kHz 倍频程', 11360, 22720, '适合空气感、电子啸叫和超高频边缘观察。'),
    ],
  },
  {
    id: 'audio',
    label: '音频制作',
    presets: [
      preset('sub-bass', '次低频', 20, 60, '适合观察下潜、低鼓尾部和超低频能量。'),
      preset('kick-bass', '底鼓/贝斯', 50, 120, '适合看底鼓冲击和贝斯根音分布。'),
      preset('bass-rhythm', '低频节奏', 60, 250, '适合看贝斯、底鼓和节奏力度区域。'),
      preset('mud-boxiness', '浑浊/箱体', 120, 500, '适合排查浑浊、发闷和箱体共振问题。'),
      preset('instrument-body', '主体厚度', 500, 2000, '聚焦音色核心、主体存在感和音高走向。'),
      preset('presence', '清晰度', 2000, 6000, '适合看攻击感、清晰度和穿透力。'),
      preset('brilliance', '明亮度', 6000, 12000, '适合看边缘感、亮度和鼓镲信息。'),
      preset('air', '空气感', 12000, 20000, '适合看空间感、丝滑度和高频粗糙度。'),
    ],
  },
  {
    id: 'voice',
    label: '语音分析',
    presets: [
      preset('male-fundamental', '男声基频', 80, 180, '观察男声基频稳定性、飘移和抖动。'),
      preset('female-fundamental', '女声基频', 160, 300, '观察女声基频、抖动和能量集中区。'),
      preset('child-fundamental', '童声基频', 250, 450, '适合儿童语音、尖细声源和高音区。'),
      preset('vowel-formants', '元音共振峰', 300, 1200, '适合观察元音开口度和主要共振峰变化。'),
      preset('speech-core', '语音主体', 300, 3400, '适合对讲、语音识别和可懂度分析。'),
      preset('speech-intelligibility', '语音清晰区', 1000, 4000, '适合查看辅音识别度和播报清晰度。'),
      preset('sibilance', '齿音辅音', 4000, 8000, '适合观察 s、sh、t 等高频辅音细节。'),
      preset('breath-noise', '呼吸/噪声', 8000, 16000, '适合查看气声、喷麦和环境高频噪声。'),
    ],
  },
  {
    id: 'music',
    label: '乐器演奏',
    presets: [
      preset('bass-guitar', '贝斯线', 40, 250, '适合观察电贝斯、低音提琴和低音轮廓。'),
      preset('guitar-body', '吉他主体', 80, 1200, '适合观察吉他箱体、拨弦主体和和弦密度。'),
      preset('piano-main', '钢琴主体', 27, 4200, '适合观察钢琴主要音区和和声音型分布。'),
      preset('strings-woodwinds', '弦乐/木管', 200, 5000, '适合看弦乐线条、木管音色和中高频纹理。'),
      preset('percussion-attack', '打击起音', 2000, 10000, '适合观察鼓点攻击、拨片和瞬态能量。'),
      preset('cymbal-shimmer', '镲片泛音', 5000, 16000, '适合看镲片尾韵、泛音层次和高频颗粒。'),
    ],
  },
  {
    id: 'instrument',
    label: '仪器/示波 FFT',
    presets: [
      preset('mains', '工频基波', 45, 65, '适合观察 50/60Hz 基波及频漂。'),
      preset('mains-harmonics', '工频谐波', 50, 1000, '适合查看 2 到 20 次谐波和污染。'),
      preset('low-resonance', '低频共振', 20, 120, '适合结构共振、台面振动和缓慢摇摆。'),
      preset('mechanical-vibration', '机械振动', 20, 500, '适合查看转动、敲击和结构共振。'),
      preset('bearing-friction', '轴承/摩擦', 500, 5000, '适合看摩擦尖峰、轴承磨损和啸叫征兆。'),
      preset('broadband-diagnostic', '宽带诊断', 20, 5000, '适合 FFT 模式下的通用故障初筛。'),
      preset('high-pitched-noise', '高频啸叫', 5000, 16000, '适合观察线圈叫、漏气和高频异响。'),
    ],
  },
  {
    id: 'environment',
    label: '环境与告警',
    presets: [
      preset('room-rumble', '室内低频', 20, 120, '适合空调、地面传振和建筑低频隆隆声。'),
      preset('traffic-noise', '交通噪声', 50, 1000, '适合车辆通过、道路背景和城市底噪分析。'),
      preset('fan-hvac', '风机/HVAC', 80, 2500, '适合风机叶片、风道共振和持续机械声。'),
      preset('alarm-range', '告警提示音', 800, 4000, '适合蜂鸣、提示音和电子警报器分析。'),
      preset('indoor-ambience', '室内环境声', 150, 8000, '适合会议室、商场和公共空间声景观察。'),
      preset('outdoor-hiss', '风噪/嘶声', 4000, 16000, '适合风噪、漏气声和环境高频嘶声分析。'),
    ],
  },
];

export const DEFAULT_FREQUENCY_PRESET = FREQUENCY_PRESET_GROUPS[0].presets[0];

export const FREQUENCY_PRESETS = FREQUENCY_PRESET_GROUPS.flatMap((group) => group.presets);
