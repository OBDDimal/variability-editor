// The user's configuration, independent of any model: one JSON value per key in
// localStorage. Without a usable storage (none, blocked, full) it is kept in memory.
const PREFIX = 'fme:';

export function createSettings(storage) {
  const memory = new Map();
  return {
    get(key, fallback = null) {
      if (memory.has(key)) return memory.get(key);
      try {
        const text = storage?.getItem(PREFIX + key);
        return text == null ? fallback : JSON.parse(text);
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      memory.set(key, value);
      try {
        storage?.setItem(PREFIX + key, JSON.stringify(value));
      } catch {
        // full or blocked: the value still holds for this visit
      }
    }
  };
}
