import importHtml from './importDialog.html?raw';
import { fromHtml } from './template.js';
import { openModal } from './modal.js';
import { fillSelect } from './form.js';
import { FORMATS, FILE_ACCEPT, AUTO, parseModel } from '../io/formats.js';
import { pickFile, fetchText, baseName, nameOfUrl } from '../io/fileAccess.js';

// Dialog for opening a model from a URL or a file, with the options that apply to
// reading it (the format). It is the one place where a source is turned into a
// model, so conversions and further options belong here.
//   url, file   prefill the source
//   error       message to show at once (e.g. why a direct open failed)
//   onImport({ data, name })   called with the parsed model; the dialog closes after it
export function openImportDialog({ url = '', file = null, error = '', onImport }) {
  const body = fromHtml(importHtml).firstElementChild;
  const field = name => body.elements[name];
  const errorLine = body.querySelector('.fme-dialog-error');
  const fileLabel = body.querySelector('.fme-import-filename');

  fillSelect(field('format'), [{ id: AUTO, label: 'Detect automatically' }, ...FORMATS], AUTO);

  const showError = message => { errorLine.textContent = message; };
  const setFile = chosen => {
    file = chosen;
    fileLabel.textContent = file ? file.name : 'No file chosen';
    if (file) field('url').value = '';
  };
  field('url').value = url;
  setFile(file);
  showError(error);

  field('url').addEventListener('input', () => { if (field('url').value) setFile(null); });
  body.querySelector('.fme-import-browse').addEventListener('click', async () => {
    const chosen = await pickFile(FILE_ACCEPT);
    if (chosen) setFile(chosen);
  });

  let busy = false;
  const importNow = async close => {
    if (busy) return;
    busy = true;
    showError('');
    try {
      const source = field('url').value.trim();
      if (!file && !source) throw new Error('Enter a URL or choose a file.');
      const text = file ? await file.text() : await fetchText(source);
      const data = parseModel(text, field('format').value);
      const name = file ? baseName(file.name) : nameOfUrl(source);
      close();
      onImport({ data, name });
    } catch (e) {
      showError(e.message);
    } finally {
      busy = false;
    }
  };

  openModal({ title: 'Import model', body, confirmLabel: 'Import', onConfirm: importNow });
}
