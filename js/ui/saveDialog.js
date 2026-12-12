import saveHtml from './saveDialog.html?raw';
import { fromHtml } from './template.js';
import { t } from '../i18n/i18n.js';
import { openModal } from './modal.js';
import { fillSelect } from './form.js';
import { FORMATS } from '../io/formats.js';
import { META_FIELDS, cleanMeta } from '../model/meta.js';

// Dialog for saving: the format and the information about the model (name, author,
// description). The fields start with what the model has, so by default it is kept;
// "Clear all" saves without. `onSave({ format, meta })` is called on confirmation.
export function openSaveDialog({ format, meta, onSave }) {
  const body = fromHtml(saveHtml).firstElementChild;
  const note = body.querySelector('.fme-form-note');
  const formatSelect = body.elements.format;

  fillSelect(formatSelect, FORMATS, format);

  const inputs = META_FIELDS.map(({ key, labelKey, multiline }) => {
    const wrapper = document.createElement('label');
    wrapper.append(t(labelKey));
    const input = document.createElement(multiline ? 'textarea' : 'input');
    input.name = key;
    input.value = meta[key] ?? '';
    if (multiline) input.rows = 4;
    wrapper.append(input);
    body.querySelector('.fme-form-meta-fields').append(wrapper);
    return input;
  });
  body.querySelector('.fme-form-clear').addEventListener('click', () => inputs.forEach(input => { input.value = ''; }));

  // Say what the chosen format can store
  const showNote = () => {
    const { metaNote } = FORMATS.find(f => f.id === formatSelect.value);
    note.textContent = metaNote ? t(metaNote) : '';
  };
  formatSelect.addEventListener('change', showNote);
  showNote();

  openModal({
    title: t('save.title'),
    body,
    confirmLabel: t('save.confirm'),
    onConfirm: close => {
      close();
      onSave({ format: formatSelect.value, meta: cleanMeta(Object.fromEntries(inputs.map(input => [input.name, input.value]))) });
    }
  });
}
