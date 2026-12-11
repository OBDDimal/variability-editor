// Text width in the font of the diagram node labels. Uses a canvas, which
// (unlike getBBox) doesn't force the browser to lay out the page.
export function createTextMeasurer() {
  let context = null;
  return label => {
    if (!context) {
      // Resolve the label font once, from an element styled like a node label
      const probe = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      probe.classList.add('fme-measure-svg');
      const group = document.createElementNS(probe.namespaceURI, 'g');
      group.classList.add('fme-node');
      group.append(document.createElementNS(probe.namespaceURI, 'text'));
      probe.append(group);
      document.body.appendChild(probe);
      const style = getComputedStyle(probe.querySelector('text'));
      context = document.createElement('canvas').getContext('2d');
      context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      probe.remove();
    }
    return context.measureText(label).width;
  };
}
