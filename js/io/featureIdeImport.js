import { t } from '../i18n/i18n.js';

// FeatureIDE model.xml -> internal model ({ features, constraints, meta }).
//
// Element tags in <struct> describe the feature's own child relation:
// <and>, <or>, <alt> are features with children, <feature> is a leaf.
// The type of a feature (mandatory/optional/or/xor) is determined by its
// parent's tag, plus its own `mandatory` attribute below an <and>.

const STRUCT_TAGS = ['and', 'or', 'alt', 'feature'];

export function parseFeatureIDE(xmlText) {
  const xml = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (xml.querySelector('parsererror')) throw new Error(t('error.invalidXml'));
  const structRoot = xml.querySelector('struct > *');
  if (!structRoot) throw new Error(t('error.noStruct'));
  const features = parseStruct(structRoot, 'and');
  features.type = 'mandatory';
  // FeatureIDE keeps free text about a model as lines in <comments>
  const description = Array.from(xml.querySelectorAll('featureModel > comments > c')).map(c => c.textContent).join('\n');
  return { features, constraints: parseConstraints(xml), meta: { description } };
}

function featureType(el, parentTag) {
  if (parentTag === 'or') return 'or';
  if (parentTag === 'alt') return 'xor';
  return el.getAttribute('mandatory') === 'true' ? 'mandatory' : 'optional';
}

function parseStruct(el, parentTag) {
  const node = {
    name: el.getAttribute('name'),
    type: featureType(el, parentTag),
    abstract: el.getAttribute('abstract') === 'true'
  };
  const children = Array.from(el.children).filter(c => STRUCT_TAGS.includes(c.tagName));
  if (children.length) node.children = children.map(c => parseStruct(c, el.tagName));
  return node;
}

// Binding strength, weakest first. `imp` and `eq` are not associative,
// so equal-precedence operands get parentheses below them.
const PRECEDENCE = { eq: 1, imp: 2, disj: 3, conj: 4, not: 5, var: 6 };
const OPERATOR = { eq: ' <=> ', imp: ' => ', disj: ' | ', conj: ' & ' };

function operand(el, parentTag) {
  const text = logicToString(el);
  const own = PRECEDENCE[el.tagName];
  const parent = PRECEDENCE[parentTag];
  const nonAssociative = parentTag === 'imp' || parentTag === 'eq';
  return own < parent || (own === parent && nonAssociative) ? `(${text})` : text;
}

function logicToString(el) {
  const tag = el.tagName;
  const children = Array.from(el.children);
  if (tag === 'var') return `'${el.textContent.trim()}'`;
  if (tag === 'not') return '!' + operand(children[0], tag);
  if (OPERATOR[tag]) return children.map(c => operand(c, tag)).join(OPERATOR[tag]);
  throw new Error(`unsupported operator <${tag}>`);
}

function parseConstraints(xml) {
  const constraints = [];
  xml.querySelectorAll('constraints > rule').forEach(rule => {
    const logic = Array.from(rule.children).find(c => c.tagName !== 'description');
    if (!logic) return;
    try {
      constraints.push(logicToString(logic));
    } catch (e) {
      console.warn(`Skipping constraint: ${e.message}`);
    }
  });
  return constraints;
}
