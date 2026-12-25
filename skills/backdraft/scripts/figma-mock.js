// A strict stand-in for the Figma plugin API. It runs in Chrome, inside the prototype's own page, so it uses
// the same fonts. Nodes are DOM elements laid out with flexbox in a shadow root, out of reach of the page's CSS.
// It throws wherever Figma is known to throw, and for everything it does not know. It is not Figma.
module.exports = (PROPS, opt) => {
  const TYPES = { FRAME: 'FrameNode', COMPONENT: 'ComponentNode', COMPONENT_SET: 'ComponentSetNode', INSTANCE: 'InstanceNode', TEXT: 'TextNode', RECTANGLE: 'RectangleNode', ELLIPSE: 'EllipseNode', VECTOR: 'VectorNode' };
  const ENUMS = {
    layoutMode: ['NONE', 'HORIZONTAL', 'VERTICAL'], layoutWrap: ['NO_WRAP', 'WRAP'], layoutPositioning: ['AUTO', 'ABSOLUTE'],
    primaryAxisAlignItems: ['MIN', 'MAX', 'CENTER', 'SPACE_BETWEEN'], counterAxisAlignItems: ['MIN', 'MAX', 'CENTER', 'BASELINE'],
    textAutoResize: ['NONE', 'HEIGHT', 'WIDTH_AND_HEIGHT', 'TRUNCATE'], textAlignHorizontal: ['LEFT', 'CENTER', 'RIGHT', 'JUSTIFIED'],
    textCase: ['ORIGINAL', 'UPPER', 'LOWER'], textDecoration: ['NONE', 'UNDERLINE', 'STRIKETHROUGH'], strokeAlign: ['INSIDE', 'OUTSIDE', 'CENTER']
  };
  const WEIGHTS = { thin: 100, extralight: 200, ultralight: 200, light: 300, regular: 400, italic: 400, medium: 500, semibold: 600, demibold: 600, bold: 700, extrabold: 800, ultrabold: 800, black: 900, heavy: 900 };
  const TEXT_PROPS = ['characters', 'fontSize', 'lineHeight', 'letterSpacing', 'textAutoResize', 'textAlignHorizontal', 'textCase', 'textDecoration'];
  const err = (m) => { throw new Error('MOCK: ' + m); };
  const copy = (v) => v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v;

  const host = document.createElement('div');
  document.documentElement.style.cssText = 'overflow:auto !important;height:auto !important';
  document.body.innerHTML = '';
  document.body.style.cssText = 'all:initial !important;display:block !important;margin:0 !important';
  host.style.cssText = 'all:initial;display:block';
  document.body.append(host);
  const canvas = document.createElement('div');
  canvas.style.cssText = 'position:relative;width:40000px;height:20000px;background:#888';
  host.attachShadow({ mode: 'open' }).append(canvas);

  const log = { notify: [], closed: 0, made: 0 };
  const fonts = new Set(), variables = new Map(), collections = new Map(), imageUrls = new Map(), raw = new WeakMap();
  let id = 1;
  const unwrap = (p) => raw.get(p) || err('not a node');
  const auto = (n) => !!n && !!n.layoutMode && n.layoutMode !== 'NONE';
  const parentOf = (n) => n.parent && n.parent !== page ? n.parent : null;
  const all = (n) => n.children.reduce((a, c) => a.concat(c, all(c)), []);
  const inInstance = (n) => { for (let p = n.parent; p; p = p.parent) if (p.type === 'INSTANCE') return true; return false; };
  const rect = (n) => n.el.getBoundingClientRect();

  /* ---------- Paints ---------- */

  const resolve = (v) => {
    const value = v.valuesByMode[collections.get(v.variableCollectionId).defaultModeId];
    return value.type === 'VARIABLE_ALIAS' ? resolve(variables.get(value.id)) : value;
  };
  const rgba = (c, a) => `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${a})`;
  const solid = (p) => rgba(p.boundVariables && p.boundVariables.color ? resolve(variables.get(p.boundVariables.color.id)) : p.color, p.opacity === undefined ? 1 : p.opacity);
  const checkColour = (c, withAlpha) => {
    if (withAlpha !== ('a' in c)) err(withAlpha ? 'this colour needs an alpha' : 'alpha belongs in opacity, not in a solid colour');
    for (const k in c) if (!(c[k] >= 0 && c[k] <= 1)) err('colour out of range');
  };
  const checkPaints = (paints) => {
    if (!Array.isArray(paints)) err('paints must be an array');
    if (paints.length > 1) err('mock lacks more than one paint per layer; use separate layers');
    paints.forEach((p) => {
      if (p.type === 'SOLID') checkColour(p.color, false);
      else if (p.type === 'IMAGE') {
        if (!imageUrls.has(p.imageHash)) err('unknown image');
        if (!['CROP', 'FILL', 'FIT'].includes(p.scaleMode)) err('mock lacks image mode ' + p.scaleMode);
        if (p.scaleMode === 'CROP' && !p.imageTransform) err('CROP needs an imageTransform');
      } else if (p.type === 'GRADIENT_LINEAR') p.gradientStops.forEach((s) => { checkColour(s.color, true); if (!(s.position >= 0 && s.position <= 1)) err('gradient stop out of range'); });
      else err('mock lacks paint ' + p.type);
    });
  };
  const direction = (t) => {
    const at = (x, y) => t[0][0] * x + t[0][1] * y + t[0][2], near = (a, b) => Math.abs(a - b) < 1e-6;
    if (near(at(0, 0), at(1, 0))) { if (near(at(0, 0), 0) && near(at(0, 1), 1)) return 'bottom'; if (near(at(0, 0), 1) && near(at(0, 1), 0)) return 'top'; }
    if (near(at(0, 0), at(0, 1))) { if (near(at(0, 0), 0) && near(at(1, 0), 1)) return 'right'; if (near(at(0, 0), 1) && near(at(1, 0), 0)) return 'left'; }
    return err('mock draws only straight, full-length gradients');
  };

  /* ---------- Drawing ---------- */

  const fontCss = (f) => {
    const italic = /italic|oblique/i.test(f.style), weight = f.style.toLowerCase().replace(/[^a-z]/g, '').replace(/(?!^)italic|oblique/, '');
    if (!WEIGHTS[weight]) err(`mock does not know the weight of the font style "${f.style}"`);
    return [italic ? 'italic' : 'normal', WEIGHTS[weight], `"${f.family}"`];
  };
  function drawText(n) {
    const s = n.el.style, [slant, weight, family] = fontCss(n.fontName);
    s.color = n.fills[0] ? solid(n.fills[0]) : 'transparent';
    if (n.lineHeight.unit === 'AUTO') err('mock lacks automatic line height; set it in px');
    s.font = `${slant} ${weight} ${n.fontSize}px/${n.lineHeight.unit === 'PIXELS' ? n.lineHeight.value + 'px' : n.lineHeight.value / 100} ${family}`;
    s.letterSpacing = n.letterSpacing.value ? (n.letterSpacing.unit === 'PERCENT' ? n.letterSpacing.value / 100 + 'em' : n.letterSpacing.value + 'px') : 'normal';
    s.whiteSpace = 'pre-wrap';
    s.overflowWrap = 'anywhere';
    s.textAlign = n.textAlignHorizontal.toLowerCase().replace('justified', 'justify');
    s.textTransform = { ORIGINAL: 'none', UPPER: 'uppercase', LOWER: 'lowercase' }[n.textCase];
    s.textDecoration = { NONE: 'none', UNDERLINE: 'underline', STRIKETHROUGH: 'line-through' }[n.textDecoration];
    const cuts = [...new Set([0, n.characters.length, ...n.ranges.flatMap((r) => [r.from, r.to])])].sort((a, b) => a - b);
    n.el.textContent = '';
    for (let i = 0; i + 1 < cuts.length; i++) {
      const part = n.characters.slice(cuts[i], cuts[i + 1]), hit = n.ranges.filter((r) => r.from <= cuts[i] && r.to >= cuts[i + 1]);
      if (!hit.length) { n.el.append(part); continue; }
      const span = document.createElement('span');
      span.textContent = part;
      hit.forEach((r) => {
        if (r.key === 'fontName') { const f = fontCss(r.value); span.style.fontStyle = f[0]; span.style.fontWeight = f[1]; span.style.fontFamily = f[2]; }
        if (r.key === 'fills') span.style.color = solid(r.value[0]);
        if (r.key === 'fontSize') span.style.fontSize = r.value + 'px';
        if (r.key === 'textDecoration') span.style.textDecoration = r.value === 'UNDERLINE' ? 'underline' : 'none';
      });
      n.el.append(span);
    }
  }
  function draw(n) {
    if (n.type === 'VECTOR') {
      n.el.setAttribute('stroke', n.strokes[0] ? solid(n.strokes[0]) : 'none');
      n.el.setAttribute('fill', n.fills[0] ? solid(n.fills[0]) : 'none');
      return;
    }
    const s = n.el.style, p = parentOf(n), loose = !p || !auto(p) || n.layoutPositioning === 'ABSOLUTE';
    n.el.dataset.name = n.name;
    n.el.dataset.type = n.type;
    Object.assign(s, { boxSizing: 'border-box', position: loose ? 'absolute' : 'relative', left: loose ? n.x + 'px' : 'auto', top: loose ? n.y + 'px' : 'auto', margin: '0', flex: 'none', alignSelf: '', width: '', height: '', minWidth: '0', background: '', boxShadow: '', display: n.visible ? 'block' : 'none', opacity: String(n.opacity), overflow: n.clipsContent && n.type !== 'TEXT' ? 'hidden' : 'visible' });
    for (const [axis, dim, mode, fixed] of [['HORIZONTAL', 'width', 'sizeH', 'fixedW'], ['VERTICAL', 'height', 'sizeV', 'fixedH']]) {
      if (n[mode] === 'FIXED') s[dim] = n[fixed] + 'px';
      else if (n[mode] === 'HUG') s[dim] = 'max-content';
      else if (p.layoutMode === axis) s.flex = '1 1 0';
      else s.alignSelf = 'stretch';
    }
    for (const k of ['minWidth', 'maxWidth', 'minHeight', 'maxHeight']) if (n[k] !== null) s[k] = n[k] + 'px';
    if (!loose && p.itemSpacing < 0) {
      const flow = p.children.filter((c) => c.layoutPositioning !== 'ABSOLUTE');
      if (flow.indexOf(n) > 0) s[p.layoutMode === 'HORIZONTAL' ? 'marginLeft' : 'marginTop'] = p.itemSpacing + 'px';
    }
    if (n.type === 'TEXT') {
      s.height = n.textAutoResize === 'NONE' ? n.fixedH + 'px' : 'auto';
      if (n.textAutoResize === 'WIDTH_AND_HEIGHT') s.width = 'max-content';
      drawText(n);
      return;
    }
    if (auto(n)) {
      const main = { MIN: 'flex-start', MAX: 'flex-end', CENTER: 'center', SPACE_BETWEEN: 'space-between' };
      const horizontal = n.layoutMode === 'HORIZONTAL', gap = Math.max(0, n.itemSpacing), other = n.counterAxisSpacing || 0;
      if (n.visible) s.display = 'flex';
      s.flexDirection = horizontal ? 'row' : 'column';
      s.flexWrap = n.layoutWrap === 'WRAP' ? 'wrap' : 'nowrap';
      s.alignContent = 'flex-start';
      s.columnGap = (horizontal ? gap : other) + 'px';
      s.rowGap = (horizontal ? other : gap) + 'px';
      // As seen in a real file: new auto layout frames count strokes on top of the padding unless this is switched off.
      const edge = n.strokesIncludedInLayout && n.strokes.length ? [n.strokeTopWeight, n.strokeRightWeight, n.strokeBottomWeight, n.strokeLeftWeight] : [0, 0, 0, 0];
      s.padding = [n.paddingTop, n.paddingRight, n.paddingBottom, n.paddingLeft].map((v, i) => v + edge[i] + 'px').join(' ');
      s.justifyContent = main[n.primaryAxisAlignItems];
      s.alignItems = n.counterAxisAlignItems === 'BASELINE' ? 'baseline' : main[n.counterAxisAlignItems];
    }
    const f = n.fills[0];
    if (f && f.type === 'SOLID') s.background = solid(f);
    if (f && f.type === 'IMAGE') {
      s.background = `url(${imageUrls.get(f.imageHash)}) center / ${f.scaleMode === 'FIT' ? 'contain' : 'cover'} no-repeat`;
      if (f.scaleMode === 'CROP') {
        const t = f.imageTransform, w = n.fixedW / t[0][0], h = n.fixedH / t[1][1];
        s.backgroundSize = `${w}px ${h}px`;
        s.backgroundPosition = `${-t[0][2] * w}px ${-t[1][2] * h}px`;
      }
    }
    if (f && f.type === 'GRADIENT_LINEAR') s.background = `linear-gradient(to ${direction(f.gradientTransform)}, ${f.gradientStops.map((q) => `${rgba(q.color, q.color.a)} ${q.position * 100}%`).join(', ')})`;
    const shadows = n.effects.map((e) => `${e.offset.x}px ${e.offset.y}px ${e.radius}px ${e.spread || 0}px ${rgba(e.color, e.color.a)}`);
    const w = [n.strokeTopWeight, n.strokeRightWeight, n.strokeBottomWeight, n.strokeLeftWeight];
    if (n.strokes[0] && w.some(Boolean)) {
      if (n.strokeAlign !== 'INSIDE') err('mock lacks strokes that are not INSIDE');
      const c = solid(n.strokes[0]);
      n.el.dataset.border = w.join(' ') + ' ' + c;
      if (w.every((v) => v === w[0])) shadows.unshift(`inset 0 0 0 ${w[0]}px ${c}`);
      else [[0, w[0]], [-w[1], 0], [0, -w[2]], [w[3], 0]].forEach(([x, y]) => { if (x || y) shadows.unshift(`inset ${x}px ${y}px 0 ${c}`); });
    } else delete n.el.dataset.border;
    s.boxShadow = shadows.join(', ');
    s.borderRadius = n.type === 'ELLIPSE' ? '50%' : n.type === 'COMPONENT_SET' ? '' : [n.topLeftRadius, n.topRightRadius, n.bottomRightRadius, n.bottomLeftRadius].map((v) => v + 'px').join(' ');
  }
  const redraw = (n) => { draw(n); n.children.forEach(draw); };

  /* ---------- Nodes ---------- */

  const blank = (type, el) => ({
    type, el, id: '1:' + id++, name: type, removed: false, parent: null, children: [], visible: true, opacity: 1, x: 0, y: 0, fixedW: 100, fixedH: 100, sizeH: 'FIXED', sizeV: 'FIXED',
    minWidth: null, maxWidth: null, minHeight: null, maxHeight: null,
    layoutMode: 'NONE', layoutWrap: 'NO_WRAP', layoutPositioning: 'AUTO', itemSpacing: 0, counterAxisSpacing: 0, primaryAxisAlignItems: 'MIN', counterAxisAlignItems: 'MIN',
    paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 0, clipsContent: true, strokesIncludedInLayout: true, constraints: { horizontal: 'MIN', vertical: 'MIN' },
    fills: type === 'FRAME' || type === 'COMPONENT' ? [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }] : [], strokes: [], effects: [], strokeAlign: 'INSIDE',
    strokeWeight: 1, strokeTopWeight: 1, strokeRightWeight: 1, strokeBottomWeight: 1, strokeLeftWeight: 1,
    cornerRadius: 0, topLeftRadius: 0, topRightRadius: 0, bottomRightRadius: 0, bottomLeftRadius: 0, description: '',
    characters: '', ranges: [], fontName: { family: 'Inter', style: 'Regular' }, fontSize: 12, lineHeight: { unit: 'PERCENT', value: 121 }, letterSpacing: { unit: 'PERCENT', value: 0 },
    textAutoResize: 'WIDTH_AND_HEIGHT', textAlignHorizontal: 'LEFT', textCase: 'ORIGINAL', textDecoration: 'NONE',
    data: {}, definitions: {}, references: null, values: {}
  });
  function detach(n) {
    if (!n.parent) return;
    n.parent.children.splice(n.parent.children.indexOf(n), 1);
    n.parent = null;
    n.el.remove();
  }
  function append(p, n) {
    if (n.removed) err('appending a removed node');
    if (p !== page && (p.type === 'INSTANCE' || inInstance(p))) err('appending inside an instance');
    if (opt.frozen && opt.frozen.has(p)) err('adding to existing content');
    detach(n);
    p.children.push(n);
    n.parent = p;
    p.el.append(n.el);
    if (p === page) draw(n); else redraw(p);
  }
  function setSizing(n, axis, value) {
    const p = parentOf(n), mode = axis === 'H' ? 'sizeH' : 'sizeV';
    if (!['FIXED', 'HUG', 'FILL'].includes(value)) err('unknown sizing ' + value);
    if (value === 'HUG' && !(auto(n) || (n.type === 'TEXT' && auto(p)))) err(`HUG works only on auto layout frames and on text inside them: ${n.name}`);
    if (value === 'FILL') {
      if (!auto(p)) err(`FILL needs an auto layout parent: ${n.name}`);
      if (n.layoutPositioning === 'ABSOLUTE') err(`FILL on an absolute layer: ${n.name}`);
      if (p[mode] === 'HUG') err(`FILL inside a hugging parent collapses: ${n.name} in ${p.name}`);
      if (n.type === 'TEXT' && axis === 'H' && n.textAutoResize === 'WIDTH_AND_HEIGHT') err(`set textAutoResize before FILL: ${n.name}`);
    }
    if (value === 'FIXED' && n[mode] !== 'FIXED') { if (axis === 'H') n.fixedW = rect(n).width; else n.fixedH = rect(n).height; }
    n[mode] = value;
    redraw(n);
    if (p) redraw(p);
  }
  function clone(n, type) {
    const c = Object.assign(blank(type || n.type, n.el.cloneNode(false)));
    for (const k of Object.keys(n)) if (!['type', 'el', 'id', 'parent', 'children', 'data', 'definitions', 'proxy'].includes(k)) c[k] = n[k];
    register(c);
    if (n.svg) c.el.append(n.el.firstChild.cloneNode(false)); // icons keep their <svg> inside instances
    n.children.forEach((k) => { const q = clone(k); c.children.push(q); q.parent = c; (n.svg ? c.el.firstChild : c.el).append(q.el); });
    return c;
  }
  const count = () => { if (++log.made === opt.failAt) err('forced failure'); };
  const needFont = (f) => { if (!fonts.has(f.family + '|' + f.style)) err(`font not loaded: ${f.family} ${f.style}`); };
  const setRange = (key) => (n, from, to, value) => {
    if (!(from >= 0 && to <= n.characters.length && from < to)) err('range outside the text');
    needFont(key === 'fontName' ? value : n.fontName);
    if (key === 'fills') checkPaints(value);
    n.ranges.push({ key, from, to, value });
    draw(n);
  };

  const METHODS = {
    appendChild: (n, p) => append(n, unwrap(p)),
    remove(n) { if (n.removed) err('removing a node twice'); if (opt.frozen && opt.frozen.has(n)) err('removed existing content'); detach(n); [n, ...all(n)].forEach((c) => { c.removed = true; }); },
    resize(n, w, h) {
      if (!(w >= 0.01 && h >= 0.01)) err(`resize to ${w}x${h}: ${n.name}`);
      if (inInstance(n)) err('resizing inside an instance');
      n.fixedW = w; n.fixedH = h; n.sizeH = n.sizeV = 'FIXED';
      if (n.type === 'TEXT') n.textAutoResize = 'NONE';
      if (n.svg) { n.el.firstChild.setAttribute('width', w); n.el.firstChild.setAttribute('height', h); }
      redraw(n);
      if (parentOf(n)) redraw(parentOf(n));
    },
    findOne: (n, f) => { const hit = all(n).find((c) => f(c.proxy)); return hit ? hit.proxy : null; },
    findAll: (n, f) => all(n).map((c) => c.proxy).filter(f || (() => true)),
    setPluginData(n, k, v) { if (typeof v !== 'string') err('plugin data must be a string'); n.data[k] = v; },
    getPluginData: (n, k) => n.data[k] || '',
    setRangeFontName: setRange('fontName'), setRangeFills: setRange('fills'), setRangeFontSize: setRange('fontSize'), setRangeTextDecoration: setRange('textDecoration'),
    addComponentProperty(n, name, type, value) {
      if (n.type === 'COMPONENT' && n.parent && n.parent.type === 'COMPONENT_SET') err('add properties before combining variants');
      if (!{ TEXT: typeof value === 'string', BOOLEAN: typeof value === 'boolean' }[type]) err('mock lacks this component property: ' + type);
      const key = `${name}#${id++}:0`;
      n.definitions[key] = { type, value };
      return key;
    },
    createInstance(n) {
      count();
      const c = clone(n, 'INSTANCE');
      c.x = c.y = 0;
      c.layoutPositioning = 'AUTO';
      c.values = copy(n.definitions);
      append(page, c);
      return c.proxy;
    },
    setProperties(n, wanted) {
      for (const key in wanted) {
        if (!n.values[key]) err('unknown component property ' + key);
        if (typeof wanted[key] !== typeof n.values[key].value) err('wrong value for ' + key);
        n.values[key].value = wanted[key];
        const linked = all(n).filter((c) => c.references && Object.values(c.references).includes(key));
        if (!linked.length) err('component property is not linked to a layer: ' + key);
        linked.forEach((c) => {
          if (c.references.characters === key) { needFont(c.fontName); c.characters = wanted[key]; c.ranges = []; }
          if (c.references.visible === key) c.visible = wanted[key];
          draw(c);
        });
      }
    }
  };

  function register(n) {
    const allowed = PROPS[TYPES[n.type]];
    n.proxy = new Proxy(n, {
      get(_, k) {
        if (typeof k === 'symbol' || k === 'then') return undefined;
        if (!(k in allowed)) err(`no such property "${k}" on ${n.type}`);
        if (n.removed && k !== 'removed' && k !== 'id') err(`reading "${k}" of a removed node`);
        if (allowed[k] === 'm') return METHODS[k] ? (...a) => METHODS[k](n, ...a) : err(`mock lacks ${n.type}.${k}()`);
        if (k === 'width' || k === 'height') return n.svg || n.type === 'VECTOR' ? n[k === 'width' ? 'fixedW' : 'fixedH'] : rect(n)[k];
        if (k === 'x' || k === 'y') { const p = parentOf(n); return p && auto(p) && n.layoutPositioning !== 'ABSOLUTE' ? rect(n)[k] - rect(p)[k] : n[k]; }
        if (k === 'absoluteBoundingBox') { const b = rect(n), c = canvas.getBoundingClientRect(); return { x: b.x - c.x, y: b.y - c.y, width: b.width, height: b.height }; }
        if (k === 'children') return n.children.map((c) => c.proxy);
        if (k === 'parent') return n.parent === page ? pageProxy : n.parent && n.parent.proxy;
        if (k === 'layoutSizingHorizontal') return n.sizeH;
        if (k === 'layoutSizingVertical') return n.sizeV;
        if (k === 'componentProperties') return copy(n.values);
        if (!(k in n)) err(`mock lacks ${n.type}.${k}`);
        return copy(n[k]);
      },
      set(_, k, v) {
        if (allowed[k] !== 'w') err(`"${String(k)}" cannot be set on ${n.type}`);
        if (n.removed) err('writing to a removed node');
        if (opt.frozen && opt.frozen.has(n)) err(`changed existing layer ${n.name}`);
        if (inInstance(n)) err(`changing "${k}" inside an instance; use a component property or a variant`);
        if (v === undefined || (typeof v === 'number' && !isFinite(v))) err(`invalid value for "${k}" on ${n.name}`);
        if (k === 'layoutSizingHorizontal' || k === 'layoutSizingVertical') { setSizing(n, k === 'layoutSizingHorizontal' ? 'H' : 'V', v); return true; }
        if (k === 'componentPropertyReferences') {
          let c = n.parent;
          while (c && c.type !== 'COMPONENT') c = c.parent;
          if (!c || !Object.values(v).every((key) => c.definitions[key])) err('unknown component property reference');
          n.references = v;
          return true;
        }
        if (!(k in n)) err(`mock lacks ${n.type}.${k}`);
        if (ENUMS[k] && !ENUMS[k].includes(v)) err(`${k} cannot be ${v}`);
        if (k === 'fills' || k === 'strokes') checkPaints(v);
        if (k === 'effects') v.forEach((e) => { if (e.type !== 'DROP_SHADOW') err('mock lacks effect ' + e.type); checkColour(e.color, true); if (!e.blendMode || !('visible' in e)) err('a shadow needs visible and blendMode'); });
        if (k === 'layoutPositioning' && v === 'ABSOLUTE' && !auto(parentOf(n))) err('ABSOLUTE needs an auto layout parent');
        if (/^(primaryAxisAlignItems|counterAxisAlignItems|itemSpacing|counterAxisSpacing|layoutWrap|strokesIncludedInLayout|padding.*)$/.test(k) && !auto(n)) err(`set layoutMode before ${k}`);
        if (/^(padding|corner|topL|topR|bottomL|bottomR)/.test(k) && v < 0) err(`${k} cannot be negative`);
        if (k === 'layoutWrap' && v === 'WRAP' && n.layoutMode !== 'HORIZONTAL') err('only horizontal frames can wrap');
        if (n.type === 'TEXT' && k === 'fontName') needFont(v);
        if (n.type === 'TEXT' && TEXT_PROPS.includes(k)) needFont(n.fontName);
        if (k === 'characters') n.ranges = [];
        if (k === 'layoutMode' && v !== 'NONE' && n.layoutMode === 'NONE') n.sizeH = n.sizeV = 'HUG';
        if (k === 'strokeWeight') n.strokeTopWeight = n.strokeRightWeight = n.strokeBottomWeight = n.strokeLeftWeight = v;
        if (k === 'cornerRadius') n.topLeftRadius = n.topRightRadius = n.bottomRightRadius = n.bottomLeftRadius = v;
        n[k] = copy(v);
        redraw(n);
        return true;
      }
    });
    raw.set(n.proxy, n);
    return n.proxy;
  }
  function make(type) {
    count();
    const n = blank(type, document.createElement('div'));
    register(n);
    append(page, n);
    if (type === 'TEXT') { n.sizeH = n.sizeV = 'HUG'; draw(n); }
    return n.proxy;
  }

  const page = { type: 'PAGE', name: 'Page 1', children: [], el: canvas, selection: [] };
  const pageProxy = {
    type: 'PAGE', name: 'Page 1',
    get children() { return page.children.map((c) => c.proxy); },
    get selection() { return page.selection; },
    set selection(v) { v.forEach((p) => { if (unwrap(p).removed) err('selecting a removed node'); }); page.selection = v; },
    appendChild(p) { append(page, unwrap(p)); }
  };

  /* ---------- Variables ---------- */

  function createVariable(name, collection, type) {
    if (!collection || typeof collection === 'string') err('pass the collection itself, not its id');
    if (type !== 'COLOR') err('mock lacks variables of type ' + type);
    if ([...variables.values()].some((o) => o.name === name && o.variableCollectionId === collection.id)) err('duplicate variable name ' + name);
    const v = {
      id: 'V:' + id++, name, variableCollectionId: collection.id, resolvedType: type, valuesByMode: { [collection.defaultModeId]: { r: 1, g: 1, b: 1, a: 1 } },
      setValueForMode(mode, value) { if (opt.frozenVariables && opt.frozenVariables.has(v.id)) err('changed existing variable ' + v.name); if (mode !== collection.defaultModeId) err('unknown mode'); v.valuesByMode[mode] = value; },
      remove() { if (opt.frozenVariables && opt.frozenVariables.has(v.id)) err('removed existing variable'); variables.delete(v.id); }
    };
    variables.set(v.id, v);
    return v;
  }
  function createVariableCollection(name) {
    const c = { id: 'C:' + id++, name, defaultModeId: 'M:' + id++, remove() { collections.delete(c.id); [...variables.values()].forEach((v) => { if (v.variableCollectionId === c.id) variables.delete(v.id); }); } };
    c.modes = [{ modeId: c.defaultModeId, name: 'Mode 1' }];
    collections.set(c.id, c);
    return c;
  }

  /* ---------- figma ---------- */

  const strict = (target, allowed, label) => new Proxy(target, {
    get(t, k) {
      if (typeof k === 'symbol' || k === 'then') return undefined;
      if (!(k in allowed)) err(`${label}.${k} does not exist`);
      return k in t ? t[k] : err(`mock lacks ${label}.${k}`);
    },
    set(_, k) { return err(`${label}.${String(k)} cannot be set`); }
  });
  const figma = strict({
    currentPage: pageProxy,
    createFrame: () => make('FRAME'), createComponent: () => make('COMPONENT'), createText: () => make('TEXT'), createRectangle: () => make('RECTANGLE'), createEllipse: () => make('ELLIPSE'),
    createNodeFromSvg(svg) {
      const n = unwrap(make('FRAME'));
      n.svg = true;
      n.el.innerHTML = svg;
      const root = n.el.firstChild;
      if (!root || root.tagName !== 'svg' || !root.getAttribute('width')) err('createNodeFromSvg needs an <svg> with a size');
      root.style.display = 'block';
      n.fixedW = +root.getAttribute('width'); n.fixedH = +root.getAttribute('height'); n.fills = [];
      const read = (c) => { const m = /^rgba?\(([^)]+)\)$/.exec(c); if (!m) return []; const p = m[1].split(',').map(Number); return [{ type: 'SOLID', color: { r: p[0] / 255, g: p[1] / 255, b: p[2] / 255 }, opacity: p.length > 3 ? p[3] : 1 }]; };
      const shapes = [...root.querySelectorAll('path,circle,ellipse,rect,line,polyline,polygon')].filter((e) => !e.closest('defs,clipPath,mask'));
      const styles = shapes.map((e) => { const c = getComputedStyle(e); return [read(c.stroke), read(c.fill)]; });
      shapes.forEach((e, i) => { const v = blank('VECTOR', e); v.fixedW = n.fixedW; v.fixedH = n.fixedH; v.strokes = styles[i][0]; v.fills = styles[i][1]; register(v); v.parent = n; n.children.push(v); });
      draw(n);
      return n.proxy;
    },
    combineAsVariants(nodes, parent) {
      if (!nodes.length) err('no variants');
      const kids = nodes.map(unwrap), keys = kids.map((k) => k.name.split(', ').map((p) => p.split('=')[0]).join());
      kids.forEach((k) => { if (k.type !== 'COMPONENT') err('only components can become variants'); if (!k.name.split(', ').every((p) => /^[^=]+=[^=]+$/.test(p))) err('variant names look like "Type=Primary": ' + k.name); });
      if (new Set(keys).size > 1) err('variants need the same properties: ' + [...new Set(keys)].join(' / '));
      if (new Set(kids.map((k) => k.name)).size !== kids.length) err('two variants have the same name');
      const set = unwrap(make('COMPONENT_SET'));
      append(parent === pageProxy ? page : unwrap(parent), set);
      kids.forEach((k) => append(set, k));
      return set.proxy;
    },
    async loadFontAsync(f) { if (opt.missing === f.family + ' ' + f.style) throw new Error('The font could not be loaded'); fontCss(f); fonts.add(f.family + '|' + f.style); },
    base64Decode: (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
    createImage(bytes) {
      if (!(bytes instanceof Uint8Array) || !['ffd8', '8950', '4749'].includes([bytes[0], bytes[1]].map((b) => b.toString(16).padStart(2, '0')).join(''))) err('not a PNG, JPG or GIF');
      const hash = 'image' + imageUrls.size;
      imageUrls.set(hash, URL.createObjectURL(new Blob([bytes])));
      return { hash };
    },
    notify(message, options) { log.notify.push({ message, error: !!(options && options.error) }); return { cancel() {} }; },
    closePlugin() { log.closed++; },
    viewport: { scrollAndZoomIntoView() {} },
    variables: strict({
      createVariable, createVariableCollection,
      getLocalVariablesAsync: async (type) => [...variables.values()].filter((v) => !type || v.resolvedType === type),
      getVariableByIdAsync: async (i) => variables.get(i) || null,
      getVariableCollectionByIdAsync: async (i) => collections.get(i) || null,
      setBoundVariableForPaint(p, field, v) { if (p.type !== 'SOLID' || field !== 'color' || !v || !variables.has(v.id)) err('only solid paints can be bound to a colour variable'); return Object.assign({}, p, { boundVariables: { color: { type: 'VARIABLE_ALIAS', id: v.id } } }); }
    }, PROPS.VariablesAPI, 'figma.variables')
  }, PROPS.PluginAPI, 'figma');

  return { figma, log, opt, page, all, variables, collections, imageUrls, createVariable, createVariableCollection };
};
