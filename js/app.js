import { createEditor } from './editor.js';
import { FORMATS, FILE_ACCEPT, parseModel } from './io/formats.js';
import { pickFile, saveFile, fetchText, baseName, nameOfUrl } from './io/fileAccess.js';
import { createMenuBar } from './ui/menuBar.js';
import { fileMenu } from './ui/appMenus.js';
import { viewEntries } from './ui/menus.js';
import { showLanding } from './ui/landing.js';
import { openImportDialog } from './ui/importDialog.js';
import { openSaveDialog } from './ui/saveDialog.js';
import { confirmDialog } from './ui/modal.js';
import { showToast } from './ui/toast.js';

const EXAMPLES = [
  {
    label: 'Demo: BerkeleyDB',
    url: 'https://raw.githubusercontent.com/FeatureIDE/FeatureIDE/develop/plugins/de.ovgu.featureide.examples/featureide_examples/FeatureModels/BerkeleyDB/model.xml'
  }
];

const TITLE = 'variability.dev: Editor';

// The application around the editor: menu bar, landing page, dialogs, and the
// life cycle of the open model (open, save, close). At most one model is open.
export class App {
  // menubar: <nav> element; workspace: the element the editor and landing page fill
  constructor({ menubar, workspace }) {
    this.workspace = workspace;
    this.editor = null;
    this.landing = null;
    this.dirty = false; // the model changed since it was opened or saved
    createMenuBar(menubar, [
      { label: 'File', entries: () => fileMenu(this) },
      { label: 'View', entries: () => viewEntries(this.editor) }
    ]);
    window.addEventListener('beforeunload', e => { if (this.dirty) e.preventDefault(); });
  }

  // Opens the model of `?model=` if given, otherwise shows the landing page
  async start(params) {
    if (!params.has('model')) return this.showLanding();
    try {
      const url = params.get('model');
      this.show(parseModel(await fetchText(url)), nameOfUrl(url));
    } catch (error) {
      console.error(error);
      this.showLanding(error.message);
    }
  }

  showLanding(error = '') {
    this.landing?.remove();
    this.landing = showLanding(this.workspace, {
      examples: EXAMPLES,
      error,
      accept: FILE_ACCEPT,
      onUrl: url => this.importFrom({ url }),
      onFile: file => this.importFrom({ file })
    });
    document.title = TITLE;
  }

  // Replaces the open model (if any) by `data` = { features, constraints }
  show(data, name) {
    this.editor?.destroy();
    this.landing?.remove();
    this.landing = null;
    this.editor = createEditor(this.workspace, data, { name });
    this.dirty = false;
    this.editor.model.on('change', () => { this.dirty = true; });
    document.title = `${name} – ${TITLE}`;
  }

  showImported = ({ data, name }) => this.show(data, name);

  // False when there are unsaved changes and the user does not want to lose them
  async confirmDiscard() {
    if (!this.dirty) return true;
    return confirmDialog({
      title: 'Discard changes?',
      message: 'The model has changes that were not saved. They will be lost.',
      confirmLabel: 'Discard'
    });
  }

  // File > Import from URL…, and the landing page: the import dialog, prefilled
  async importFrom(source = {}) {
    if (!(await this.confirmDiscard())) return;
    openImportDialog({ ...source, onImport: this.showImported });
  }

  // File > Open…: reads the chosen file at once; the import dialog only appears if that fails
  async openFile() {
    if (!(await this.confirmDiscard())) return;
    const file = await pickFile(FILE_ACCEPT);
    if (!file) return;
    try {
      this.show(parseModel(await file.text()), baseName(file.name));
    } catch (error) {
      openImportDialog({ file, error: error.message, onImport: this.showImported });
    }
  }

  // File > Save as: asks for the format and the model's information, then saves
  saveAs(formatId) {
    openSaveDialog({
      format: formatId,
      meta: this.editor.model.meta,
      onSave: ({ format, meta }) => this.save(format, meta)
    });
  }

  async save(formatId, meta) {
    const format = FORMATS.find(f => f.id === formatId);
    this.editor.model.setMeta(meta);
    const { text, warnings } = format.serialize(this.editor.model.toJSON());
    const blob = new Blob([text], { type: `${format.mime};charset=utf-8` });
    try {
      const filename = await saveFile(blob, `${this.editor.name}.${format.extension}`, { description: format.label, extension: format.extension });
      if (!filename) return;
      this.dirty = false;
      showToast(`Saved ${filename}.`);
      warnings.forEach(warning => showToast(warning, { type: 'info' }));
    } catch (error) {
      showToast(`Saving failed: ${error.message}`, { type: 'error' });
    }
  }

  async closeModel() {
    if (!(await this.confirmDiscard())) return;
    this.editor.destroy();
    this.editor = null;
    this.dirty = false;
    this.showLanding();
  }
}
