// Runs inside the page. Returns a list of accessibility and layout problems.
(() => {
  const problems = [];
  const visible = (el) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 1 && r.height > 1;
  };
  const describe = (el) =>
    `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/)[0] : ''}`;

  const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  if (overflow > 0) problems.push(`scroll horizontal da página: ${overflow}px`);

  for (const el of document.querySelectorAll('input:not([type=hidden]),select,textarea')) {
    if (!(el.labels?.length || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')))
      problems.push(`campo sem nome: ${describe(el)}`);
  }
  for (const el of document.querySelectorAll('button,a[href]')) {
    if (visible(el) && !(el.textContent.trim() || el.getAttribute('aria-label') || el.getAttribute('title')))
      problems.push(`botão ou ligação sem nome: ${describe(el)}`);
  }
  if (document.querySelectorAll('h1').length !== 1) problems.push(`a página tem ${document.querySelectorAll('h1').length} títulos h1`);
  const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
  const repeated = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  if (repeated.length) problems.push(`ids repetidos: ${repeated.join(', ')}`);

  // Contrast of the text actually rendered (WCAG 1.4.3). Disabled controls are exempt.
  const parse = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const [r, g, b, a = '1'] = m[1].split(/[ ,/]+/).filter(Boolean);
    return [Number(r), Number(g), Number(b), Number(a)];
  };
  const over = (top, bottom) =>
    top
      .slice(0, 3)
      .map((v, i) => v * top[3] + bottom[i] * (1 - top[3]))
      .concat(1);
  const background = (el) => {
    const layers = [];
    for (let n = el; n; n = n.parentElement) {
      const c = parse(getComputedStyle(n).backgroundColor);
      if (c && c[3] > 0) {
        layers.push(c);
        if (c[3] === 1) break;
      }
    }
    return layers.reduceRight((under, layer) => over(layer, under), [255, 255, 255, 1]);
  };
  const luminance = ([r, g, b]) =>
    [r, g, b]
      .map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      })
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const seen = new Set();
  for (const el of document.querySelectorAll('body *')) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    if (!visible(el) || el.closest('button:disabled,[disabled],option,.visually-hidden')) continue;
    let opacity = 1;
    for (let n = el; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
    const style = getComputedStyle(el);
    const bg = background(el);
    const fg = over([...parse(style.color).slice(0, 3), parse(style.color)[3] * opacity], bg);
    const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
    const ratio = (hi + 0.05) / (lo + 0.05);
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) {
      const key = `${describe(el)} ${ratio.toFixed(2)}`;
      if (!seen.has(key)) problems.push(`contraste ${ratio.toFixed(2)}:1 em ${describe(el)} «${el.textContent.trim().slice(0, 30)}»`);
      seen.add(key);
    }
  }
  return problems;
})();
