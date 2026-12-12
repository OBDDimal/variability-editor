import shareHtml from './shareDialog.html?raw';
import qrcode from 'qrcode-generator';
import { fromHtml } from './template.js';
import { t } from '../i18n/i18n.js';
import { openModal } from './modal.js';

const SVG = 'http://www.w3.org/2000/svg';
const QUIET_ZONE = 4; // modules of white around the code, as the standard asks
const LONG_LINK = 2000; // characters; chat programs and some servers cut off longer ones

// The QR code of `text` as an SVG element, or null when it does not fit into one
function qrSvg(text) {
  const code = qrcode(0, 'L');
  try {
    code.addData(text);
    code.make();
  } catch {
    return null;
  }
  const size = code.getModuleCount();
  const total = size + 2 * QUIET_ZONE;
  let path = '';
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size;) {
      if (!code.isDark(row, col)) { col++; continue; }
      const start = col;
      while (col < size && code.isDark(row, col)) col++;
      path += `M${start + QUIET_ZONE} ${row + QUIET_ZONE}h${col - start}v1h${start - col}z`;
    }
  }
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${total} ${total}`);
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', t('share.qrLabel'));
  const background = document.createElementNS(SVG, 'rect');
  background.setAttribute('width', total);
  background.setAttribute('height', total);
  background.setAttribute('fill', '#fff');
  const modules = document.createElementNS(SVG, 'path');
  modules.setAttribute('d', path);
  modules.setAttribute('fill', '#000');
  svg.append(background, modules);
  return svg;
}

// Shows a link that opens the model, as a QR code and as text to copy; a click on the code
// shows it full screen.
//   links      { source, compressed }: the link to the file the model was loaded from (null if
//              there is none, then that choice is greyed out) and the link that carries the model
//   onCopy(link)   called when "Copy link" is pressed (the dialog stays open)
export function openShareDialog({ links, onCopy }) {
  const body = fromHtml(shareHtml).firstElementChild;
  const qr = body.querySelector('.fme-share-qr');
  const note = body.querySelector('.fme-share-note');
  const field = body.querySelector('.fme-share-url');
  const choices = Object.fromEntries([...body.querySelectorAll('input[name="mode"]')].map(radio => [radio.value, radio]));
  field.addEventListener('focus', () => field.select());

  const toggleFullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : qr.requestFullscreen?.());
  qr.addEventListener('click', toggleFullscreen);
  qr.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleFullscreen();
    }
  });

  const show = mode => {
    const link = links[mode];
    field.value = link;
    const svg = qrSvg(link);
    qr.replaceChildren(...(svg ? [svg] : []));
    qr.hidden = !svg;
    const intro = mode === 'source' ? t('share.noteSource') : t('share.note');
    note.textContent = svg ? intro : t('share.tooBig');
    if (link.length > LONG_LINK) note.textContent += ' ' + t('share.long', { length: link.length });
  };

  choices.source.disabled = !links.source;
  choices.source.closest('label').title = links.source ? '' : t('share.sourceUnavailable');
  const initial = links.source ? 'source' : 'compressed';
  choices[initial].checked = true;
  Object.values(choices).forEach(radio => radio.addEventListener('change', () => show(radio.value)));
  show(initial);

  openModal({ title: t('share.title'), body, confirmLabel: t('share.confirm'), onConfirm: () => onCopy(field.value) });
}
