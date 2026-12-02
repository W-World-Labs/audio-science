// 音高检测工具
// 标准音高 A4 = 440Hz

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export interface PitchInfo {
    frequency: number;
    noteName: string;
    octave: number;
    cents: number; // 与标准音高的偏差（音分）
    fullName: string;
}

/**
 * 将频率转换为音高信息
 * @param frequency 频率 (Hz)
 * @returns 音高信息
 */
export function frequencyToPitch(frequency: number): PitchInfo | null {
    if (frequency <= 0 || !isFinite(frequency)) return null;

    // 计算相对于 A4 (440Hz) 的半音数
    const semitones = 12 * Math.log2(frequency / 440);
    const roundedSemitones = Math.round(semitones);

    // 计算音分偏差
    const cents = Math.round((semitones - roundedSemitones) * 100);

    // 计算音符索引和八度
    const noteIndex = ((roundedSemitones % 12) + 12 + 9) % 12; // A4 对应索引 9
    const octave = Math.floor((roundedSemitones + 9) / 12) + 4;

    const noteName = NOTE_NAMES[noteIndex];
    const fullName = `${noteName}${octave}`;

    return {
        frequency,
        noteName,
        octave,
        cents,
        fullName,
    };
}

/**
 * 从频谱数据中检测主频率
 * @param frequencyData FFT 频谱数据
 * @param sampleRate 采样率
 * @param minFreq 最小检测频率
 * @param maxFreq 最大检测频率
 * @returns 主频率
 */
export function detectDominantFrequency(
    frequencyData: Uint8Array,
    sampleRate: number,
    minFreq: number = 50,
    maxFreq: number = 2000
): number {
    if (!frequencyData.length || !Number.isFinite(sampleRate) || sampleRate <= 0
        || !Number.isFinite(minFreq) || !Number.isFinite(maxFreq) || minFreq >= maxFreq) return 0;
    const nyquist = sampleRate / 2;
    const binCount = frequencyData.length;
    const freqPerBin = nyquist / binCount;

    const minBin = Math.max(0, Math.ceil(minFreq / freqPerBin));
    const maxBin = Math.min(binCount - 1, Math.ceil(maxFreq / freqPerBin));

    let maxValue = 0;
    let maxIndex = minBin;

    for (let i = minBin; i <= maxBin; i++) {
        if (frequencyData[i] > maxValue) {
            maxValue = frequencyData[i];
            maxIndex = i;
        }
    }

    if (maxValue <= 30) return 0;

    // 使用抛物线插值提高精度
    if (maxIndex > minBin && maxIndex < maxBin && maxValue > 30) {
        const y1 = frequencyData[maxIndex - 1];
        const y2 = frequencyData[maxIndex];
        const y3 = frequencyData[maxIndex + 1];
        const denominator = y1 - 2 * y2 + y3;
        const delta = denominator === 0 ? 0 : 0.5 * (y1 - y3) / denominator;
        const refinedIndex = maxIndex + delta;
        return refinedIndex * freqPerBin;
    }

    return maxIndex * freqPerBin;
}

/**
 * 常用音乐频率参考
 */
export const MUSIC_FREQUENCIES = {
    // 吉他标准调音
    guitar: [
        { name: 'E2', freq: 82.41 },
        { name: 'A2', freq: 110 },
        { name: 'D3', freq: 146.83 },
        { name: 'G3', freq: 196 },
        { name: 'B3', freq: 246.94 },
        { name: 'E4', freq: 329.63 },
    ],
    // 钢琴中央八度
    piano: [
        { name: 'C4', freq: 261.63 },
        { name: 'D4', freq: 293.66 },
        { name: 'E4', freq: 329.63 },
        { name: 'F4', freq: 349.23 },
        { name: 'G4', freq: 392 },
        { name: 'A4', freq: 440 },
        { name: 'B4', freq: 493.88 },
    ],
};
