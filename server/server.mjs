import http from 'node:http';
import { realpathSync } from 'node:fs';
import { mkdtemp, rm, open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { analyzeSamples, ANALYSIS_SAMPLE_RATE, MAX_DURATION_SECONDS } from './analysis.mjs';
import { recordApiError, recordApiRequest } from './radar-telemetry.mjs';

const runFile = promisify(execFile);
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const ALLOWED_FORMATS = 'wav,mp3,flac,ogg,mov,matroska,webm,aac,aiff,au';
class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

async function decodeAudio(file, signal) {
  try {
    const { stdout: metadata } = await runFile('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file,pipe',
      '-format_whitelist', ALLOWED_FORMATS, '-select_streams', 'a:0', '-show_entries',
      'stream=sample_rate,channels,codec_name:format=duration,format_name', '-of', 'json', file],
    { timeout: 5000, maxBuffer: 1024 * 1024, signal, killSignal: 'SIGKILL' });
    const probe = JSON.parse(metadata);
    const stream = probe.streams?.[0];
    if (!stream) throw new HttpError(422, 'no_audio', '文件不包含可解码的音轨');
    if (Number(probe.format?.duration) > MAX_DURATION_SECONDS + 0.05) {
      throw new HttpError(422, 'duration_limit', `音频最长支持 ${MAX_DURATION_SECONDS} 秒`);
    }
    const { stdout } = await runFile('ffmpeg', ['-v', 'error', '-nostdin', '-threads', '1',
      '-protocol_whitelist', 'file,pipe', '-format_whitelist', ALLOWED_FORMATS, '-i', file,
      '-map', '0:a:0', '-vn', '-sn', '-dn', '-t', String(MAX_DURATION_SECONDS + 1),
      '-threads', '1', '-ac', '1', '-ar', String(ANALYSIS_SAMPLE_RATE), '-f', 'f32le', 'pipe:1'],
    { encoding: 'buffer', timeout: 20000, maxBuffer: (MAX_DURATION_SECONDS + 2) * ANALYSIS_SAMPLE_RATE * 4,
      signal, killSignal: 'SIGKILL' });
    const count = Math.floor(stdout.length / 4);
    if (count > MAX_DURATION_SECONDS * ANALYSIS_SAMPLE_RATE) {
      throw new HttpError(422, 'duration_limit', `音频最长支持 ${MAX_DURATION_SECONDS} 秒`);
    }
    if (!count) throw new HttpError(422, 'no_audio', '音频没有可分析的采样数据');
    const samples = new Float32Array(count);
    for (let i = 0; i < count; i += 1) samples[i] = stdout.readFloatLE(i * 4);
    return { schemaVersion: 1,
      source: { sampleRate: Number(stream.sample_rate), channels: stream.channels, codec: stream.codec_name,
        format: probe.format?.format_name },
      ...analyzeSamples(samples),
    };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error.killed || error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
      throw new HttpError(504, 'analysis_timeout', '解码超时或音频数据超出分析限制');
    }
    if (error.code === 'ENOENT') throw new HttpError(503, 'decoder_unavailable', '音频解码服务暂不可用');
    throw new HttpError(422, 'invalid_audio', '无法解码该音频，请上传 WAV、MP3、FLAC、OGG、M4A 或 WebM 音频');
  }
}

function send(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff' });
  response.end(JSON.stringify(value));
}

