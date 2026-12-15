import { registerSW } from 'virtual:pwa-register';
import { confirmDialog } from './ui/modal.js';
import { t } from './i18n/i18n.js';

// Registers the service worker (build only, a no-op in `npm run dev`). A new version of
// the app waits until the user agrees to reload.
export function registerServiceWorker({ beforeReload }) {
  const update = registerSW({
    async onNeedRefresh() {
      const reload = await confirmDialog({
        title: t('update.title'),
        message: t('update.message'),
        confirmLabel: t('update.confirm')
      });
      if (!reload) return;
      await beforeReload();
      update(true);
    }
  });
}
