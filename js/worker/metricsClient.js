import { REPLAY } from '../model/metricsSession.js';

const startWorker = () => new Worker(new URL('./metricsWorker.js', import.meta.url), { type: 'module' });

// The metrics of `model` (see modelMetrics), computed in a worker of its own.
//   onResult(metrics)   the metrics of the model as it is now; `metrics` is the same array
//                       as before when a change did not touch them
//   onError(message)    they could not be computed
export class MetricsClient {
  #seq = 0; // of the last message
  #done = 0; // of the last reply
  #waiting = [];

  constructor(model, { onResult, onError, createWorker = startWorker }) {
    this.model = model;
    this.metrics = null; // the last ones; null until the first have arrived
    this.onResult = onResult;
    this.onError = onError;
    this.worker = createWorker();
    this.worker.addEventListener('message', ({ data }) => this.#receive(data));
    this.worker.addEventListener('error', event => onError?.(event.message));
    this.#send({ data: model.toJSON() });
    this.unsubscribe = model.on('change', change => {
      if (change.kind === 'meta') return; // no business of the metrics
      this.#send(change.kind in REPLAY ? { change } : { data: model.toJSON() });
    });
  }

  // The metrics of the model as it is now
  get() {
    if (this.#done === this.#seq) return Promise.resolve(this.metrics);
    return new Promise(resolve => this.#waiting.push(resolve));
  }

  destroy() {
    this.unsubscribe();
    this.worker.terminate(); // also in the middle of a long computation
  }

  #send(message) {
    this.worker.postMessage({ seq: ++this.#seq, ...message });
  }

  #receive({ seq, metrics, error }) {
    this.#done = seq;
    if (error) return this.onError?.(error);
    if (metrics) this.metrics = metrics;
    if (seq !== this.#seq) return; // a newer change is on its way
    this.#waiting.splice(0).forEach(resolve => resolve(this.metrics));
    this.onResult?.(this.metrics);
  }
}
