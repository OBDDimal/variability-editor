import importHtml from './importDialog.html?raw';
import { fromHtml } from './template.js';
import { t } from '../i18n/i18n.js';
import { openModal } from './modal.js';
import { fillSelect } from './form.js';
import { FORMATS, AUTO, parseModel } from '../io/formats.js';
import { fetchText, nameOfUrl } from '../io/fileAccess.js';

// Dialog for opening a model from a URL, with the options that apply to reading it (the
// format). Files are opened directly (File > Open, drop on the landing page), so this is
// the one place where a URL is turned into a model, and conversions belong here.
//   url                        prefills the address
//   onImport({ data, name, url })   called with the parsed model; the dialog closes after it
export function openImportDialog({ url = '', onImport }) {
  const body = fromHtml(importHtml).firstElementChild;
  const field = name => body.elements[name];
  const errorLine = body.querySelector('.fme-dialog-error');

  fillSelect(field('format'), [{ id: AUTO, label: t('import.auto') }, ...FORMATS], AUTO);
  field('url').value = url;

  let busy = false;
  const importNow = async close => {
    if (busy) return;
    busy = true;
    errorLine.textContent = '';
    try {
      const source = field('url').value.trim();
      if (!source) throw new Error(t('import.needUrl'));
      const data = parseModel(await fetchText(source), field('format').value);
      close();
      onImport({ data, name: nameOfUrl(source), url: source });
    } catch (e) {
      errorLine.textContent = e.message;
    } finally {
      busy = false;
    }
  };

  openModal({ title: t('import.title'), body, confirmLabel: t('import.confirm'), onConfirm: importNow });
}
