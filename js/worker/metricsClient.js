import { REPLAY } from '../model/metricsSession.js';

const startWorker = () => new Worker(new URL('./metricsWorker.js', import.meta.url), { type: 'module' });

// The metrics of `model` (see modelMetrics), computed in a worker of its own.
//   onResult(metrics)   the metrics of the model as it is now; `metrics` is the same array
//                       as before when a change did not touch them
//   onError(message)    they could not be computed
//   metrics             those of the model as it is, if they are known (stored earlier):
//                       nothing is computed until a change asks for it
export class MetricsClient {
  #seq = 0; // of the last message
  #done = 0; // of the last reply
  #waiting = [];
  #copied; // whether the worker has the model

  constructor(model, { onResult, onError, metrics = null, createWorker = startWorker }) {
    this.model = model;
    this.metrics = metrics; // the last ones; null until the first have arrived
    this.onResult = onResult;
    this.onError = onError;
    this.worker = createWorker();
    this.worker.addEventListener('message', ({ data }) => this.#receive(data));
    this.worker.addEventListener('error', event => onError?.(event.message));
    this.#copied = !metrics;
    if (this.#copied) this.#send({ data: model.toJSON() });
    this.unsubscribe = model.on('change', change => {
      if (change.kind === 'meta') return; // no business of the metrics
      if (!this.#copied) {
        if (change.kind === 'rename') return this.onResult?.(this.metrics); // still the same
        this.#copied = true;
        return this.#send({ data: model.toJSON() });
      }
      this.#send(change.kind in REPLAY ? { change } : { data: model.toJSON() });
    });
  }

  // Whether `metrics` are those of the model as it is now
  get current() {
    return this.#done === this.#seq && !!this.metrics;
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
