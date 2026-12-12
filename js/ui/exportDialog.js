import exportHtml from './exportDialog.html?raw';
import { fromHtml } from './template.js';
import { openModal } from './modal.js';
import { fillSelect } from './form.js';
import { themeOptions } from './theme.js';
import { t } from '../i18n/i18n.js';

// { id, label } options whose labels are the messages `<prefix>.<id>`
const options = (prefix, ids) => ids.map(id => ({ id, label: t(`${prefix}.${id}`) }));

export const DEFAULT_EXPORT_SETTINGS = {
  fixedWidth: false, width: 1200, legend: 'auto', constraints: true, theme: '', expand: false
};

// Dialog for the options of an export. `format` preselects the format and `settings`
// the other options (the ones used last); `currentThemeLabel` names the theme in use.
// `onExport({ format, settings })` gets the choices; settings.theme '' means the current theme.
export function openExportDialog({ format, settings, currentThemeLabel, onExport }) {
  const body = fromHtml(exportHtml).firstElementChild;
  const field = name => body.elements[name];
  const errorLine = body.querySelector('.fme-dialog-error');

  fillSelect(field('format'), options('export.format', ['svg', 'png', 'pdf']), format);
  fillSelect(field('legend'), options('export.legend', ['auto', 'right', 'left', 'top', 'bottom', 'none']), settings.legend);
  fillSelect(field('theme'), [{ id: '', label: t('export.themeCurrent', { theme: currentThemeLabel }) }, ...themeOptions()], settings.theme);
  fillSelect(field('expand'), options('export.expand', ['false', 'true']), String(settings.expand));
  field('fixedWidth').checked = settings.fixedWidth;
  field('width').value = settings.width;
  field('constraints').checked = settings.constraints;
  const syncWidth = () => { field('width').disabled = !field('fixedWidth').checked; };
  field('fixedWidth').addEventListener('change', syncWidth);
  syncWidth();

  const submit = close => {
    const width = Number(field('width').value);
    if (field('fixedWidth').checked && !(Number.isInteger(width) && width >= 100 && width <= 20000)) {
      errorLine.textContent = t('export.widthError');
      return;
    }
    const chosen = {
      fixedWidth: field('fixedWidth').checked,
      width: width || settings.width,
      legend: field('legend').value,
      constraints: field('constraints').checked,
      theme: field('theme').value,
      expand: field('expand').value === 'true'
    };
    close();
    onExport({ format: field('format').value, settings: chosen });
  };

  openModal({ title: t('export.title'), body, confirmLabel: t('export.confirm'), onConfirm: submit });
}
