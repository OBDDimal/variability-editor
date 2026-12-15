import { FORMATS } from '../io/formats.js';
import { exportEntries } from './menus.js';
import { t } from '../i18n/i18n.js';

// Contents of the File and Analysis menus. They read the app and call its commands; evaluated when the menu opens.

export function fileMenu(app) {
  const hasModel = !!app.editor;
  return [
    { label: t('menu.open'), action: () => app.openFile() },
    { label: t('menu.importUrl'), action: () => app.importFrom() },
    { separator: true },
    { label: t('menu.saveAs'), disabled: !hasModel, submenu: FORMATS.map(format => ({
      label: t('menu.dialogItem', { label: format.label }), action: () => app.saveAs(format.id)
    })) },
    ...(hasModel ? exportEntries(app.editor) : [{ label: t('menu.exportAs'), disabled: true }]),
    { label: t('menu.exportProject'), disabled: !hasModel, action: () => app.exportProject() },
    { label: t('menu.share'), disabled: !hasModel, action: () => app.share() },
    { separator: true },
    { label: t('menu.close'), disabled: !hasModel, action: () => app.closeModel() }
  ];
}

export function analysisMenu(app) {
  return [
    { label: t('facts.title'), disabled: !app.editor, action: () => app.computeFacts() },
    { separator: true },
    { label: t('analysis.section.sat'), disabled: !app.editor, action: () => app.recomputeAnalyses('sat', ['core', 'falseOptional']) },
    { label: t('analysis.menu.atomicSets'), disabled: !app.editor, action: () => app.recomputeAnalyses('sat', ['atomicSets']) },
    { label: t('analysis.section.counting'), disabled: !app.editor, action: () => app.recomputeAnalyses('counting', ['configurations', 'commonality']) }
  ];
}
