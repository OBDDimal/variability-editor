// Getting model text from a file or URL, and saving files.

export async function fetchText(url) {
  let response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error(`Could not load ${url}. Check the address; the server must also allow cross-origin requests.`);
  }
  if (!response.ok) throw new Error(`Could not load ${url} (HTTP ${response.status}).`);
  return response.text();
}

// Opens the file chooser; resolves with the chosen File, or null when cancelled.
// `accept`: value of the input's accept attribute, e.g. '.xml,.json'
export function pickFile(accept) {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => resolve(input.files[0] ?? null));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

// Saves `blob`. Uses the browser's save dialog where there is one, otherwise a
// download. Resolves with the file name, or null if the user cancelled.
export async function saveFile(blob, filename, { description = 'File', extension } = {}) {
  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: filename,
        types: extension ? [{ description, accept: { [blob.type.split(';')[0] || 'application/octet-stream']: [`.${extension}`] } }] : undefined
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return handle.name;
    } catch (error) {
      if (error.name === 'AbortError') return null;
      // Any other failure (e.g. not allowed in this context): fall back to a download
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000); // revoking earlier cancels the download in some browsers
  return filename;
}

export function baseName(filename) {
  return filename.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '') || 'feature-model';
}

// Document name for a URL, from its last path segment
export function nameOfUrl(url) {
  return baseName(new URL(url, location.href).pathname.split('/').pop());
}
