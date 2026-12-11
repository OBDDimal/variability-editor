import exportHtml from './exportDialog.html?raw';
import { fromHtml } from './template.js';
import { openModal } from './modal.js';
import { fillSelect } from './form.js';
import { THEMES } from './theme.js';

const EXPORT_FORMATS = [
  { id: 'svg', label: 'SVG image' },
  { id: 'png', label: 'PNG image' },
  { id: 'pdf', label: 'PDF document' }
];

const LEGEND_PLACEMENTS = [
  { id: 'auto', label: 'Automatic' },
  { id: 'right', label: 'Right of the diagram' },
  { id: 'left', label: 'Left of the diagram' },
  { id: 'top', label: 'Above the diagram' },
  { id: 'bottom', label: 'Below the diagram' },
  { id: 'none', label: 'No legend' }
];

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

  fillSelect(field('format'), EXPORT_FORMATS, format);
  fillSelect(field('legend'), LEGEND_PLACEMENTS, settings.legend);
  fillSelect(field('theme'), [{ id: '', label: `Current (${currentThemeLabel})` }, ...THEMES], settings.theme);
  fillSelect(field('expand'), [{ id: 'false', label: 'As shown' }, { id: 'true', label: 'Fully expanded' }], String(settings.expand));
  field('fixedWidth').checked = settings.fixedWidth;
  field('width').value = settings.width;
  field('constraints').checked = settings.constraints;
  const syncWidth = () => { field('width').disabled = !field('fixedWidth').checked; };
  field('fixedWidth').addEventListener('change', syncWidth);
  syncWidth();

  const submit = close => {
    const width = Number(field('width').value);
    if (field('fixedWidth').checked && !(Number.isInteger(width) && width >= 100 && width <= 20000)) {
      errorLine.textContent = 'The width must be a whole number between 100 and 20000.';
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

  openModal({ title: 'Export diagram', body, confirmLabel: 'Export', onConfirm: submit });
}
