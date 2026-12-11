import { buildExportSvg } from './svgBuilder.js';

// `source`: { svgNode, legendNode, constraints, withLegend } (see buildExportSvg).
// Both functions start a browser download and resolve with the file name.

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000); // revoking earlier cancels the download in some browsers
}

function serialize(svg) {
  return '<?xml version="1.0" standalone="no"?>\n' + new XMLSerializer().serializeToString(svg);
}

export async function exportSvg(source) {
  const { svg } = buildExportSvg(source);
  const filename = 'feature-model.svg';
  saveBlob(new Blob([serialize(svg)], { type: 'image/svg+xml;charset=utf-8' }), filename);
  return filename;
}

export function exportPng(source) {
  const MAX_SIDE = 8192;
  const { svg, width, height } = buildExportSvg(source);
  const scale = Math.min(2, MAX_SIDE / Math.max(width, height));
  const url = URL.createObjectURL(new Blob([serialize(svg)], { type: 'image/svg+xml;charset=utf-8' }));
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(blob => {
        const filename = 'feature-model.png';
        saveBlob(blob, filename);
        resolve(filename);
      }, 'image/png');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('The diagram could not be rendered to an image.'));
    };
    img.src = url;
  });
}
