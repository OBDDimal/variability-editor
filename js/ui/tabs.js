// Tabs as in the ARIA pattern: each [role=tab] shows the element its aria-controls names.
// The first tab is selected; Left/Right move along the tabs. onSelect(tab) is told each time.
export function enableTabs(root, { onSelect } = {}) {
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  const select = chosen => {
    tabs.forEach(tab => {
      const selected = tab === chosen;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      root.querySelector(`#${tab.getAttribute('aria-controls')}`).hidden = !selected;
    });
    onSelect?.(chosen);
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', e => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = tabs[(i + step + tabs.length) % tabs.length];
      select(next);
      next.focus();
    });
  });
  select(tabs[0]);
}
