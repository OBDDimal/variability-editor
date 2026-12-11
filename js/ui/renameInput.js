import { boxStyle } from './boxStyle.js';

function remove() {
  ['rename-input-box', 'rename-hint-box'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.id = ''; // removing a focused input fires blur, which calls this again
    el.remove();
  });
}

// Inline text field over `rect` (a DOMRect), with live validation.
//   validate(name) -> error message or null
//   onCommit(name) is called with the entered text when it is valid and was changed
export function showRenameInput({ rect, value, validate, onCommit }) {
  remove();

  const input = document.createElement('input');
  input.type = 'text';
  input.id = 'rename-input-box';
  input.className = 'fme-rename-input';
  input.value = value;
  input.setAttribute('aria-label', 'Feature name');
  boxStyle('.fme-rename-input').set({
    left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`
  });

  const hint = document.createElement('div');
  hint.id = 'rename-hint-box';
  hint.className = 'fme-rename-hint fme-hidden';
  hint.setAttribute('role', 'alert');
  boxStyle('.fme-rename-hint').set({ left: `${rect.left}px`, top: `${rect.bottom + 6}px` });

  document.body.append(input, hint);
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
      remove();
    } else if (e.key === 'Enter') {
      if (check()) return;
      const name = input.value.trim();
      remove();
      if (name !== value) onCommit(name);
    }
  });
  input.addEventListener('input', check);
  input.addEventListener('blur', remove);
}
