import { showMenu } from './contextMenu.js';

// A classic menu bar. `menus`: [{ label, entries() }], where entries() returns the
// items of the menu (see showMenu) and is called each time the menu opens, so
// it always reflects the current state. Clicking a title opens its menu; while one is
// open, moving over another title switches to it.
export function createMenuBar(nav, menus) {
  let openIndex = null;
  const titles = menus.map(({ label }, index) => {
    const title = document.createElement('button');
    title.type = 'button';
    title.className = 'fme-menubar-title';
    title.textContent = label;
    title.setAttribute('role', 'menuitem');
    title.setAttribute('aria-haspopup', 'menu');
    // The menu closes on mousedown outside itself; remember whether this title's menu was open
    let wasOpen = false;
    title.addEventListener('mousedown', () => { wasOpen = openIndex === index; });
    title.addEventListener('click', () => { if (!wasOpen) open(index); });
    title.addEventListener('mouseenter', () => { if (openIndex !== null && openIndex !== index) open(index); });
    return title;
  });

  function open(index) {
    const title = titles[index];
    const rect = title.getBoundingClientRect();
    showMenu(menus[index].entries(), {
      x: rect.left,
      y: rect.bottom,
      onClose: () => {
        if (openIndex === index) openIndex = null;
        title.classList.remove('fme-menubar-open');
        title.setAttribute('aria-expanded', 'false');
      }
    });
    openIndex = index;
    title.classList.add('fme-menubar-open');
    title.setAttribute('aria-expanded', 'true');
  }

  nav.setAttribute('role', 'menubar');
  nav.prepend(...titles); // anything else in the bar (the brand) stays to the right
}
