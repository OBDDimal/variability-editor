import { App } from './app.js';

const app = new App({
  menubar: document.getElementById('fme-menubar'),
  workspace: document.getElementById('app')
});
app.start(new URLSearchParams(location.search));
