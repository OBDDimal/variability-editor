import { t } from '../i18n/i18n.js';
const DURATION = { success: 4000, info: 4000, error: 7000 };
const MAX_VISIBLE = 4;
const LEAVE_MS = 200;

let region = null;

function getRegion() {
  if (!region) {
    region = document.createElement('div');
    region.id = 'fme-toasts';
    document.body.appendChild(region);
  }
  return region;
}

// type: 'success' | 'info' | 'error'. Pausing on hover keeps long messages readable.
export function showToast(message, { type = 'success' } = {}) {
  const container = getRegion();
  while (container.children.length >= MAX_VISIBLE) container.firstChild.remove();

  const toast = document.createElement('div');
  toast.className = `fme-toast fme-toast-${type}`;
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');

  const text = document.createElement('span');
  text.className = 'fme-toast-text';
  text.textContent = message;

  const close = document.createElement('button');
  close.className = 'fme-toast-close';
  close.type = 'button';
  close.setAttribute('aria-label', t('toast.dismiss'));
  close.textContent = '×';

  toast.append(text, close);
  container.appendChild(toast);

  let timer;
  const dismiss = () => {
    clearTimeout(timer);
    toast.classList.add('fme-toast-leaving');
    setTimeout(() => toast.remove(), LEAVE_MS);
  };
  const arm = ms => {
    clearTimeout(timer);
    timer = setTimeout(dismiss, ms);
  };
  close.addEventListener('click', dismiss);
  toast.addEventListener('mouseenter', () => clearTimeout(timer));
  toast.addEventListener('mouseleave', () => arm(1500));
  arm(DURATION[type]);
}
