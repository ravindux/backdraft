/* ---------- Shared base (Backdraft). The page itself is built further down, in buildBoards(). ---------- */
// CSS borders take up space. Strokes are kept out of the layout here, so paddings must include the border ("1 + 11").
// Keep the syntax to ES2017: Figma's sandbox rejects some newer syntax.

const RUN_KEY = 'backdraft-run';
const created = [];      // every node of this run, so a failed run can be removed again
const createdVars = [];  // same for variables and their collection
const vars = {};
const images = {};       // name -> { hash, width, height }
const parts = {};        // component variants: parts[set name][variant name]

function track(node) { created.push(node); return node; }

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { r: (n >> 16) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}

function known(map, key, what) {
  if (map[key] === undefined) throw new Error('Unknown ' + what + ': ' + key);
  return map[key];
}

// A solid paint bound to the colour variable of that name.
function paint(token, opacity) {
  const base = { type: 'SOLID', color: rgb(known(CONFIG.colours, token, 'colour')), opacity: opacity === undefined ? 1 : opacity };
  return figma.variables.setBoundVariableForPaint(base, 'color', vars[token]);
}

// w and h: a number, 'FILL' or 'HUG'. The node must already be in its parent.
// resize() turns hugging off, so it has to come first.
function size(node, w, h) {
  if (typeof w === 'number' || typeof h === 'number') {
    // An empty hugging frame can report a size of 0, which resize() rejects.
    node.resize(typeof w === 'number' ? w : Math.max(1, node.width), typeof h === 'number' ? h : Math.max(1, node.height));
  }
  node.layoutSizingHorizontal = typeof w === 'number' ? 'FIXED' : w;
  node.layoutSizingVertical = typeof h === 'number' ? 'FIXED' : h;
}

function setRadius(node, radius) {
  if (typeof radius === 'number') { node.cornerRadius = radius; return; }
  node.topLeftRadius = radius[0];
  node.topRightRadius = radius[1];
  node.bottomRightRadius = radius[2];
  node.bottomLeftRadius = radius[3];
}

// Options: dir, w, h, pad [top, right, bottom, left], gap, wrap + rowGap, fill (colour name), fillOpacity,
// main MIN|CENTER|MAX|SPACE_BETWEEN, cross MIN|CENTER|MAX|BASELINE, radius (number or 4 numbers),
// border [colour, top, right, bottom, left, opacity], shadow [{ x, y, blur, spread, color (hex), opacity }]
function setUp(node, name, o) {
  node.name = name;
  node.fills = o.fill ? [paint(o.fill, o.fillOpacity)] : [];
  node.clipsContent = false;
  node.layoutMode = o.dir || 'VERTICAL';
  node.strokesIncludedInLayout = false; // otherwise the border is added to a padding that already includes it
  const pad = o.pad || [0, 0, 0, 0];
  node.paddingTop = pad[0];
  node.paddingRight = pad[1];
  node.paddingBottom = pad[2];
  node.paddingLeft = pad[3];
  node.itemSpacing = o.gap || 0;
  node.primaryAxisAlignItems = o.main || 'MIN';
  node.counterAxisAlignItems = o.cross || 'MIN';
  if (o.wrap) {
    node.layoutWrap = 'WRAP';
    node.counterAxisSpacing = o.rowGap || 0;
  }
  if (o.radius) setRadius(node, o.radius);
  if (o.border) {
    node.strokes = [paint(o.border[0], o.border[5])];
    node.strokeAlign = 'INSIDE';
    node.strokeTopWeight = o.border[1];
    node.strokeRightWeight = o.border[2];
    node.strokeBottomWeight = o.border[3];
    node.strokeLeftWeight = o.border[4];
  }
  if (o.shadow) {
    node.effects = o.shadow.map(function (s) {
      const c = rgb(s.color);
      return { type: 'DROP_SHADOW', visible: true, blendMode: 'NORMAL', color: { r: c.r, g: c.g, b: c.b, a: s.opacity }, offset: { x: s.x, y: s.y }, radius: s.blur, spread: s.spread || 0 };
    });
  }
}

// Auto layout frame inside a parent. Fills the width and hugs the height unless told otherwise.
function frame(parent, name, o) {
  const f = track(figma.createFrame());
  setUp(f, name, o);
  parent.appendChild(f);
  size(f, o.w || 'FILL', o.h || 'HUG');
  return f;
}

// A frame directly on the page. placeBoards() moves it to its final position.
function board(name, w, h, o) {
  const f = track(figma.createFrame());
  setUp(f, name, o);
  f.clipsContent = true;
  size(f, w, h);
  return f;
}

