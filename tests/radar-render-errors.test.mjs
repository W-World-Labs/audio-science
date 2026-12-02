import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reportReactRenderError } from '../src/utils/radar-render-errors.ts';

test('React render errors wait briefly for Radar and only send generic, safe context', async () => {
  const originalWindow = globalThis.window;
  const captured = [];
  globalThis.window = { setTimeout };

  try {
    for (let index = 0; index < 25; index += 1) {
      reportReactRenderError(`\n    at Component${index} (https://example.test/src/App.tsx?token=private:42:8)`);
    }
    setTimeout(() => {
      globalThis.window.Radar = {
        captureMessage: (...args) => captured.push(args),
      };
    }, 70);
    await new Promise((resolve) => setTimeout(resolve, 130));

    assert.equal(captured.length, 20, 'pending errors stay within the 20 item cap');
    assert.equal(captured[0][0], 'React render error');
    assert.equal(captured[0][1], 'error');
    assert.deepEqual(captured[0][2], {
      tags: { category: 'react_render' },
      context: { boundary: 'application', component: 'Component5' },
    });
    assert.equal(JSON.stringify(captured).includes('private'), false);
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});
