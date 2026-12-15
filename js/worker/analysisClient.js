const startSatWorker = () => new Worker(new URL('./analysisWorker.js', import.meta.url), { type: 'module' });
export const startCountingWorker = () => new Worker(new URL('./countingWorker.js', import.meta.url), { type: 'module' });

// The one worker of the app for a kind of analyses. It keeps Python loaded from run to run;
// a run that is no longer wanted can only be stopped by ending the worker.
//   indexURL: where the Pyodide files are
//   createWorker: for the SAT-based analyses, or startCountingWorker
//   timeout: in ms, from the moment the worker says it has started
export class AnalysisClient {
  #worker = null;
  #id = 0;
  #handlers = null; // of the run under way
  #timer = null;

  constructor({ indexURL, createWorker = startSatWorker, timeout }) {
    this.indexURL = indexURL;
    this.createWorker = createWorker;
    this.timeout = timeout;
  }

  // Analyses `model` (FeatureModel.toJSON): the `parts` asked for (see PARTS of
  // model/analysis.js), taking what is `known` as it is. Calls onPart(part) per step, then
  // onDone(), onError(message) or onTimeout(). Replaces a run under way.
  run(model, { parts, known }, handlers) {
    this.cancel();
    if (!this.#worker) {
      this.#worker = this.createWorker();
      this.#worker.addEventListener('message', ({ data }) => this.#receive(data));
      this.#worker.addEventListener('error', event => this.#fail(event.message));
    }
    this.#handlers = handlers;
    this.#worker.postMessage({ id: ++this.#id, indexURL: this.indexURL, model, parts, known });
  }

  cancel() {
    if (!this.#handlers) return;
    this.#finish();
    this.#end();
  }

  // The run is over: its handlers, which get no further calls
  #finish() {
    const handlers = this.#handlers;
    this.#handlers = null;
    clearTimeout(this.#timer);
    return handlers;
  }

  #end() {
    this.#worker?.terminate();
    this.#worker = null;
  }

  #fail(message) {
    const handlers = this.#finish();
    this.#end();
    handlers?.onError(message);
  }

  #expire() {
    const handlers = this.#finish();
    this.#end();
    handlers?.onTimeout();
  }

  #receive({ id, started, part, done, error }) {
    if (!this.#handlers || id !== this.#id) return;
    if (started) {
      if (this.timeout) this.#timer = setTimeout(() => this.#expire(), this.timeout);
      return;
    }
    if (part) return this.#handlers.onPart(part);
    const handlers = this.#finish();
    if (done) handlers.onDone();
    else handlers.onError(error);
  }
}