// A frame without auto layout, for things like a slider or a chart. Children are positioned with x and y.
function canvasFrame(parent, name, w, h) {
  const f = track(figma.createFrame());
  f.name = name;
  f.fills = [];
  f.clipsContent = false;
  parent.appendChild(f);
  size(f, w, h);
  return f;
}

// Absolutely positioned layer inside an auto layout frame.
function pin(node, x, y, horizontal, vertical) {
  node.layoutPositioning = 'ABSOLUTE';
  node.x = x;
  node.y = y;
  node.constraints = { horizontal: horizontal || 'MIN', vertical: vertical || 'MIN' };
}

// kind: 'RECTANGLE' or 'ELLIPSE'. fills: an array of paints.
function shape(parent, name, kind, w, h, fills) {
  const s = track(kind === 'ELLIPSE' ? figma.createEllipse() : figma.createRectangle());
  s.name = name;
  parent.appendChild(s);
  s.resize(w, h);
  s.fills = fills;
  return s;
}

/* ---------- Text ---------- */

// font: { family, style }; size and line in px; spacing in percent of the font size (CSS -.04em is -4)
function style(font, fontSize, line, spacing) {
  return { font: font, size: fontSize, line: line, spacing: spacing || 0 };
}

// Options: w ('FILL' by default, 'HUG' or a number), align LEFT|CENTER|RIGHT, opacity, upper, underline,
// runs: [[words, { font, colour, opacity, underline }]] for differently styled words within the text
function text(parent, name, characters, st, token, o) {
  o = o || {};
  const t = track(figma.createText());
  t.fontName = st.font;
  t.fontSize = st.size;
  t.lineHeight = { value: st.line, unit: 'PIXELS' };
  if (st.spacing) t.letterSpacing = { value: st.spacing, unit: 'PERCENT' };
  t.characters = characters;
  t.name = name;
  t.fills = [paint(token, o.opacity)];
  if (o.align) t.textAlignHorizontal = o.align;
  if (o.upper) t.textCase = 'UPPER';
  if (o.underline) t.textDecoration = 'UNDERLINE';
  (o.runs || []).forEach(function (run) {
    const start = characters.indexOf(run[0]);
    if (start < 0) throw new Error('"' + run[0] + '" is not part of "' + characters + '"');
    const end = start + run[0].length;
    if (run[1].font) t.setRangeFontName(start, end, run[1].font);
    if (run[1].colour) t.setRangeFills(start, end, [paint(run[1].colour, run[1].opacity)]);
    if (run[1].underline) t.setRangeTextDecoration(start, end, 'UNDERLINE');
  });
  parent.appendChild(t);
  const w = o.w || 'FILL';
  if (w === 'HUG') {
    t.textAutoResize = 'WIDTH_AND_HEIGHT';
  } else {
    if (typeof w === 'number') t.resize(w, t.height);
    t.textAutoResize = 'HEIGHT'; // after resize(), which can switch auto height off
    t.layoutSizingHorizontal = typeof w === 'number' ? 'FIXED' : 'FILL';
  }
  return t;
}

/* ---------- Icons and images ---------- */

// svg: the full <svg> markup, with a viewBox. Its strokes and fills are recoloured with a colour variable.
function icon(parent, name, svg, px, token, opacity) {
  const box = /viewBox="([^"]+)"/.exec(svg);
  if (!box) throw new Error('Icon ' + name + ' needs a viewBox');
  const root = /<svg[^>]*>/.exec(svg)[0]
    .replace(/\s(width|height|class|style|aria-hidden|role|xmlns)="[^"]*"/g, '')
    .replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg" width="' + px + '" height="' + px + '"');
  const f = track(figma.createNodeFromSvg(svg.replace(/<svg[^>]*>/, root).replace(/currentColor/g, '#000000')));
  f.name = 'Icon / ' + name;
  f.clipsContent = false;
  f.fills = [];
  f.findAll(function (n) { return n.type !== 'FRAME' && n.type !== 'GROUP'; }).forEach(function (n) {
    n.name = name;
    if (n.strokes.length) n.strokes = [paint(token, opacity)];
    if (n.fills.length) n.fills = [paint(token, opacity)];
  });
  parent.appendChild(f);
  return f;
}

// Image paint like CSS object-fit: cover. x and y are object-position as 0 to 1.
function photo(name, width, height, x, y) {
  const image = known(images, name, 'image');
  const scale = Math.max(width / image.width, height / image.height);
  const w = width / (image.width * scale);
  const h = height / (image.height * scale);
  return {
    type: 'IMAGE', scaleMode: 'CROP', imageHash: image.hash,
    imageTransform: [[w, 0, (1 - w) * (x === undefined ? 0.5 : x)], [0, h, (1 - h) * (y === undefined ? 0.5 : y)]]
  };
}

