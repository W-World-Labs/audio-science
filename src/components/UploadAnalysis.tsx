import { useEffect, useMemo, useRef, useState } from 'react';

import { SpectrogramCanvas } from './SpectrogramCanvas';

interface AnalysisResult {
  schemaVersion: 1;
  durationSeconds: number;
  source: { sampleRate: number; channels: number; codec: string; format: string };
  analysis: { sampleRate: number; channels: number; fftSize: number; frequencyResolutionHz: number };
  levels: { rmsDbfs: number | null; peakDbfs: number | null; crestFactorDb: number | null; clippedSampleRatio: number };
  dominantFrequencyHz: number | null;
  spectrum: { frequencyHz: number[]; dbfs: number[] };
  spectrogram: { timesSeconds: number[]; maxFrequencyHz: number; floorDbfs: number; ceilingDbfs: number; rows: number[][] };
  waveform: { timeSeconds: number; min: number; max: number }[];
}

function formatDb(value: number | null) { return value === null ? '−∞ dBFS' : `${value.toFixed(1)} dBFS`; }

function AnalysisPlot({ result, kind }: { result: AnalysisResult; kind: 'spectrum' | 'waveform' }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const label = kind === 'spectrum' ? '平均频谱：横轴为对数频率 Hz，纵轴为 dBFS'
    : '波形包络：横轴为时间，纵轴为归一化幅度';
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const context = canvas.getContext('2d');
      if (!context) return;
      const width = Math.max(1, canvas.clientWidth), height = 180;
      const ratio = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio); canvas.height = height * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.fillStyle = '#0a0a0f'; context.fillRect(0, 0, width, height);
      const left = 45, right = width - 15, top = 12, bottom = height - 26;
      const w = Math.max(1, right - left), h = bottom - top;
      context.font = '11px sans-serif'; context.fillStyle = '#a0a0b0';
      if (kind === 'spectrum') {
        for (const level of [-100, -50, 0]) {
          const y = bottom - (level + 100) / 100 * h;
          context.fillStyle = '#a0a0b0'; context.fillText(`${level}`, 6, y + 4);
          context.strokeStyle = '#242435'; context.beginPath(); context.moveTo(left, y); context.lineTo(right, y); context.stroke();
        }
        context.strokeStyle = '#00d4ff'; context.beginPath();
        let first = true;
        result.spectrum.frequencyHz.forEach((frequency, i) => {
          if (frequency < 20) return;
          const x = left + Math.log(frequency / 20) / Math.log(24000 / 20) * w;
          const y = bottom - Math.max(0, Math.min(100, result.spectrum.dbfs[i] + 100)) / 100 * h;
          if (first) context.moveTo(x, y); else context.lineTo(x, y);
          first = false;
        });
        context.stroke(); context.fillStyle = '#a0a0b0';
        for (const frequency of [20, 200, 2000, 20000]) {
          const x = left + Math.log(frequency / 20) / Math.log(24000 / 20) * w;
          context.fillText(frequency >= 1000 ? `${frequency / 1000}k` : `${frequency}`, x - 8, height - 7);
        }
      } else {
        context.strokeStyle = '#00ff88'; context.beginPath();
        result.waveform.forEach((point) => {
          const x = left + point.timeSeconds / result.durationSeconds * w;
          context.moveTo(x, top + (1 - Math.min(1, point.max)) / 2 * h);
          context.lineTo(x, top + (1 - Math.max(-1, point.min)) / 2 * h);
        });
        context.stroke(); context.fillStyle = '#a0a0b0';
        context.fillText('+1', 10, top + 8); context.fillText('−1', 10, bottom);
        context.fillText('0s', left, height - 7); context.fillText(`${result.durationSeconds.toFixed(2)}s`, Math.max(left, right - 50), height - 7);
      }
    };
    const observer = new ResizeObserver(draw);
    observer.observe(canvas); draw();
    return () => observer.disconnect();
  }, [result, kind]);
  return <canvas className="analysis-plot" ref={ref} aria-label={label} role="img" />;
}

