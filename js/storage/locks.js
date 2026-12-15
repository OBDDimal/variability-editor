// Which projects some tab has open, as Web Locks: a lock goes away with its tab, also
// when that crashes. Without the Web Locks API only this page's own locks are known.
const PREFIX = 'variability-project:';

export function createLocks(manager) {
  if (!manager) return localLocks();
  return {
    // Resolves with a release function, or null if another tab holds the project and
    // did not let go within `wait` ms. `steal` takes it from that tab, whose `onLost` runs.
    hold(id, { wait = 0, steal = false, onLost } = {}) {
      const options = steal ? { steal } : wait ? { signal: AbortSignal.timeout(wait) } : { ifAvailable: true };
      return new Promise(resolve => {
        let held = false;
        manager.request(PREFIX + id, options, lock => {
          if (!lock) return resolve(null);
          held = true;
          return new Promise(release => resolve(release));
        }).catch(() => (held ? onLost?.() : resolve(null)));
      });
    },

    // The ids of the projects that are open somewhere
    async held() {
      const { held } = await manager.query();
      return new Set(held.filter(({ name }) => name.startsWith(PREFIX)).map(({ name }) => name.slice(PREFIX.length)));
    }
  };
}

function localLocks() {
  const ids = new Set();
  return {
    async hold(id) {
      ids.add(id);
      return () => ids.delete(id);
    },
    async held() {
      return new Set(ids);
    }
  };
}