// Straight gradient. to: 'top', 'bottom', 'left' or 'right'. stops: [[position 0 to 1, hex, opacity]].
// Gradient stops keep fixed colours; they are not bound to variables.
function gradient(to, stops) {
  const transforms = {
    top: [[0, -1, 1], [1, 0, 0]],
    bottom: [[0, 1, 0], [-1, 0, 1]],
    left: [[-1, 0, 1], [0, -1, 1]],
    right: [[1, 0, 0], [0, 1, 0]]
  };
  return {
    type: 'GRADIENT_LINEAR',
    gradientTransform: known(transforms, to, 'gradient direction'),
    gradientStops: stops.map(function (s) {
      const c = rgb(s[1]);
      return { position: s[0], color: { r: c.r, g: c.g, b: c.b, a: s[2] === undefined ? 1 : s[2] } };
    })
  };
}

/* ---------- Components ---------- */

// Hugs its content unless w and h are given. Name variants "Property=Value, Other=Value".
function component(name, o) {
  const c = track(figma.createComponent());
  setUp(c, name, o);
  size(c, o.w || 'HUG', o.h || 'HUG');
  return c;
}

// Every combination of the variant properties has to exist.
function combine(sheet, name, variants) {
  const set = track(figma.combineAsVariants(variants, sheet));
  set.name = name;
  set.fills = [];
  set.layoutMode = 'VERTICAL';
  set.strokesIncludedInLayout = false;
  set.itemSpacing = 24;
  set.paddingTop = set.paddingRight = set.paddingBottom = set.paddingLeft = 24;
  set.layoutSizingHorizontal = 'HUG';
  set.layoutSizingVertical = 'HUG';
  parts[name] = {};
  variants.forEach(function (v) { parts[name][v.name] = v; });
}

// Makes a text layer editable as a component property. Call it before combine().
function linkText(comp, property, node) {
  const key = comp.addComponentProperty(property, 'TEXT', node.characters);
  node.componentPropertyReferences = { characters: key };
}

// w: 'FILL', a number, or null to keep the component's own width. properties: { Label: 'Send' }
function instance(parent, set, variant, name, w, properties) {
  const i = track(known(known(parts, set, 'component'), variant, 'variant of ' + set).createInstance());
  i.name = name;
  parent.appendChild(i);
  if (typeof w === 'number') i.resize(w, i.height);
  if (w) i.layoutSizingHorizontal = typeof w === 'number' ? 'FIXED' : w;
  const wanted = {};
  Object.keys(i.componentProperties).forEach(function (key) {
    const plain = key.split('#')[0];
    if (properties && properties[plain] !== undefined) wanted[key] = properties[plain];
  });
  if (Object.keys(wanted).length !== Object.keys(properties || {}).length) throw new Error('Unknown property on ' + set + ': ' + Object.keys(properties).join(', '));
  if (Object.keys(wanted).length) i.setProperties(wanted);
  return i;
}

/* ---------- Fonts and colours ---------- */

async function loadFonts() {
  const missing = [];
  for (const font of CONFIG.fonts) {
    try { await figma.loadFontAsync(font); } catch (e) { missing.push(font.family + ' ' + font.style); }
  }
  if (missing.length) {
    throw new Error('Missing font: ' + missing.join(', ') + '. Install it, restart Figma and run the plugin again. Nothing was added.');
  }
}

async function resolvedColour(variable) {
  let v = variable;
  for (let i = 0; v && i < 10; i++) {
    const collection = await figma.variables.getVariableCollectionByIdAsync(v.variableCollectionId);
    if (!collection) return null;
    const value = v.valuesByMode[collection.defaultModeId];
    if (value && value.type === 'VARIABLE_ALIAS') { v = await figma.variables.getVariableByIdAsync(value.id); continue; }
    return value;
  }
  return null;
}

function sameColour(value, hex) {
  const c = rgb(hex);
  return !!value && (value.a === undefined || value.a > 0.998) &&
    ['r', 'g', 'b'].every(function (k) { return Math.abs(value[k] - c[k]) < 0.003; });
}

// "Navy 80", "color/navy-80" and "Colors/Navy/80" all match the colour "navy-80".
function nameMatches(name, token) {
  const plain = function (s) { return s.toLowerCase().replace(/[^a-z0-9]/g, ''); };
  const segments = name.split('/');
  return segments.some(function (_, i) { return plain(segments.slice(i).join('')) === plain(token); });
}

