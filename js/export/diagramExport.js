import { buildPdf } from './pdf.js';
import { saveFile } from '../io/fileAccess.js';
import { t } from '../i18n/i18n.js';

// `built`: the result of buildExportSvg(...), made while the diagram was in the state
// to export (the functions here don't touch the page). Each function asks where to
// save and resolves with the file name, or null when the user cancelled.

const MAX_SIDE = 8192;

function serialize(svg) {
  return '<?xml version="1.0" standalone="no"?>\n' + new XMLSerializer().serializeToString(svg);
}

export async function exportSvg({ svg }, basename) {
  const blob = new Blob([serialize(svg)], { type: 'image/svg+xml;charset=utf-8' });
  return saveFile(blob, `${basename}.svg`, { description: t('export.format.svg'), extension: 'svg' });
}

// Draws the export onto a canvas of at most `maxPixels` pixels, at most `unitScale` times its size
function renderCanvas({ svg, width, height }, maxPixels, unitScale) {
  const scale = Math.min(unitScale, MAX_SIDE / Math.max(width, height), Math.sqrt(maxPixels / (width * height)));
  const url = URL.createObjectURL(new Blob([serialize(svg)], { type: 'image/svg+xml;charset=utf-8' }));
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff'; // PDF has no transparency
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve({ canvas, width, height });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(t('export.renderFailed')));
    };
    img.src = url;
  });
}

// 2x, or 1x when the width was fixed (then the image is as wide as asked for)
export async function exportPng(built, basename) {
  const { canvas } = await renderCanvas(built, Infinity, built.fitted ? 1 : 2);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  return saveFile(blob, `${basename}.png`, { description: t('export.format.png'), extension: 'png' });
}

// The diagram is embedded as an image (2x, at most 16 million pixels); the page is
// `width` x `height` points
export async function exportPdf(built, basename) {
  const { canvas, width, height } = await renderCanvas(built, 16e6, 2);
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const rgb = new Uint8Array(canvas.width * canvas.height * 3);
  for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
    rgb[j] = data[i];
    rgb[j + 1] = data[i + 1];
    rgb[j + 2] = data[i + 2];
  }
  const pdf = await buildPdf({ width, height, pixelWidth: canvas.width, pixelHeight: canvas.height, rgb });
  return saveFile(new Blob([pdf], { type: 'application/pdf' }), `${basename}.pdf`, { description: t('export.format.pdf'), extension: 'pdf' });
}
