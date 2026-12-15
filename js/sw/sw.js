import { precacheAndRoute, createHandlerBoundToURL, cleanupOutdatedCaches } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

// The service worker: caches the built app, so the editor starts without a network.
// The build puts the list of files in place of self.__WB_MANIFEST (vite.config.js).
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
// Every page load, whatever its query (?model=, ?lang=), is the one page
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')));

// Sent when the user agreed to reload into the new version
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