// Reuses a local variable when name and colour match. Same name but another colour: the variable is left
// alone and a separate one is made, because the prototype's colour wins. Returns the names this applies to.
async function prepareColours() {
  const local = await figma.variables.getLocalVariablesAsync('COLOR');
  const conflicts = [];
  let collection = null;
  for (const token of Object.keys(CONFIG.colours)) {
    const own = token + ' prototype';
    const named = local.filter(function (v) { return nameMatches(v.name, token) || nameMatches(v.name, own); });
    for (const v of named) {
      if (!vars[token] && sameColour(await resolvedColour(v), CONFIG.colours[token])) vars[token] = v;
    }
    if (vars[token]) continue;
    if (named.length) conflicts.push(named[0].name);
    if (!collection) {
      collection = figma.variables.createVariableCollection(CONFIG.name + ' prototype');
      createdVars.push(collection);
    }
    const variable = figma.variables.createVariable(named.length ? own : token, collection, 'COLOR');
    createdVars.unshift(variable);
    const c = rgb(CONFIG.colours[token]);
    variable.setValueForMode(collection.defaultModeId, { r: c.r, g: c.g, b: c.b, a: 1 });
    vars[token] = variable;
  }
  return conflicts;
}

/* ---------- Running ---------- */

// Looks at what is already on the page. Must run before anything is created.
function findSpace() {
  const space = { left: 0, top: 0, run: 1 };
  figma.currentPage.children.forEach(function (node, i) {
    const box = node.absoluteBoundingBox || node;
    space.left = i ? Math.max(space.left, box.x + box.width) : box.x + box.width;
    space.top = i ? Math.min(space.top, box.y) : box.y;
    space.run = Math.max(space.run, (Number(node.getPluginData(RUN_KEY)) || 0) + 1);
  });
  if (figma.currentPage.children.length) space.left = Math.ceil(space.left) + 200;
  return space;
}

// columns: [column, ...]; a column is [item, ...] from top to bottom; an item is a board or a row of boards.
function placeBoards(columns, space) {
  const placed = [];
  let x = space.left;
  columns.forEach(function (column) {
    let y = space.top;
    let right = x;
    column.forEach(function (item) {
      const row = Array.isArray(item) ? item : [item];
      let rowX = x;
      let height = 0;
      row.forEach(function (node) {
        node.x = rowX;
        node.y = y;
        node.setPluginData(RUN_KEY, String(space.run));
        placed.push(node);
        right = Math.max(right, rowX + node.width);
        height = Math.max(height, node.height);
        rowX += node.width + 40;
      });
      y += height + 120;
    });
    x = right + 120;
  });
  return placed;
}

// Compares section heights with Chrome. A difference usually means a line wraps differently in Figma.
function compareHeights(boards) {
  const notes = [];
  boards.forEach(function (node) {
    const expected = CONFIG.expected[node.name] || {};
    Object.keys(expected).forEach(function (name) {
      const section = node.findOne(function (n) { return n.name === name && n.type === 'FRAME'; });
      if (!section) { notes.push(node.name + ' ' + name + ' is missing'); return; }
      const difference = section.height - expected[name];
      if (Math.abs(difference) > 1) notes.push(node.name + ' ' + name + ' ' + (difference > 0 ? '+' : '') + Math.round(difference) + ' px');
    });
  });
  return notes;
}

async function build() {
  await loadFonts();
  const space = findSpace();
  const conflicts = await prepareColours();
  Object.keys(IMAGES).forEach(function (name) {
    const i = IMAGES[name];
    images[name] = { hash: figma.createImage(figma.base64Decode(i.data)).hash, width: i.width, height: i.height };
  });

  const boards = placeBoards(buildBoards(), space);
  const heights = compareHeights(boards);
  const suffix = space.run > 1 ? ' (' + space.run + ')' : '';
  boards.forEach(function (node) { node.name = node.name + suffix; });
  figma.currentPage.selection = boards;
  figma.viewport.scrollAndZoomIntoView(boards);

  const notes = ['Added ' + boards.length + ' frames' + suffix + '.'];
  if (heights.length) notes.push('Heights differ from Chrome, check line breaks: ' + heights.join(', ') + '.');
  if (conflicts.length) notes.push('Left unchanged because their colour differs from the prototype: ' + conflicts.join(', ') + '.');
  return notes.join(' ');
}

function undoRun() {
  created.forEach(function (node) { if (!node.removed) node.remove(); });
  createdVars.forEach(function (v) { v.remove(); });
}

async function main() {
  try {
    const message = await build();
    console.log(message);
    figma.notify(message, { timeout: 15000 });
  } catch (error) {
    console.error(error);
    let removed = true;
    try { undoRun(); } catch (e) { removed = false; console.error(e); }
    const reason = error && error.message ? error.message : String(error);
    figma.notify(reason + (removed ? '' : ' Some new layers could not be removed; use Undo.'), { error: true, timeout: 20000 });
  }
  figma.closePlugin();
}
