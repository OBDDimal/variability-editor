import { App } from './app.js';
import { loadLocale } from './i18n/loadLocale.js';
import { translateTree } from './i18n/i18n.js';

(async () => {
  const params = new URLSearchParams(location.search);
  await loadLocale(params.get('lang'));
  translateTree(document.body);
  const app = new App({
    menubar: document.getElementById('fme-menubar'),
    workspace: document.getElementById('app')
  });
  app.start(params);
})();
