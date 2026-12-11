import { parseFeatureIDE } from './featureIdeImport.js';
import { normalizeGroups } from '../model/normalize.js';

async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url} (HTTP ${response.status}).`);
  return response.text();
}

// Accepts FeatureIDE XML or the internal JSON format ({ features, constraints }).
export async function loadModel(url) {
  const text = await fetchText(url);
  const parsed = text.trimStart().startsWith('<') ? parseFeatureIDE(text) : JSON.parse(text);
  const { features, constraints = [] } = parsed;
  features.type ??= 'mandatory';
  normalizeGroups(features);
  return { features, constraints };
}

// Analysis format: { "<feature name>": ["dead" | "core" | "false-optional", ...] }
export async function loadAnalysis(url) {
  return JSON.parse(await fetchText(url));
}

export function applyAnalysis(node, analysis) {
  node.attr = analysis[node.name] ?? [];
  (node.children ?? []).forEach(child => applyAnalysis(child, analysis));
}
