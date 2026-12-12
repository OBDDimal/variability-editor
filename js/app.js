import { createEditor } from './editor.js';
import { FORMATS, FILE_ACCEPT, parseModel } from './io/formats.js';
import { pickFile, saveFile, fetchText, baseName, nameOfUrl } from './io/fileAccess.js';
import { createMenuBar } from './ui/menuBar.js';
import { fileMenu } from './ui/appMenus.js';
import { viewEntries } from './ui/menus.js';
import { showLanding } from './ui/landing.js';
import { openImportDialog } from './ui/importDialog.js';
import { openSaveDialog } from './ui/saveDialog.js';
import { openShareDialog } from './ui/shareDialog.js';
import { isEncodedModel, decodeModel, shareLink } from './io/shareLink.js';
import { confirmDialog } from './ui/modal.js';
import { showToast } from './ui/toast.js';
import { t } from './i18n/i18n.js';

const EXAMPLES = [
  {
    labelKey: 'app.example.berkeley',
    url: 'https://raw.githubusercontent.com/FeatureIDE/FeatureIDE/develop/plugins/de.ovgu.featureide.examples/featureide_examples/FeatureModels/BerkeleyDB/model.xml'
  }
];


// The application around the editor: menu bar, landing page, dialogs, and the
// life cycle of the open model (open, save, close). At most one model is open.
export class App {
  // menubar: <nav> element; workspace: the element the editor and landing page fill
  constructor({ menubar, workspace }) {
    this.workspace = workspace;
    this.editor = null;
    this.landing = null;
    this.dirty = false; // the model changed since it was opened or saved
    this.sourceUrl = null; // where the open model was loaded from, while it is still exactly that
    createMenuBar(menubar, [
      { label: t('menu.file'), entries: () => fileMenu(this) },
      { label: t('menu.view'), entries: () => viewEntries(this.editor) }
    ]);
    window.addEventListener('beforeunload', e => { if (this.dirty) e.preventDefault(); });
  }

  // Opens the model of `?model=` if given, otherwise shows the landing page
  async start(params) {
    if (!params.has('model')) return this.showLanding();
    try {
      const value = params.get('model');
      if (isEncodedModel(value)) {
        const data = parseModel(JSON.stringify(decodeModel(value)), 'json'); // the checks every model gets
        this.show(data, data.meta?.name || 'shared-model');
      } else {
        this.show(parseModel(await fetchText(value)), nameOfUrl(value), value);
      }
    } catch (error) {
      console.error(error);
      this.showLanding(error.message);
    }
  }

  showLanding(error = '') {
    this.landing?.remove();
    this.landing = showLanding(this.workspace, {
      examples: EXAMPLES.map(({ labelKey, url }) => ({ label: t(labelKey), url })),
      error,
      accept: FILE_ACCEPT,
      onUrl: url => this.importFrom({ url }),
      onFile: file => this.openFileObject(file)
    });
    document.title = t('app.title');
  }

  // Replaces the open model (if any) by `data` = { features, constraints }; `url` is where
  // it came from, if it came from a URL
  show(data, name, url = null) {
    this.editor?.destroy();
    this.landing?.remove();
    this.landing = null;
    this.editor = createEditor(this.workspace, data, { name });
    this.dirty = false;
    this.sourceUrl = url ? new URL(url, location.href).href : null;
    this.editor.model.on('change', () => {
      this.dirty = true;
      this.sourceUrl = null; // the file no longer is the model
    });
    document.title = t('app.titleWithModel', { name, title: t('app.title') });
  }

  showImported = ({ data, name, url }) => this.show(data, name, url);

  // False when there are unsaved changes and the user does not want to lose them
  async confirmDiscard() {
    if (!this.dirty) return true;
    return confirmDialog({
      title: t('discard.title'),
      message: t('discard.message'),
      confirmLabel: t('discard.confirm')
    });
  }

  // File > Import from URL…, and the landing page: the import dialog, prefilled
  async importFrom(source = {}) {
    if (!(await this.confirmDiscard())) return;
    openImportDialog({ ...source, onImport: this.showImported });
  }

  // File > Open…
  async openFile() {
    if (!(await this.confirmDiscard())) return;
    const file = await pickFile(FILE_ACCEPT);
    if (file) await this.openFileObject(file);
  }

  // Reads a file (chosen or dropped) and shows its model, or says why that is not possible
  async openFileObject(file) {
    try {
      this.show(parseModel(await file.text()), baseName(file.name));
    } catch (error) {
      showToast(t('toast.openFailed', { filename: file.name, message: error.message }), { type: 'error' });
    }
  }

  // File > Share: a link that carries the model, as QR code and text
  async share() {
    try {
      const base = location.origin + location.pathname;
      const links = {
        source: this.sourceUrl && `${base}?model=${encodeURIComponent(this.sourceUrl)}`,
        compressed: shareLink(this.editor.model.toJSON(), base)
      };
      openShareDialog({ links, onCopy: text => this.editor.copyText(text, 'toast.copied.link') });
    } catch (error) {
      showToast(t('toast.shareFailed', { message: error.message }), { type: 'error' });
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
      showToast(t('toast.saved', { filename }));
      warnings.forEach(warning => showToast(warning, { type: 'info' }));
    } catch (error) {
      showToast(t('toast.saveFailed', { message: error.message }), { type: 'error' });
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
