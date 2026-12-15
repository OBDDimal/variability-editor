import modalHtml from './modal.html?raw';
import { fromHtml } from './template.js';
import { t } from '../i18n/i18n.js';

const open = new Set(); // the close functions of the dialogs on screen

export function closeModals() {
  [...open].forEach(close => close());
}

// A modal dialog with Cancel and a confirm button. `body` is a Node; Enter in a form
// body and the confirm button both call `onConfirm(close)`. Esc and Cancel close it.
// `onClose` is called whenever the dialog goes away. A notice has no Cancel
// (`cancellable: false`).
export function openModal({ title, body, confirmLabel, onConfirm, onClose, cancellable = true }) {
  const backdrop = fromHtml(modalHtml).firstElementChild;
  backdrop.querySelector('.fme-modal-title').textContent = title;
  backdrop.querySelector('.fme-modal-body').append(body);

  const abort = new AbortController();
  const close = () => {
    if (!backdrop.isConnected) return;
    abort.abort();
    open.delete(close);
    backdrop.remove();
    onClose?.();
  };

  const button = (label, className, onClick) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = label;
    el.className = className;
    el.addEventListener('click', onClick);
    return el;
  };
  const confirm = button(confirmLabel, 'fme-button fme-button-primary', () => onConfirm(close));
  const actions = backdrop.querySelector('.fme-modal-actions');
  if (cancellable) actions.append(button(t('common.cancel'), 'fme-button', close));
  actions.append(confirm);
  open.add(close);

  body.addEventListener('submit', event => {
    event.preventDefault();
    confirm.click();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  }, { capture: true, signal: abort.signal });

  document.body.append(backdrop);
  (backdrop.querySelector('input, select') ?? confirm).focus();
}

// Yes/no question; resolves true when confirmed
export function confirmDialog({ title, message, confirmLabel = 'OK' }) {
  return new Promise(resolve => {
    const body = document.createElement('p');
    body.textContent = message;
    let confirmed = false;
    openModal({
      title,
      body,
      confirmLabel,
      onConfirm: close => { confirmed = true; close(); },
      onClose: () => resolve(confirmed)
    });
  });
}

// Something the user has to take note of
export function noticeDialog({ title, message, onClose }) {
  const body = document.createElement('p');
  body.textContent = message;
  openModal({ title, body, confirmLabel: 'OK', cancellable: false, onConfirm: close => close(), onClose });
}
