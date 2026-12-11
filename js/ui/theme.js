const THEME_CLASSES = { kandinsky: null, nge: 'fme-nge-theme', featureide: 'fme-featureide-theme' };

export const THEMES = [
  { id: 'featureide', label: 'FeatureIDE' },
  { id: 'nge', label: 'Neon Genesis Evangelion' },
  { id: 'kandinsky', label: 'Kandinsky-inspired' }
];

// Themes are CSS variable sets selected by a class on <body>
export function applyTheme(theme) {
  Object.values(THEME_CLASSES).forEach(cls => cls && document.body.classList.remove(cls));
  if (THEME_CLASSES[theme]) document.body.classList.add(THEME_CLASSES[theme]);
}
