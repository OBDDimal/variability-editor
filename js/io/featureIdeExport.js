import { parseConstraint } from '../model/constraintFormat.js';

// Internal model ({ features, constraints }) -> FeatureIDE model.xml.
// Returns { text, warnings }. Not everything can be expressed: FeatureIDE has one
// group kind per parent, so siblings that mix or/xor with other kinds lose their
// group (they become optional), and constraints that don't parse are left out.

const LOGIC_TAG = { '<=>': 'eq', '=>': 'imp', '|': 'disj', '&': 'conj' };

function escapeXml(text) {
  return String(text).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);
}

function groupTag(node) {
  const types = new Set(node.children.map(child => child.type));
  if (types.size === 1 && types.has('or')) return 'or';
  if (types.size === 1 && types.has('xor')) return 'alt';
  return 'and';
}

function logic(node) {
  if (node.name !== undefined) return `<var>${escapeXml(node.name)}</var>`;
  if (node.not) return `<not>${logic(node.not)}</not>`;
  if (node.paren) return logic(node.paren);
  return nest(LOGIC_TAG[node.op], node.operands.map(logic));
}

// eq and imp take exactly two operands, so longer chains nest to the right
function nest(tag, operands) {
  if ((tag !== 'eq' && tag !== 'imp') || operands.length <= 2) return `<${tag}>${operands.join('')}</${tag}>`;
  return `<${tag}>${operands[0]}${nest(tag, operands.slice(1))}</${tag}>`;
}

export function serializeFeatureIDE({ features, constraints = [], meta = {} }) {
  const warnings = [];
  if (meta.name || meta.author) warnings.push('FeatureIDE XML has no place for the name and author; they were not saved.');
  const lines = ['<?xml version="1.0" encoding="UTF-8" standalone="no"?>', '<featureModel>', '\t<properties/>', '\t<struct>'];

  const struct = (node, depth, parentTag) => {
    const hasChildren = !!node.children?.length;
    const tag = hasChildren ? groupTag(node) : 'feature';
    if (hasChildren && tag === 'and' && node.children.some(child => child.type === 'or' || child.type === 'xor')) {
      warnings.push(`The children of "${node.name}" mix group kinds; the or/alternative ones became optional.`);
    }
    const attributes = [];
    if (node.abstract) attributes.push('abstract="true"');
    if (node.type === 'mandatory' && (parentTag === 'and' || parentTag === undefined)) attributes.push('mandatory="true"');
    attributes.push(`name="${escapeXml(node.name)}"`);
    const indent = '\t'.repeat(depth);
    if (!hasChildren) {
      lines.push(`${indent}<feature ${attributes.join(' ')}/>`);
      return;
    }
    lines.push(`${indent}<${tag} ${attributes.join(' ')}>`);
    node.children.forEach(child => struct(child, depth + 1, tag));
    lines.push(`${indent}</${tag}>`);
  };
  struct(features, 2);
  lines.push('\t</struct>');

  const rules = [];
  let skipped = 0;
  constraints.forEach(constraint => {
    try {
      rules.push(`\t\t<rule>\n\t\t\t${logic(parseConstraint(constraint))}\n\t\t</rule>`);
    } catch {
      skipped++;
    }
  });
  if (skipped) warnings.push(`${skipped} constraint${skipped === 1 ? '' : 's'} could not be converted and ${skipped === 1 ? 'was' : 'were'} left out.`);
  if (rules.length) lines.push('\t<constraints>', ...rules, '\t</constraints>');
  else lines.push('\t<constraints/>');
  if (meta.description) {
    lines.push('\t<comments>', ...meta.description.split('\n').map(line => `\t\t<c>${escapeXml(line)}</c>`), '\t</comments>');
  }
  lines.push('</featureModel>', '');
  return { text: lines.join('\n'), warnings };
}
