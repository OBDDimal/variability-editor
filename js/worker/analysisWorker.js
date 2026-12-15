import { python } from './python.js';

// The SAT-based analyses. In: { id, indexURL, model, parts, known }; out: { id, part } per step of the
// analysis, then { id, done }, or { id, error }.
self.addEventListener('message', async ({ data: { id, indexURL, model, parts, known } }) => {
  try {
    const steps = (await python(indexURL)).analyze(JSON.stringify(model), JSON.stringify(parts), JSON.stringify(known));
    for (const step of steps) self.postMessage({ id, part: JSON.parse(step) });
    steps.destroy();
    self.postMessage({ id, done: true });
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
});
