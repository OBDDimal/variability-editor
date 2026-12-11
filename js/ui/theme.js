// Themes are CSS variable sets selected by a class on <body>; the default has none
export const THEMES = [
  { id: 'featureide', label: 'FeatureIDE', className: 'fme-featureide-theme' },
  { id: 'nge', label: 'Neon Genesis Evangelion', className: 'fme-nge-theme' },
  { id: 'kandinsky', label: 'Kandinsky-inspired', className: null }
];

export function currentTheme() {
  return THEMES.find(({ className }) => className && document.body.classList.contains(className))?.id ?? 'kandinsky';
}

export function applyTheme(id) {
  THEMES.forEach(({ className }) => className && document.body.classList.remove(className));
  const { className } = THEMES.find(theme => theme.id === id) ?? {};
  if (className) document.body.classList.add(className);
}