export function createAudioServer({ maxConcurrent = 2, maxUploadBytes = MAX_UPLOAD_BYTES,
  tempRoot = tmpdir(), revision = 'development', perMinute = 8 } = {}) {
  let active = 0;
  const rates = new Map();
  const server = http.createServer(async (request, response) => {
    const startedAt = Date.now();
    let telemetryErrorCode;
    const telemetryMethod = ['GET', 'POST', 'HEAD', 'OPTIONS'].includes(request.method) ? request.method : 'OTHER';
    const apiRoute = request.url === '/api/health' ? '/api/health'
      : request.url === '/api/analyze' ? '/api/analyze' : null;
    if (apiRoute) {
      response.once('finish', () => {
        const release = process.env.APP_RELEASE || revision;
        recordApiRequest({ method: telemetryMethod, route: apiRoute, status: response.statusCode, startedAt, release });
        if (response.statusCode >= 500 && telemetryErrorCode !== 'busy') {
          recordApiError({ code: telemetryErrorCode, status: response.statusCode, route: apiRoute, release });
        }
      });
    }
    if (request.url === '/api/health' && request.method === 'GET') {
      send(response, 200, { service: 'audio-science', status: 'ok', revision }); return;
    }
    if (request.url !== '/api/analyze') {
      send(response, 404, { error: { code: 'not_found', message: '接口不存在' } }); return;
    }
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      send(response, 405, { error: { code: 'method_not_allowed', message: '请使用 POST 上传音频' } }); return;
    }
    const controller = new AbortController();
    let directory;
    let admitted = false;
    const abort = () => controller.abort();
    request.on('aborted', abort);
    response.on('close', () => { if (!response.writableFinished) abort(); });
    try {
      if (request.headers.origin) {
        let sameOrigin = false;
        try { sameOrigin = new URL(request.headers.origin).host === request.headers.host; } catch { /* reject malformed origin */ }
        if (!sameOrigin) throw new HttpError(403, 'origin_denied', '请从本站页面上传音频');
      }
      const ip = String(request.headers['x-real-ip'] || request.socket.remoteAddress);
      const now = Date.now();
      for (const [key, value] of rates) if (now - value.start >= 60000) rates.delete(key);
      const rate = rates.get(ip) ?? { start: now, count: 0 };
      if (rate.count >= perMinute || rates.size >= 10000 && !rates.has(ip)) {
        response.setHeader('Retry-After', '60');
        throw new HttpError(429, 'rate_limit', '上传过于频繁，请一分钟后重试');
      }
      if (active >= maxConcurrent) {
        response.setHeader('Retry-After', '5');
        throw new HttpError(503, 'busy', '分析服务繁忙，请稍后重试');
      }
      const length = request.headers['content-length'];
      if (length && Number(length) > maxUploadBytes) throw new HttpError(413, 'upload_limit', '音频文件不能超过 25 MiB');
      const contentType = String(request.headers['content-type'] || '').split(';')[0];
      if (!contentType.startsWith('audio/') && contentType !== 'application/octet-stream' && contentType !== 'video/webm' && contentType !== 'video/mp4') {
        throw new HttpError(415, 'content_type', '请直接上传音频文件内容');
      }
      active += 1; admitted = true;
      rate.count += 1; rates.set(ip, rate);
      directory = await mkdtemp(path.join(tempRoot, 'audio-science-'));
      const file = path.join(directory, 'input');
      const handle = await open(file, 'wx', 0o600);
      let received = 0;
      try {
        for await (const chunk of request.iterator({ destroyOnReturn: false })) {
          received += chunk.length;
          if (received > maxUploadBytes) throw new HttpError(413, 'upload_limit', '音频文件不能超过 25 MiB');
          await handle.writeFile(chunk);
        }
      } finally { await handle.close(); }
      if (!received) throw new HttpError(400, 'empty_upload', '请选择一个非空音频文件');
      if (controller.signal.aborted) return;
      const result = await decodeAudio(file, controller.signal);
      if (!controller.signal.aborted) send(response, 200, result);
    } catch (error) {
      telemetryErrorCode = error instanceof HttpError ? error.code : 'analysis_failed';
      if (!controller.signal.aborted && !response.headersSent) {
        const known = error instanceof HttpError;
        if (!request.complete) {
          response.setHeader('Connection', 'close');
          response.once('finish', () => request.destroy());
        }
        send(response, known ? error.status : 500, { error: {
          code: known ? error.code : 'analysis_failed', message: known ? error.message : '分析失败，请稍后重试',
        } });
      }
    } finally {
      if (directory) await rm(directory, { recursive: true, force: true }).catch(() => {});
      if (admitted) active -= 1;
    }
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  server.keepAliveTimeout = 5000;
  server.maxConnections = 64;
  server.maxRequestsPerSocket = 50;
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const revision = process.env.AUDIO_SCIENCE_REVISION || 'development';
  const port = Number(process.env.PORT || 55531);
  const server = createAudioServer({ revision });
  server.listen(port, '127.0.0.1', () => console.log(`Audio Science API listening on 127.0.0.1:${port}`));
  const shutdown = () => { server.close(); setTimeout(() => process.exit(0), 25000).unref(); };
  process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
}
