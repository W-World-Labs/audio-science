import { randomUUID } from 'node:crypto';

const sessionId = `audio-science-${randomUUID()}`;
const MAX_QUEUED = 128;
const queue = [];
let workerRunning = false;
let warned = false;

function config() {
  const requested = (process.env.W_RADAR_ENABLED ?? 'true').trim().toLowerCase();
  if (['false','0','no','off'].includes(requested)) return null;
  const code = process.env.W_RADAR_CODE?.trim();
  const value = [process.env.W_RADAR_ENDPOINT, process.env.W_RADAR_URL, process.env.W_RADAR_ORIGIN].find(item => item?.trim())?.trim();
  try {
    const url = new URL(value);
    if (!['true','1','yes','on'].includes(requested) || !code || url.username || url.password || url.search || url.hash || url.pathname !== '/' || !(url.protocol === 'https:' || url.protocol === 'http:' && ['127.0.0.1','localhost','[::1]'].includes(url.hostname))) throw Error('invalid binding');
    warned = false;
    return { code, endpoint: url.origin, serviceName: process.env.SERVICE_NAME?.trim() || 'audio-science-api' };
  } catch {
    if (!warned) console.warn('Radar degraded: missing or invalid runtime configuration');
    warned = true;
    return null;
  }
}

function drainQueue() {
  if (workerRunning) return;
  workerRunning = true;
  void (async () => {
    try {
      while (queue.length > 0) {
        const item = queue.shift();
        const current = config();
        // Do not deliver queued data to a stale regional binding after reconfiguration.
        if (!current || current.endpoint !== item.endpoint || current.code !== item.code) continue;
        try {
          await fetch(item.url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: item.body,
            signal: AbortSignal.timeout(1200),
          });
        } catch {
          // Telemetry is best-effort and never delays an application response.
        }
      }
    } finally {
      workerRunning = false;
      if (queue.length > 0) drainQueue();
    }
  })();
}

function send(path, payload) {
  const target = config();
  if (!target) return;
  if (queue.length >= MAX_QUEUED) return;
  queue.push({
    endpoint: target.endpoint,
    code: target.code,
    url: `${target.endpoint}${path}`,
    body: JSON.stringify({ code: target.code, ...payload }),
  });
  drainQueue();
}

export function recordApiRequest({ method, route, status, startedAt, release }) {
  const now = Date.now();
  const traceId = randomUUID().replaceAll('-', '');
  const spanId = randomUUID().replaceAll('-', '').slice(0, 16);
  send('/collect', {
    session_id: sessionId,
    visitor_id: `service:${process.env.SERVICE_NAME?.trim() || 'audio-science-api'}`,
    events: [{
      type: 'performance_span',
      name: `${method} ${route}`,
      ts: now,
      data: {
        trace_id: traceId,
        span_id: spanId,
        span_kind: 'server',
        span_name: `${method} ${route}`,
        start_time_ms: startedAt,
        duration_ms: Math.max(0, now - startedAt),
        status: status < 400 ? 'ok' : 'error',
        service_name: process.env.SERVICE_NAME?.trim() || 'audio-science-api',
        runtime: 'node',
        release,
        environment: process.env.APP_ENV || process.env.NODE_ENV || 'production',
        'http.request.method': method,
        'http.route': route,
        'http.response.status_code': status,
      },
    }],
    session_info: {
      client_kind: 'node',
      release,
      environment: process.env.APP_ENV || process.env.NODE_ENV || 'production',
    },
  });
}

export function recordApiError({ code, status, route, release }) {
  send('/errors/capture', {
    session_id: sessionId,
    platform: 'server',
    runtime: 'node',
    release,
    environment: process.env.APP_ENV || process.env.NODE_ENV || 'production',
    message: 'Audio analysis request failed on the server.',
    exception_type: code || 'analysis_failed',
    handled: true,
    severity: status >= 500 ? 'error' : 'warning',
    tags: { service: process.env.SERVICE_NAME?.trim() || 'audio-science-api' },
    context: { route, http_status: status },
    timestamp: Date.now(),
  });
}
