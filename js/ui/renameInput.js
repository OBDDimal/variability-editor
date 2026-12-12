import { t } from '../i18n/i18n.js';
import { boxStyle } from './boxStyle.js';

let dispose = null;

export function closeRenameInput() {
  const close = dispose;
  dispose = null; // removing the focused input fires blur, which calls this again
  close?.();
}

// Inline text field over `rect` (a DOMRect), with live validation.
//   validate(name) -> error message or null
//   onCommit(name) is called with the entered text when it is valid and was changed
export function showRenameInput({ rect, value, validate, onCommit }) {
  closeRenameInput();

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'fme-rename-input';
  input.value = value;
  input.setAttribute('aria-label', t('rename.label'));
  boxStyle('.fme-rename-input').set({
    left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`
  });

  const hint = document.createElement('div');
  hint.className = 'fme-rename-hint fme-hidden';
  hint.setAttribute('role', 'alert');
  boxStyle('.fme-rename-hint').set({ left: `${rect.left}px`, top: `${rect.bottom + 6}px` });

  document.body.append(input, hint);
  dispose = () => { input.remove(); hint.remove(); };
  input.focus();
  input.select();

  // Returns the error message, or null when the name can be committed
  function check() {
    const error = validate(input.value);
    input.classList.toggle('fme-rename-error', !!error);
    hint.textContent = error ?? '';
    hint.classList.toggle('fme-hidden', !error);
    return error;
  }

  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      closeRenameInput();
    } else if (e.key === 'Enter') {
      if (check()) return;
      const name = input.value.trim();
      closeRenameInput();
      if (name !== value) onCommit(name);
    }
  });
  input.addEventListener('input', check);
  input.addEventListener('blur', closeRenameInput);
}
