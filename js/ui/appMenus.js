import { FORMATS } from '../io/formats.js';
import { exportEntries } from './menus.js';

// Contents of the File menu. They read the app and call its commands; evaluated when the menu opens.

export function fileMenu(app) {
  const hasModel = !!app.editor;
  return [
    { label: 'Open…', action: () => app.openFile() },
    { label: 'Import from URL…', action: () => app.importFrom() },
    { separator: true },
    { label: 'Save as', disabled: !hasModel, submenu: FORMATS.map(format => ({
      label: `${format.label}…`, action: () => app.saveAs(format.id)
    })) },
    ...(hasModel ? exportEntries(app.editor) : [{ label: 'Export as', disabled: true }]),
    { separator: true },
    { label: 'Close model', disabled: !hasModel, action: () => app.closeModel() }
  ];
}
