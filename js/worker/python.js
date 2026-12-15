import { loadPyodide } from 'pyodide';
import source from '../../py/analysis.py?raw';

// py/analysis.py as a module, running in Pyodide from `indexURL`; loaded once per worker
let loaded = null;

export function python(indexURL) {
  loaded ??= load(indexURL).catch(error => {
    loaded = null; // try again next time
    throw error;
  });
  return loaded;
}

async function load(indexURL) {
  const pyodide = await loadPyodide({ indexURL });
  await pyodide.loadPackage('python-sat');
  pyodide.FS.writeFile('analysis.py', source);
  return pyodide.pyimport('analysis');
}
