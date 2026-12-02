type RenderErrorContext = {
  tags: { category: 'react_render' };
  context: { boundary: 'application'; component?: string; source?: string; line?: number };
};

type RadarClient = {
  captureMessage?: (message: string, level: string, context: RenderErrorContext) => void;
};

const MAX_PENDING = 20;
const PENDING_TTL_MS = 5000;
const POLL_INTERVAL_MS = 50;
const pending: Array<{ context: RenderErrorContext; expiresAt: number }> = [];
let pollScheduled = false;

declare global {
  interface Window {
    Radar?: RadarClient;
  }
}

function safeContext(componentStack: string | null | undefined): RenderErrorContext {
  const context: RenderErrorContext['context'] = { boundary: 'application' };
  const firstFrame = componentStack?.split('\n').find((line) => line.trim().startsWith('at '));
  if (!firstFrame) return { tags: { category: 'react_render' }, context };

  const componentMatch = firstFrame.match(/^\s*at ([A-Za-z][\w.$]*)\s/);
  if (componentMatch) context.component = componentMatch[1].slice(0, 80);

  const sourceMatch = firstFrame.match(/(?:https?:\/\/[^/\s)]+)?(\/(?:src|assets)\/[A-Za-z0-9_./-]+\.(?:tsx?|jsx?|mjs)):(\d+):\d+\)?\s*$/);
  if (sourceMatch) {
    context.source = sourceMatch[1].slice(0, 200);
    context.line = Number(sourceMatch[2]);
  }
  return { tags: { category: 'react_render' }, context };
}

function flushPending() {
  pollScheduled = false;
  const now = Date.now();
  const captureMessage = window.Radar?.captureMessage;
  if (captureMessage) {
    while (pending.length > 0) {
      const item = pending.shift();
      if (item && item.expiresAt > now) {
        captureMessage.call(window.Radar, 'React render error', 'error', item.context);
      }
    }
    return;
  }

  while (pending.length > 0 && pending[0].expiresAt <= now) pending.shift();
  if (pending.length > 0) scheduleFlush();
}

function scheduleFlush() {
  if (pollScheduled) return;
  pollScheduled = true;
  window.setTimeout(flushPending, POLL_INTERVAL_MS);
}

export function reportReactRenderError(componentStack: string | null | undefined) {
  const context = safeContext(componentStack);
  const captureMessage = window.Radar?.captureMessage;
  if (captureMessage) {
    captureMessage.call(window.Radar, 'React render error', 'error', context);
    return;
  }
  if (pending.length >= MAX_PENDING) pending.shift();
  pending.push({ context, expiresAt: Date.now() + PENDING_TTL_MS });
  scheduleFlush();
}
