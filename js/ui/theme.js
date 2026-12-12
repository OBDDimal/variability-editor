// Themes are CSS variable sets selected by a class on <body>; the default has none
import { t } from '../i18n/i18n.js';

const THEMES = [
  { id: 'featureide', className: 'fme-featureide-theme' },
  { id: 'nge', className: 'fme-nge-theme' },
  { id: 'kandinsky', className: null }
];

// The themes as { id, label } options for menus and selects
export const themeOptions = () => THEMES.map(({ id }) => ({ id, label: t(`theme.${id}`) }));

export function currentTheme() {
  return THEMES.find(({ className }) => className && document.body.classList.contains(className))?.id ?? 'kandinsky';
}

export function applyTheme(id) {
  THEMES.forEach(({ className }) => className && document.body.classList.remove(className));
  const { className } = THEMES.find(theme => theme.id === id) ?? {};
  if (className) document.body.classList.add(className);
}
