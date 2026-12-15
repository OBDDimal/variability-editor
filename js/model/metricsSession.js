import { FeatureModel } from './featureModel.js';
import { MetricsCache } from './metrics.js';

// The metrics of a model that lives elsewhere (the other side of a worker): it holds a copy
// of the model and repeats the changes on it, so they need not be sent whole each time.
// Messages in:  { seq, data }     the model, as FeatureModel.toJSON
//               { seq, change }   a change of a kind in REPLAY, as the model's event told it
// Replies:      { seq, metrics }, { seq } when they are the ones replied before, or
//               { seq, error }    a message
export const REPLAY = {
  rename: (model, { path, newName }) => model.rename(path, newName),
  type: (model, { path, type }) => model.setType(path, type)
};

export class MetricsSession {
  #model = null;
  #cache = null;
  #replied = null;

  constructor(reply) {
    this.reply = reply;
  }

  receive({ seq, data, change }) {
    try {
      if (data) {
        this.#model = new FeatureModel(data);
        this.#cache = new MetricsCache(this.#model);
      } else REPLAY[change.kind](this.#model, change);
      const metrics = this.#cache.get();
      this.reply(metrics === this.#replied ? { seq } : { seq, metrics });
      this.#replied = metrics;
    } catch (error) {
      this.reply({ seq, error: error.message });
    }
  }
}
