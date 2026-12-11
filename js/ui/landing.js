import landingHtml from './landing.html?raw';
import { fromHtml } from './template.js';
import { pickFile } from '../io/fileAccess.js';

// The page shown while no model is open: it grays out the workspace and offers a URL
// field and a drop zone. Both only hand their input on; the import dialog does the rest.
//   examples: [{ label, url }]
//   onUrl(url), onFile(file)
// Returns the page element; remove() takes it down.
export function showLanding(container, { examples = [], error = '', onUrl, onFile, accept }) {
  const root = fromHtml(landingHtml).firstElementChild;
  const drop = root.querySelector('.fme-landing-drop');
  root.querySelector('.fme-landing-error').textContent = error;

  root.querySelector('.fme-landing-url').addEventListener('submit', e => {
    e.preventDefault();
    onUrl(e.target.elements.url.value.trim());
  });

  const browse = async () => {
    const file = await pickFile(accept);
    if (file) onFile(file);
  };
  drop.addEventListener('click', browse);
  drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); browse(); } });
  root.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('fme-landing-drop-active'); });
  root.addEventListener('dragleave', e => { if (e.target === root) drop.classList.remove('fme-landing-drop-active'); });
  root.addEventListener('drop', e => {
    e.preventDefault();
    drop.classList.remove('fme-landing-drop-active');
    const file = e.dataTransfer.files[0];
    if (file) onFile(file);
  });

  root.querySelector('.fme-landing-examples').append(...examples.map(({ label, url }) => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = '#';
    link.textContent = label;
    link.addEventListener('click', e => { e.preventDefault(); onUrl(url); });
    item.append(link);
    return item;
  }));

  container.append(root);
  return root;
}
