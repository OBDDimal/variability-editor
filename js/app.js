import { createEditor } from './editor.js';
import { documentName } from './model/meta.js';
import { FORMATS, FILE_ACCEPT, parseModel } from './io/formats.js';
import { pickFile, saveFile, fetchText, baseName, nameOfUrl } from './io/fileAccess.js';
import { createMenuBar } from './ui/menuBar.js';
import { fileMenu, analysisMenu } from './ui/appMenus.js';
import { viewEntries } from './ui/menus.js';
import { showLanding } from './ui/landing.js';
import { Sidebar } from './ui/sidebar.js';
import { openImportDialog } from './ui/importDialog.js';
import { openSaveDialog } from './ui/saveDialog.js';
import { openShareDialog } from './ui/shareDialog.js';
import { isEncodedModel, decodeModel, shareLink } from './io/shareLink.js';
import { createZip, readZip } from './io/zip.js';
import { projectEntries, readProject, analysesFileName, factLabelFileName } from './io/projectArchive.js';
import { fileGroups } from './io/fileGroups.js';
import { modelRevision, isStale } from './model/revision.js';
import { metricsData, metricsFromData, METRICS_VERSION } from './model/metrics.js';
import { MetricsClient } from './worker/metricsClient.js';
import { AnalysisClient, startCountingWorker } from './worker/analysisClient.js';
import { ModelAnalysis, analysisData, countingData, readCounting } from './model/analysis.js';
import { Autosave } from './storage/autosave.js';
import { confirmDialog, noticeDialog, closeModals } from './ui/modal.js';
import { showToast } from './ui/toast.js';
import { t } from './i18n/i18n.js';

const EXAMPLES = [
  {
    name: 'BerkeleyDB',
    url: 'https://raw.githubusercontent.com/FeatureIDE/FeatureIDE/develop/plugins/de.ovgu.featureide.examples/featureide_examples/FeatureModels/BerkeleyDB/model.xml'
  }
];

const OPEN_ACCEPT = `${FILE_ACCEPT},.zip`; // model files and project archives
const VIEW_SAVE_DELAY = 300; // ms; folding and navigating are saved in bunches
const TAB_KEY = 'fme:project'; // sessionStorage: the project of this tab, kept across reloads
const RELOAD_WAIT = 1000; // ms for the page before a reload to let go of its project
const HANDOVER_WAIT = 3000; // ms for another tab to hand over before it is taken from it
const COUNTING_TIMEOUT = 30; // s; model counting can take forever

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

// The application around the editor: menu bar, landing page, dialogs, and the life cycle
// of this tab's project (open, autosave, save, close, hand over). A tab has at most one;
// other tabs have others.
export class App {
  // menubar: <nav> element; workspace: the element the editor and landing page fill;
  // main: its parent, where the sidebar goes to the left of it
  // settings: the user's configuration; store: ProjectStore, or null without storage
  // locks: see storage/locks.js; channel: BroadcastChannel to the other tabs;
  // session: the tab's sessionStorage, or null
  constructor({ menubar, main, workspace, settings, store, locks, channel, session }) {
    this.menubar = menubar;
    this.main = main;
    this.workspace = workspace;
    this.settings = settings;
    this.store = store;
    this.locks = locks;
    this.channel = channel;
    this.session = session;
    this.holder = newId(); // tells this page's writes from those of other pages
    this.projectId = null; // of the open project, if it is stored
    this.release = null; // of its lock
    this.refused = new Set(); // projects another tab would not hand over
    this.autosave = store && new Autosave({
      write: async () => !this.projectId || store.save(this.record()),
      onRefused: () => this.handedOver(),
      onError: error => {
        console.error(error);
        showToast(t('toast.autosaveFailed', { message: error.message }), { type: 'error' });
      }
    });
    this.editor = null;
    this.sidebar = null; // beside the editor
    this.metrics = null; // of the open model
    this.analyses = null; // of the open model: { sat, counting }, each a ModelAnalysis
    const indexURL = new URL('pyodide/', document.baseURI).href;
    this.solvers = {
      sat: new AnalysisClient({ indexURL }),
      counting: new AnalysisClient({ indexURL, createWorker: startCountingWorker, timeout: COUNTING_TIMEOUT * 1000 })
    };
    this.landing = null;
    this.dirty = false; // the model changed since it was opened or saved
    this.sourceUrl = null; // where the open model was loaded from, while it is still exactly that
    createMenuBar(menubar, [
      { label: t('menu.file'), entries: () => fileMenu(this) },
      { label: t('menu.view'), entries: () => viewEntries(this.editor) },
      { label: t('menu.analysis'), entries: () => analysisMenu(this) }
    ]);
    window.addEventListener('beforeunload', e => { if (this.unsaved) e.preventDefault(); });
    channel.addEventListener('message', ({ data }) => this.onMessage(data));
  }

