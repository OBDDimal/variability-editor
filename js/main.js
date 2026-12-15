import { App } from './app.js';
import { loadLocale } from './i18n/loadLocale.js';
import { t, translateTree } from './i18n/i18n.js';
import { createSettings } from './storage/settings.js';
import { openDatabase } from './storage/database.js';
import { ProjectStore } from './storage/projectStore.js';
import { createLocks } from './storage/locks.js';
import { applyTheme } from './ui/theme.js';
import { showToast } from './ui/toast.js';
import { registerServiceWorker } from './pwa.js';

// Reading `localStorage` or `sessionStorage` throws where storage is blocked
function storageIfAllowed(name) {
  try {
    return window[name];
  } catch {
    return null;
  }
}

(async () => {
  const params = new URLSearchParams(location.search);
  const settings = createSettings(storageIfAllowed('localStorage'));
  applyTheme(settings.get('theme'));
  await loadLocale(params.get('lang'));
  translateTree(document.body);
  let store = null;
  try {
    store = new ProjectStore(await openDatabase());
  } catch (error) {
    console.warn(error);
    showToast(t('toast.noStorage'), { type: 'error' });
  }
  const app = new App({
    menubar: document.getElementById('fme-menubar'),
    main: document.getElementById('fme-main'),
    workspace: document.getElementById('app'),
    settings,
    store,
    locks: createLocks(navigator.locks),
    channel: new BroadcastChannel('variability-editor'),
    session: storageIfAllowed('sessionStorage')
  });
  registerServiceWorker({ beforeReload: () => app.autosave?.flush() });
  await app.start(params);
})();
