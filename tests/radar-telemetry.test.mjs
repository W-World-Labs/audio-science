import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recordApiRequest } from '../server/radar-telemetry.mjs';

test('Radar request telemetry has one sender and drops work beyond the bounded queue', async () => {
  const originalFetch = globalThis.fetch;
  const originalCode = process.env.W_RADAR_CODE;
  const originalEndpoint = process.env.W_RADAR_ENDPOINT;
  process.env.W_RADAR_CODE = 'test-code';
  process.env.W_RADAR_ENDPOINT = 'https://radar.invalid';

  let releaseFirst;
  const firstRequest = new Promise((resolve) => { releaseFirst = resolve; });
  let calls = 0;
  let active = 0;
  let maxActive = 0;
  globalThis.fetch = async (_url, options) => {
    calls += 1;
    active += 1;
    maxActive = Math.max(maxActive, active);
    if (calls === 1) await firstRequest;
    else await new Promise((resolve) => setTimeout(resolve, 1));
    active -= 1;
    return new Response(null, { status: 202 });
  };

  try {
    for (let index = 0; index < 300; index += 1) {
      recordApiRequest({ method: 'GET', route: '/api/health', status: 200, startedAt: Date.now(), release: 'test' });
    }
    assert.equal(calls, 1, 'only one telemetry request may be active');
    releaseFirst();
    for (let attempt = 0; attempt < 100 && (calls < 129 || active > 0); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(calls, 129, 'one active item plus 128 queued items are accepted');
    assert.equal(active, 0);
    assert.equal(maxActive, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalCode === undefined) delete process.env.W_RADAR_CODE;
    else process.env.W_RADAR_CODE = originalCode;
    if (originalEndpoint === undefined) delete process.env.W_RADAR_ENDPOINT;
    else process.env.W_RADAR_ENDPOINT = originalEndpoint;
  }
});
