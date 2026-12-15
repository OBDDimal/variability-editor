// The IndexedDB database behind the project store. `run(mode, task)` executes `task` in
// one transaction over all stores; `tx` offers get, getAll, put and delete.
// The task must await nothing but these, or the transaction closes under it.
const NAME = 'variability-projects';
const VERSION = 1;
export const STORES = { projects: 'id', files: ['projectId', 'path'] }; // store name -> key path

const request = req => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

export async function openDatabase() {
  const open = indexedDB.open(NAME, VERSION);
  open.onupgradeneeded = () => {
    for (const [store, keyPath] of Object.entries(STORES)) open.result.createObjectStore(store, { keyPath });
  };
  const db = await request(open);
  db.onversionchange = () => db.close(); // a newer version of the app in another tab upgrades

  return {
    async run(mode, task) {
      const transaction = db.transaction(Object.keys(STORES), mode);
      const done = new Promise((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
      });
      const store = name => transaction.objectStore(name);
      const result = await task({
        get: (name, key) => request(store(name).get(key)),
        getAll: name => request(store(name).getAll()),
        put: (name, value) => request(store(name).put(value)),
        delete: (name, key) => request(store(name).delete(key))
      });
      await done;
      return result;
    }
  };
}
