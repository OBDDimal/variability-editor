import greeterHtml from './ui/greeter.html?raw';
import { fromHtml } from './ui/template.js';
import { createEditor } from './editor.js';
import { loadModel, loadAnalysis, applyAnalysis } from './io/loader.js';

const EXAMPLES = [
  {
    label: 'BerkeleyDB (FeatureIDE XML)',
    model: 'https://raw.githubusercontent.com/FeatureIDE/FeatureIDE/develop/plugins/de.ovgu.featureide.examples/featureide_examples/FeatureModels/BerkeleyDB/model.xml'
  },
  { label: 'Small model with analysis', model: 'example01.json', analysis: 'example01-analysis.json' }
];

const app = document.getElementById('app');

function showGreeter(error) {
  const form = document.createElement('form');
  form.className = 'fme-greeter';
  form.append(fromHtml(greeterHtml));
  form.querySelector('.fme-greeter-error').textContent = error ?? '';
  const examples = form.querySelector('.fme-greeter-examples');
  EXAMPLES.forEach(example => {
    const li = document.createElement('li');
    const link = document.createElement('a');
    link.textContent = example.label;
    link.href = '?' + new URLSearchParams({ model: example.model, ...(example.analysis && { analysis: example.analysis }) });
    li.appendChild(link);
    examples.appendChild(li);
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const data = new FormData(form);
    const params = new URLSearchParams({ model: data.get('model') });
    if (data.get('analysis')) params.set('analysis', data.get('analysis'));
    location.search = params.toString();
  });
  app.replaceChildren(form);
}

async function open(modelUrl, analysisUrl) {
  const model = await loadModel(modelUrl);
  if (analysisUrl) applyAnalysis(model.features, await loadAnalysis(analysisUrl));
  app.replaceChildren();
  createEditor(app, model, { growX: 25 });
}

const params = new URLSearchParams(location.search);
if (params.has('model')) {
  open(params.get('model'), params.get('analysis')).catch(error => {
    console.error(error);
    showGreeter(error.message);
  });
} else {
  showGreeter();
}