  // Opens the model of `?model=` if given, otherwise what this tab had open before a
  // reload; a new tab shows the landing page
  async start(params) {
    window.addEventListener('pagehide', () => this.autosave?.flush());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.autosave?.flush();
      else this.listProjects();
    });
    const previous = this.session?.getItem(TAB_KEY);
    if (!params.has('model')) return this.resume(previous);

    try {
      const value = params.get('model');
      if (isEncodedModel(value)) {
        const data = parseModel(JSON.stringify(decodeModel(value)), 'json'); // the checks every model gets
        await this.load(data, documentName('shared-model', data));
      } else {
        const data = parseModel(await fetchText(value));
        await this.load(data, documentName(nameOfUrl(value), data), { sourceUrl: new URL(value, location.href).href });
      }
      this.forgetModelParam(); // a reload brings back the project with its edits, not the link
    } catch (error) {
      console.error(error);
      await this.resume(previous);
      if (this.editor) showToast(error.message, { type: 'error' });
      else this.showLanding(error.message);
    }
  }

  // The tab's project again, if no other tab has it (a duplicated tab), else the landing page
  async resume(id) {
    try {
      const release = id && this.store && await this.locks.hold(id, { wait: RELOAD_WAIT, onLost: () => this.handedOver(id) });
      if (release && await this.openStored(id, release)) return;
    } catch (error) {
      console.error(error);
      return this.showLanding(t('toast.restoreFailed', { message: error.message }));
    }
    this.session?.removeItem(TAB_KEY);
    this.showLanding();
  }

  forgetModelParam() {
    const url = new URL(location.href);
    url.searchParams.delete('model');
    history.replaceState(history.state, '', url);
  }

  // The open project as it is stored
  record() {
    const { editor, projectId: id, holder, sourceUrl, dirty } = this;
    return {
      id, holder, name: editor.name, model: editor.model.toJSON(), view: editor.persistentView(),
      sourceUrl, dirty, updatedAt: Date.now()
    };
  }

  // The open model's name in the menu bar; empty without one
  showName() {
    const name = this.editor ? this.editor.model.meta.name ?? this.editor.name : '';
    const label = this.menubar.querySelector('.fme-menubar-model');
    label.textContent = label.title = name;
  }

  showLanding(error = '') {
    this.menubar.classList.add('fme-menubar-bare');
    this.landing?.destroy();
    this.landing = showLanding(this.workspace, {
      examples: EXAMPLES,
      error,
      accept: OPEN_ACCEPT,
      onUrl: (url, name) => this.importFrom({ url, name }),
      onFile: file => this.openFileObject(file),
      onOpenProject: entry => this.openProject(entry),
      onTakeOver: entry => this.takeOver(entry),
      onDeleteProject: entry => this.deleteProject(entry)
    });
    document.title = t('app.title');
    this.listProjects();
  }

  // Fills the landing page's lists of projects open elsewhere and of closed ones
  async listProjects() {
    const { landing, store } = this;
    if (!landing) return;
    try {
      const entries = store ? await store.list(await this.locks.held()) : [];
      if (landing === this.landing) landing.setProjects(entries);
    } catch (error) {
      console.error(error);
    }
  }

  // Opens a project no tab has
  async openProject({ id, name }) {
    try {
      const release = await this.locks.hold(id, { onLost: () => this.handedOver(id) });
      if (!release || !(await this.openStored(id, release))) this.listProjects();
    } catch (error) {
      console.error(error);
      showToast(t('toast.openFailed', { filename: name, message: error.message }), { type: 'error' });
    }
  }

  // Opens a project another tab has: that tab is asked to hand it over, and it is taken
  // from a tab that does not answer
  async takeOver({ id, name }) {
    const confirmed = await confirmDialog({
      title: t('takeover.title'),
      message: t('takeover.message', { name }),
      confirmLabel: t('takeover.confirm')
    });
    if (!confirmed) return;
    try {
      const onLost = () => this.handedOver(id);
      this.refused.delete(id);
      const waiting = this.locks.hold(id, { wait: HANDOVER_WAIT, onLost });
      this.channel.postMessage({ type: 'take', id });
      let release = await waiting;
      if (!release && this.refused.has(id)) return showToast(t('toast.takeRefused', { name }), { type: 'error' });
      release ??= await this.locks.hold(id, { steal: true, onLost });
      if (!release || !(await this.openStored(id, release))) this.listProjects();
    } catch (error) {
      console.error(error);
      showToast(t('toast.openFailed', { filename: name, message: error.message }), { type: 'error' });
    }
  }

  async deleteProject({ id, name }) {
    const confirmed = await confirmDialog({
      title: t('projects.deleteTitle'),
      message: t('projects.deleteMessage', { name }),
      confirmLabel: t('projects.delete')
    });
    if (!confirmed) return;
    const release = await this.locks.hold(id); // not while a tab has it open
    if (release) {
      await this.store.remove(id);
      release();
      this.channel.postMessage({ type: 'changed' });
    }
    this.listProjects();
  }

  // Shows the stored project `id`, whose lock is held. False if there is none (any more).
  async openStored(id, release) {
    try {
      const project = await this.store.claim(id, this.holder);
      if (!project) {
        release();
        return false;
      }
      const data = parseModel(JSON.stringify(project.model), 'json');
      this.leave(); // a second click may have opened another in the meantime
      this.adopt(id, release);
      this.open(data, project.name, project);
    } catch (error) {
      release();
      throw error;
    }
    this.afterSwitch();
    return true;
  }

  // Makes a new project of `data` = { features, constraints } and shows it; the one open
  // here goes to the closed projects. False if that did not happen.
  //   sourceUrl:   where it came from, if it came from a URL
  //   view, files: of an imported project
  async load(data, name, { view, files = [], sourceUrl = null } = {}) {
    if (!(await this.mayLeave())) return false;
    let id = null, release = null;
    if (this.store) {
      id = newId();
      release = await this.locks.hold(id, { onLost: () => this.handedOver(id) });
      const model = { features: data.features, constraints: data.constraints, meta: data.meta };
      try {
        await this.store.add({ id, holder: this.holder, name, model, view, sourceUrl, dirty: false, updatedAt: Date.now() }, files);
      } catch (error) {
        release();
        console.error(error);
        showToast(t('toast.autosaveFailed', { message: error.message }), { type: 'error' });
        return false;
      }
    } else if (files.length) {
      showToast(t('toast.filesNotKept'), { type: 'error' });
    }
    this.leave();
    this.adopt(id, release);
    this.open(data, name, { view, sourceUrl });
    this.afterSwitch();
    return true;
  }

  // Saves what is waiting. False when the open model has edits that only this page holds
  // and the user does not want to lose them.
  async mayLeave() {
    if (!this.editor) return true;
    if (this.autosave) {
      if (this.dirty) this.autosave.schedule(); // tries again what could not be written
      await this.autosave.flush();
    }
    if (!this.unsaved) return true;
    return confirmDialog({ title: t('discard.title'), message: t('discard.message'), confirmLabel: t('discard.confirm') });
  }

  adopt(id, release) {
    this.projectId = id;
    this.release = release;
    if (id) this.session?.setItem(TAB_KEY, id);
  }

  // Lets go of the open project; it stays stored
  leave() {
    this.autosave?.cancel();
    this.release?.();
    this.release = null;
    this.projectId = null;
    this.session?.removeItem(TAB_KEY);
    this.metrics?.destroy();
    this.metrics = null;
    Object.values(this.analyses ?? {}).forEach(analysis => analysis.destroy());
    this.analyses = null;
    this.editor?.destroy();
    this.editor = null;
    this.sidebar?.destroy();
    this.sidebar = null;
    this.showName();
    this.dirty = false;
  }

  // Which projects are open changed: applies the limits and tells the other tabs
  async afterSwitch() {
    if (!this.store) return;
    try {
      await this.store.tidy(await this.locks.held());
      this.channel.postMessage({ type: 'changed' });
      this.listProjects();
      if (!(await navigator.storage.persisted())) await navigator.storage.persist();
    } catch (error) {
      console.warn(error); // e.g. no persistent storage here: the browser decides
    }
  }

  async onMessage({ type, id }) {
    if (type === 'changed') return this.listProjects();
    if (type === 'refused') return this.refused.add(id);
    if (type !== 'take' || id !== this.projectId) return;
    await this.autosave.flush();
    if (this.autosave.pending) this.channel.postMessage({ type: 'refused', id }); // could not be saved
    else this.handedOver(id);
  }

  // Another tab has this tab's project now: close it here and say so
  handedOver(id = this.projectId) {
    if (!id || id !== this.projectId) return;
    closeModals();
    this.leave();
    document.title = t('app.title');
    noticeDialog({ title: t('takeover.lostTitle'), message: t('takeover.lost'), onClose: () => this.showLanding() });
  }

  // Puts a model into the editor without touching storage
  open(data, name, { view, sourceUrl = null, dirty = false }) {
    this.landing?.destroy();
    this.landing = null;
    this.menubar.classList.remove('fme-menubar-bare');
    this.dirty = dirty;
    this.sourceUrl = sourceUrl;
    // Before the editor, which sizes its diagram to what is left of the workspace
    this.sidebar = new Sidebar(this.main, {
      onOpenFile: entry => this.downloadFile(entry),
      initial: this.settings.get('sidebar') ?? {},
      onSettings: settings => this.settings.set('sidebar', settings),
      onRunAnalysis: section => this.runAnalyses(section),
      countingTimeout: COUNTING_TIMEOUT,
      onHoverFeatures: names => this.editor.highlight(names),
      onLeaveFeatures: () => this.editor?.clearHover(),
      onFeaturesMenu: (event, names) => this.editor.showFeaturesMenu(event, names)
    });
    this.editor = createEditor(this.workspace, data, {
      name,
      view,
      settings: this.settings,
      leftInset: () => this.sidebar.coveredWidth,
      onViewChange: () => this.autosave?.schedule(VIEW_SAVE_DELAY)
    });
    const analysis = (section, options) => new ModelAnalysis(this.editor.model, this.solvers[section], {
      kind: section,
      onChange: () => this.sidebar.setAnalysis(section, this.analyses[section].snapshot),
      onStore: () => this.storeAnalyses(),
      onReady: parts => this.announce(section, parts),
      onError: message => showToast(t('toast.analysisFailed', { message }), { type: 'error' }),
      ...options
    });
    this.analyses = {
      sat: analysis('sat'),
      counting: analysis('counting', {
        read: readCounting,
        onTimeout: () => showToast(t('analysis.timeout', { seconds: COUNTING_TIMEOUT }), { type: 'info' })
      })
    };
    this.restoreResults();
    this.editor.model.on('change', ({ kind }) => {
      this.dirty = true;
      this.sourceUrl = null; // the file no longer is the model
      this.autosave?.schedule();
      this.showName();
      this.showFacts(); // name and meta information; new metrics follow from the worker
      if (kind === 'meta') this.storeFacts(); // otherwise the metrics say when they are there
      this.listFiles(); // stored results may be stale now
    });
    this.showName();
    this.listFiles();
    document.title = t('app.titleWithModel', { name, title: t('app.title') });
  }

  // The fact label, in a new worker: when a model is opened, and Analysis > Fact Label.
  // `metrics`: the stored ones of the model as it is, so none are computed; else the tab is
  // greyed out until they are there.
  computeFacts(metrics = null) {
    this.metrics?.destroy();
    this.sidebar.resetFacts();
    let announced = !!metrics;
    this.metrics = new MetricsClient(this.editor.model, {
      metrics,
      onResult: () => {
        this.showFacts();
        this.storeFacts();
        if (!announced) {
          const label = t('facts.title');
          showToast(t('toast.factsReady', { label }), { type: 'info', link: { text: label, onClick: () => this.sidebar?.openFacts() } });
        }
        announced = true;
      },
      onError: message => showToast(t('toast.factsFailed', { message }), { type: 'error' })
    });
    this.showFacts();
  }

  // What the fact label shows
  factLabel(metrics) {
    const { model, name } = this.editor;
    return { name: model.meta.name ?? name, meta: model.meta, metrics };
  }

  // Once the first metrics are there
  showFacts() {
    const metrics = this.metrics?.metrics;
    if (metrics) this.sidebar.setFacts(this.factLabel(metrics));
  }

  // The fact label's file: the model's information and name, and the metrics
  factLabelText(metrics) {
    const { name, meta } = this.factLabel(metrics);
    return JSON.stringify({ ...meta, name, version: METRICS_VERSION, metrics: metricsData(metrics) }, null, 2) + '\n';
  }

  // Keeps the fact label with the project, so that opening it again computes nothing
  storeFacts() {
    if (!this.metrics?.current) return;
    this.storeResult(factLabelFileName(this.editor.name), this.factLabelText(this.metrics.metrics));
  }

  // Writes what was computed from the model as it is now into a file of the project.
  // Without storage there is no place for it.
  async storeResult(path, data) {
    const { editor, projectId, store } = this;
    if (!projectId) return;
    try {
      // Before any await: the revision of the model the data is of
      const revision = modelRevision(editor.model.toJSON());
      await store.putFile(projectId, { path, kind: 'analysis', data, revision });
      this.channel.postMessage({ type: 'changed' });
      if (editor === this.editor) this.listFiles();
    } catch (error) {
      console.error(error);
      showToast(t('toast.autosaveFailed', { message: error.message }), { type: 'error' });
    }
  }

  // The texts of stored results that are of the model as it is, by path
  async storedResults(paths) {
    const { editor, projectId, store } = this;
    const texts = new Map();
    try {
      const files = projectId ? (await store.files(projectId)).filter(file => paths.includes(file.path)) : [];
      const read = await Promise.all(files.map(async file => [file, await new Blob([file.data]).text()]));
      const revision = read.length ? modelRevision(editor.model.toJSON()) : null;
      for (const [file, text] of read) if (!isStale(file, revision)) texts.set(file.path, text);
    } catch (error) {
      console.error(error);
    }
    return texts;
  }

  // When a model is opened, also by a reload: the stored results that are of the model as it
  // is are taken over, and only what is missing is computed
  async restoreResults() {
    const { editor, analyses } = this;
    const analysesPath = analysesFileName(editor.name), factsPath = factLabelFileName(editor.name);
    const texts = await this.storedResults([analysesPath, factsPath]);
    if (analyses !== this.analyses) return; // closed meanwhile
    if (!this.metrics) this.computeFacts(storedMetrics(texts.get(factsPath)));
    const text = texts.get(analysesPath);
    // All of them first: storing one's results writes those of the other too
    if (text) Object.values(analyses).forEach(analysis => analysis.restore(text));
    Object.values(analyses).forEach(analysis => analysis.resume({ announce: true }));
  }

  // The buttons of the analysis tab: what is missing of a section
  runAnalyses(section) {
    this.analyses[section].run(undefined, { announce: true });
  }

  // The Analysis menu's entries: `parts` of a section, from the start
  recomputeAnalyses(section, parts) {
    this.analyses[section].recompute(parts, { announce: true });
  }

  // Says that analyses are done: after opening a model made them run and after each run the
  // user asked for, not after the runs that follow edits
  announce(section, parts) {
    const label = t(parts.join() === 'atomicSets' ? 'analysis.menu.atomicSets' : `analysis.section.${section}`);
    showToast(t('toast.analysesReady', { label }), { type: 'info', link: { text: label, onClick: () => this.sidebar?.openAnalysis() } });
  }

  // Keeps the results of the analyses with the project, as one file, each time one is there;
  // also after a rename, which changes the names in it
  storeAnalyses() {
    const { sat, counting } = this.analyses;
    const data = {
      ...(sat.snapshot && analysisData(sat.snapshot)),
      ...(counting.snapshot && countingData(counting.snapshot))
    };
    if (Object.keys(data).length) this.storeResult(analysesFileName(this.editor.name), JSON.stringify(data, null, 2) + '\n');
  }

  // Fills the sidebar's file list
  async listFiles() {
    const { editor, projectId, store } = this;
    try {
      const files = projectId ? await store.files(projectId) : [];
      if (editor !== this.editor) return; // another project by now
      // The revision tells stale files; hashing the model for none would be wasted
      const revision = files.length ? modelRevision(editor.model.toJSON()) : null;
      this.sidebar.setFiles(fileGroups({ name: editor.name, files, revision }));
    } catch (error) {
      console.error(error);
    }
  }

  // A click on a file of the sidebar: saves the model in that format, the fact label or the
  // stored file
  async downloadFile({ name, format, factLabel, file }) {
    if (format) return this.save(format, this.editor.model.meta);
    try {
      let saved;
      if (factLabel) {
        const { editor } = this;
        const latest = await this.metrics.get();
        if (editor !== this.editor) return;
        const text = this.factLabelText(latest);
        saved = await saveFile(new Blob([text], { type: 'application/json' }), name, { description: 'JSON', extension: 'json' });
      } else {
        const filename = baseName(name) + (name.match(/\.[^./]*$/)?.[0] ?? '');
        saved = await saveFile(new Blob([file.data]), filename);
      }
      if (saved) showToast(t('toast.saved', { filename: saved }));
    } catch (error) {
      showToast(t('toast.saveFailed', { message: error.message }), { type: 'error' });
    }
  }

  showImported = ({ data, name, url }) => this.load(data, documentName(name, data), { sourceUrl: new URL(url, location.href).href });

  // Whether leaving the page now would lose changes
  get unsaved() {
    return this.dirty && (!this.autosave || this.autosave.pending);
  }

  // File > Import from URL…, and the landing page: the import dialog, prefilled
  importFrom(source = {}) {
    openImportDialog({ ...source, onImport: this.showImported });
  }

  // File > Open…
  async openFile() {
    const file = await pickFile(OPEN_ACCEPT);
    if (file) await this.openFileObject(file);
  }

  // Reads a file (chosen or dropped): a model or a project archive; says why if it cannot
  async openFileObject(file) {
    try {
      if (await file.slice(0, 2).text() === 'PK') {
        const { name, model, view, files } = readProject(await readZip(file));
        await this.load(parseModel(JSON.stringify(model), 'json'), name, { view, files });
      } else {
        const data = parseModel(await file.text());
        await this.load(data, documentName(baseName(file.name), data));
      }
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
      this.autosave?.schedule();
      showToast(t('toast.saved', { filename }));
      warnings.forEach(warning => showToast(warning, { type: 'info' }));
    } catch (error) {
      showToast(t('toast.saveFailed', { message: error.message }), { type: 'error' });
    }
  }

  // File > Export project: the model in all formats and the stored files, as a ZIP
  async exportProject() {
    try {
      const { entries, warnings } = projectEntries({ ...this.record(), files: await this.store?.files(this.projectId) ?? [] });
      const filename = await saveFile(await createZip(entries), `${this.editor.name}.zip`, { description: 'ZIP', extension: 'zip' });
      if (!filename) return;
      this.dirty = false;
      this.autosave?.schedule();
      showToast(t('toast.exported', { filename }));
      warnings.forEach(warning => showToast(warning, { type: 'info' }));
    } catch (error) {
      console.error(error);
      showToast(t('toast.exportFailed', { message: error.message }), { type: 'error' });
    }
  }

  async closeModel() {
    if (!(await this.mayLeave())) return;
    this.leave();
    this.showLanding();
    this.afterSwitch();
  }
}

// The metrics in the text of a fact label file, or null if it is not one of this version
function storedMetrics(text) {
  try {
    const { version, metrics } = JSON.parse(text);
    return version === METRICS_VERSION ? metricsFromData(metrics) : null;
  } catch {
    return null;
  }
}