export function UploadAnalysis({ onClose }: { onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [viewMode, setViewMode] = useState<'3d' | '2d'>('2d');
  const frames = useMemo(() => result ? (result.spectrogram.rows.length === 1 ? [result.spectrogram.rows[0], result.spectrogram.rows[0]] : result.spectrogram.rows).map(row => Uint8Array.from(row)) : undefined, [result]);
  const activeRef = useRef<AbortController | null>(null);
  useEffect(() => () => { activeRef.current?.abort(); activeRef.current = null; }, []);

  const analyze = async () => {
    if (!file || pending) return;
    const controller = new AbortController();
    activeRef.current = controller;
    let timedOut = false;
    const timer = window.setTimeout(() => { timedOut = true; controller.abort(); }, 90000);
    setPending(true); setError(null); setResult(null);
    try {
      const response = await fetch('/api/analyze', { method: 'POST', body: file,
        headers: { 'Content-Type': file.type || 'application/octet-stream' }, signal: controller.signal });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message || '分析服务暂不可用，请稍后重试');
      if (payload.schemaVersion !== 1 || !payload.spectrum || !payload.spectrogram) throw new Error('服务返回了无法读取的分析结果');
      if (activeRef.current === controller) setResult(payload as AnalysisResult);
    } catch (cause) {
      if (activeRef.current === controller) {
        setError(controller.signal.aborted ? timedOut ? '上传或分析超时，请重试' : '分析已取消'
          : cause instanceof Error ? cause.message : '上传分析失败');
      }
    } finally {
      window.clearTimeout(timer);
      if (activeRef.current === controller) { activeRef.current = null; setPending(false); }
    }
  };

  const downloadResult = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'audio-science-analysis.json'; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return <section className="upload-analysis" role="dialog" aria-modal="false" aria-labelledby="upload-title">
    <div className="analysis-heading"><h2 id="upload-title">上传音频分析</h2>
      <button className="control-button" onClick={onClose} aria-label="关闭上传分析">关闭</button></div>
    <p>选择音频并点击“开始分析”后，文件会上传到服务器。临时文件处理后删除，不保存录音历史。</p>
    <p className="analysis-muted">支持 WAV、MP3、FLAC、OGG、M4A、WebM；最大 25 MiB，最长 60 秒。</p>
    <label className="analysis-file">音频文件
      <input type="file" accept="audio/*,.m4a,.webm" onChange={(event) => {
        activeRef.current?.abort(); activeRef.current = null;
        const next = event.target.files?.[0] ?? null;
        setPending(false); setResult(null);
        setError(next && next.size > 25 * 1024 * 1024 ? '音频文件不能超过 25 MiB' : null);
        setFile(next && next.size <= 25 * 1024 * 1024 ? next : null);
      }} /></label>
    <div className="analysis-actions">
      <button className="control-button start" onClick={() => { void analyze(); }} disabled={!file || pending}>开始分析</button>
      {pending && <button className="control-button" onClick={() => activeRef.current?.abort()}>取消分析</button>}
      {pending && <span role="status">上传并分析中…</span>}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {result && <div className="analysis-result">
      <h3>分析结果</h3>
      <dl className="analysis-metrics">
        <div><dt>时长</dt><dd>{result.durationSeconds.toFixed(2)} 秒</dd></div>
        <div><dt>原始音频</dt><dd>{result.source.sampleRate} Hz · {result.source.channels} 声道</dd></div>
        <div><dt>RMS 数字电平</dt><dd>{formatDb(result.levels.rmsDbfs)}</dd></div>
        <div><dt>峰值数字电平</dt><dd>{formatDb(result.levels.peakDbfs)}</dd></div>
        <div><dt>主频估计</dt><dd>{result.dominantFrequencyHz === null ? '无明显主频' : `${result.dominantFrequencyHz.toFixed(1)} Hz`}</dd></div>
        <div><dt>接近满幅的采样</dt><dd>{(result.levels.clippedSampleRatio * 100).toFixed(3)}%</dd></div>
      </dl>
      <p className="analysis-muted">分析采用 48kHz 单声道混合；FFT {result.analysis.fftSize} 点、Hann 窗，频率分辨率 {result.analysis.frequencyResolutionHz.toFixed(2)} Hz。数字电平不是声压级 dB SPL。频谱与声谱图最多均匀选取 240 帧，短暂事件可能被遗漏。</p>
      <h4>平均频谱 · dBFS</h4><AnalysisPlot result={result} kind="spectrum" />
      <h4>声谱图 · 时间 / 频率</h4>
      <div className="analysis-actions" role="group" aria-label="上传结果频谱视图">
        <button className="control-button" aria-pressed={viewMode === '2d'} onClick={() => setViewMode('2d')}>2D 瀑布频谱图</button>
        <button className="control-button" aria-pressed={viewMode === '3d'} onClick={() => setViewMode('3d')}>3D 频谱图</button>
      </div>
      <div className="uploaded-spectrogram">
        <SpectrogramCanvas frequencyData={null} isCapturing={false} frames={frames}
          viewMode={viewMode} historyLength={Math.max(2, frames?.length ?? 2)} sampleRate={result.analysis.sampleRate}
          logScale={false} durationSeconds={result.durationSeconds} />
      </div>
      <p className="analysis-muted">3D 可拖动旋转、缩放；2D 横轴频率、纵轴时间，最新帧在上。两种视图使用相同分析数据，颜色表示 −100 至 0 dBFS；声谱图按 256 个频率组显示。</p>
      <h4>波形包络</h4><AnalysisPlot result={result} kind="waveform" />
      <button className="control-button" onClick={downloadResult}>下载分析 JSON</button>
    </div>}
  </section>;
}
