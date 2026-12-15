import * as spur from '../../vendor/spur/dist/spur.mjs';
import { countingSteps } from '../model/counting.js';
import { python } from './python.js';

// The counting-based analyses: Python makes the CNF, SPUR (WebAssembly) counts its models,
// in all and per variable.
// In: { id, indexURL, model, known }; out: { id, started } when the counting begins (from then on
// the time limit runs), { id, part } per step, then { id, done }, or { id, error }.
self.addEventListener('message', async ({ data: { id, indexURL, model, parts, known } }) => {
  try {
    const input = JSON.parse((await python(indexURL)).counting_input(JSON.stringify(model)));
    self.postMessage({ id, started: true });
    const steps = countingSteps(input, spur, { parts, known });
    for await (const part of steps) self.postMessage({ id, part });
    self.postMessage({ id, done: true });
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
});
