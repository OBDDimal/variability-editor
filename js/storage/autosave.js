// Writes changes to storage: collects them for `delay` ms and runs the writes one after
// the other.
//   write()          stores the current state; resolves false if this page may not write
//   onRefused()      a write was refused
//   onError(error)   a write failed
export class Autosave {
  #timer = null;
  #queue = Promise.resolve();
  #running = 0;
  #failed = false;

  constructor({ write, onRefused, onError }) {
    this.write = write;
    this.onRefused = onRefused;
    this.onError = onError;
  }

  // Whether something is not (yet) in storage
  get pending() {
    return this.#timer !== null || this.#running > 0 || this.#failed;
  }

  schedule(delay = 0) {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.flush(), delay);
  }

  // Writes now if a write is waiting; resolves when all writes are done
  flush() {
    if (this.#timer !== null) {
      this.cancel();
      this.#enqueue();
    }
    return this.#queue;
  }

  cancel() {
    clearTimeout(this.#timer);
    this.#timer = null;
    this.#failed = false; // what could not be written is given up
  }

  // Writes behind the writes under way
  #enqueue() {
    this.#running++;
    this.#queue = this.#queue.then(async () => {
      try {
        const written = await this.write();
        this.#failed = written === false;
        if (this.#failed) this.onRefused?.();
      } catch (error) {
        this.#failed = true;
        this.onError?.(error);
      } finally {
        this.#running--;
      }
    });
  }
}
