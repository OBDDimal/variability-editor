import test from 'node:test';
import assert from 'node:assert';
import { MetricsClient } from '../js/worker/metricsClient.js';
import { MetricsSession } from '../js/model/metricsSession.js';
import { modelMetrics } from '../js/model/metrics.js';
import { FeatureModel } from '../js/model/featureModel.js';
import { childPath, ROOT_PATH } from '../js/model/paths.js';

// A worker in this thread: messages are copied and arrive later, as with a real one
function fakeWorker() {
  let listener;
  const session = new MetricsSession(reply => queueMicrotask(() => listener({ data: structuredClone(reply) })));
  return {
    addEventListener: (type, handler) => { if (type === 'message') listener = handler; },
    postMessage: message => {
      const copy = structuredClone(message);
      queueMicrotask(() => session.receive(copy));
    },
    terminate() {}
  };
}

test('the worker follows the model and keeps the metrics when nothing changed', async () => {
  const model = new FeatureModel({ features: { name: 'R', type: 'mandatory', children: [
    { name: 'A', type: 'optional' }, { name: 'B', type: 'optional' }
  ] }, constraints: ["'A' => 'B'"] });
  const results = [];
  const client = new MetricsClient(model, { createWorker: fakeWorker, onResult: m => results.push(m), onError: assert.fail });

  assert.deepEqual(await client.get(), modelMetrics(model.toJSON()));
  const first = client.metrics;
  model.rename(childPath(ROOT_PATH, 'A'), 'A2');
  model.setMeta({ author: 'x' });
  assert.equal(await client.get(), first);

  model.setType(childPath(ROOT_PATH, 'A2'), 'xor'); // needs the rename to have been repeated
  assert.deepEqual(await client.get(), modelMetrics(model.toJSON()));
  assert.equal(results.length, 3);
});
