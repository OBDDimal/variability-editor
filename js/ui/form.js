// Fills a <select> with { id, label } options and selects `value`
export function fillSelect(select, options, value) {
  select.append(...options.map(({ id, label }) => {
    const option = document.createElement('option');
    option.value = id;
    option.textContent = label;
    return option;
  }));
  if (value !== undefined) select.value = value;
}
