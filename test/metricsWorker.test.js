import test from 'node:test';
import assert from 'node:assert';
import { MetricsClient } from '../js/worker/metricsClient.js';
import { MetricsSession } from '../js/model/metricsSession.js';
import { modelMetrics, metricsData, metricsFromData } from '../js/model/metrics.js';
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

test('stored metrics are taken as they are until the structure changes', async () => {
  const model = new FeatureModel({ features: { name: 'R', type: 'mandatory', children: [
    { name: 'A', type: 'optional' }, { name: 'B', type: 'optional' }
  ] }, constraints: ["'A' => 'B'"] });
  const stored = metricsFromData(JSON.parse(JSON.stringify(metricsData(modelMetrics(model.toJSON())))));
  assert.deepEqual(stored, modelMetrics(model.toJSON()));

  let messages = 0;
  const createWorker = () => {
    const worker = fakeWorker();
    return { ...worker, postMessage: message => { messages++; worker.postMessage(message); } };
  };
  const results = [];
  const client = new MetricsClient(model, { metrics: stored, createWorker, onResult: m => results.push(m), onError: assert.fail });
  model.rename(childPath(ROOT_PATH, 'A'), 'A2');
  assert.equal(await client.get(), stored);
  assert.equal(messages, 0, 'nothing to compute');
  assert.equal(results.length, 1, 'a rename is still told');

  model.setType(childPath(ROOT_PATH, 'A2'), 'xor');
  assert.equal(client.current, false);
  assert.deepEqual(await client.get(), modelMetrics(model.toJSON()));
});

