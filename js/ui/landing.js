import landingHtml from './landing.html?raw';
import { fromHtml } from './template.js';
import { enableTabs } from './tabs.js';
import { modelList } from './modelList.js';
import { COLLECTIONS } from './collections.js';
import { formatSize } from './format.js';
import { pickFile } from '../io/fileAccess.js';
import { t } from '../i18n/i18n.js';

// The page shown while no model is open. On top a URL field and a drop zone, which only
// hand their input on; below, tabs with the previous projects, the examples and the models of
// public collections (see collections.js).
//   examples: [{ name, url }]
//   onUrl(url, name?), onFile(file)
//   onOpenProject(entry), onTakeOver(entry), onDeleteProject(entry)
// Returns the page element; remove() takes it down, setProjects([{ name, updatedAt, size,
// open }]) fills the tab of previous projects: those open in other tabs and the closed ones.
export function showLanding(container, { examples = [], error = '', onUrl, onFile, accept, onOpenProject, onTakeOver, onDeleteProject }) {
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

  const abort = new AbortController(); // ends the listeners on the document
  root.destroy = () => {
    abort.abort();
    root.remove();
  };
  const lists = new Map(Object.entries(COLLECTIONS).map(([id, collection]) =>
    [id, modelList(root.querySelector(`#${id}`), { ...collection(), onUrl, signal: abort.signal })]));
  enableTabs(root, { onSelect: tab => lists.get(tab.getAttribute('aria-controls'))?.() });

  const span = (className, text) => {
    const element = document.createElement('span');
    element.className = className;
    element.textContent = text;
    return element;
  };
  const deleteButton = onClick => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'fme-delete';
    button.title = t('projects.delete');
    button.setAttribute('aria-label', t('projects.delete'));
    button.addEventListener('click', onClick);
    return button;
  };

  // A line of a list: clicking it opens; with `onDelete` it has a delete button too
  const listItem = ({ name, detail, hint, onOpen, onDelete }) => {
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'fme-project-open';
    open.append(span('fme-project-name', name), span('fme-project-detail', detail));
    if (hint) open.title = hint;
    open.addEventListener('click', onOpen);
    const item = document.createElement('li');
    item.append(open);
    if (onDelete) item.append(deleteButton(onDelete));
    return item;
  };

  root.querySelector('.fme-landing-examples').append(...examples.map(({ name, url }) =>
    listItem({ name, detail: shortUrl(url), hint: url, onOpen: () => onUrl(url, name) })));

  const fillList = (section, entries, onOpen, onDelete) => {
    section.hidden = !entries.length;
    section.querySelector('.fme-project-list').replaceChildren(...entries.map(entry => listItem({
      name: entry.name,
      detail: t('projects.detail', { date: formatDate(entry.updatedAt), size: formatSize(entry.size) }),
      onOpen: () => onOpen(entry),
      onDelete: onDelete && (() => onDelete(entry))
    })));
  };
  root.setProjects = entries => {
    root.querySelector('.fme-landing-empty').hidden = !!entries.length;
    fillList(root.querySelector('.fme-landing-elsewhere'), entries.filter(e => e.open), onTakeOver);
    fillList(root.querySelector('.fme-landing-closed'), entries.filter(e => !e.open), onOpenProject, onDeleteProject);
  };

  container.append(root);
  return root;
}

const formatDate = date => new Date(date).toLocaleString(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'short' });

// The host and the last two parts of the path, which tell files apart
function shortUrl(url) {
  const { host, pathname } = new URL(url, location.href);
  const parts = pathname.split('/').filter(Boolean);
  return [host, ...(parts.length > 2 ? ['…', ...parts.slice(-2)] : parts)].join('/');
}
