// Backdraft Reader: saves the selected frames as one file that Claude can read. It never changes the document.
// Keep the syntax to ES2017: Figma's sandbox rejects some newer syntax.

const FORMAT = 1; // read.js checks this number
const FRAMES = ['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE', 'SECTION', 'GROUP'];
const GROUPS = ['FRAME', 'COMPONENT', 'INSTANCE', 'GROUP'];
const DRAWN = ['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON'];
const PLAIN = ['LINE', 'ELLIPSE', 'RECTANGLE'];

let busy = false;

function reason(e) { return e && e.message ? e.message : String(e); }
function usable() { return figma.currentPage.selection.filter(function (n) { return FRAMES.indexOf(n.type) >= 0; }); }
function tellSelection() {
  if (!busy) figma.ui.postMessage({ type: 'selection', names: usable().map(function (n) { return n.name; }) });
}

function shown(list) { return Array.isArray(list) && list.some(function (p) { return p.visible !== false; }); }
function hasPhoto(node) {
  return Array.isArray(node.fills) && node.fills.some(function (p) { return p.type === 'IMAGE' || p.type === 'VIDEO'; });
}

// True when the layer holds nothing but simple shapes.
function onlyShapes(node) {
  if (DRAWN.indexOf(node.type) >= 0 || PLAIN.indexOf(node.type) >= 0) return !hasPhoto(node);
  return GROUPS.indexOf(node.type) >= 0 && !hasPhoto(node) && node.children.length > 0 && node.children.every(onlyShapes);
}
function hasDrawing(node) {
  return DRAWN.indexOf(node.type) >= 0 || ('children' in node && node.children.some(hasDrawing));
}
// A background or a row of several icons is layout, so the icons inside are saved one by one.
function isIcon(node) {
  if (!onlyShapes(node) || !hasDrawing(node)) return false;
  if (GROUPS.indexOf(node.type) < 0) return true;
  if (shown(node.fills) || shown(node.strokes)) return false;
  return !(node.layoutMode && node.layoutMode !== 'NONE' && node.children.length > 1);
}
function findIcons(node, found) {
  if (node.visible === false) return;
  if (isIcon(node)) { found.push(node); return; }
  if ('children' in node && node.type !== 'BOOLEAN_OPERATION') node.children.forEach(function (c) { findIcons(c, found); });
}

// Collects image references and variable ids from the exported layer tree.
function collect(value, imageRefs, variableIds) {
  if (!value || typeof value !== 'object') return;
  if (value.visible === false) return;
  if (typeof value.imageRef === 'string') imageRefs.add(value.imageRef);
  if (value.type === 'VARIABLE_ALIAS' && typeof value.id === 'string') variableIds.add(value.id);
  Object.keys(value).forEach(function (k) { collect(value[k], imageRefs, variableIds); });
}

async function readVariable(id) {
  const variable = await figma.variables.getVariableByIdAsync(id);
  if (!variable) throw new Error('not found');
  const collection = await figma.variables.getVariableCollectionByIdAsync(variable.variableCollectionId);
  if (!collection) throw new Error('its collection was not found');
  const modes = [];
  for (const mode of collection.modes) {
    let value = variable.valuesByMode[mode.modeId];
    let alias = null;
    for (let i = 0; value && value.type === 'VARIABLE_ALIAS' && i < 10; i++) {
      const next = await figma.variables.getVariableByIdAsync(value.id);
      if (!next) { value = null; break; }
      if (!alias) alias = next.name;
      const home = await figma.variables.getVariableCollectionByIdAsync(next.variableCollectionId);
      value = next.valuesByMode[mode.modeId];
      if (value === undefined && home) {
        // Another collection has its own modes: prefer the one with the same name.
        const same = home.modes.filter(function (m) { return m.name === mode.name; })[0];
        value = next.valuesByMode[same ? same.modeId : home.defaultModeId];
      }
    }
    modes.push({ name: mode.name, value: value === undefined ? null : value, alias: alias, isDefault: mode.modeId === collection.defaultModeId });
  }
  return { name: variable.name, collection: collection.name, type: variable.resolvedType, codeSyntax: variable.codeSyntax, modes: modes };
}

async function readFrames(nodes) {
  const warnings = [];
  const imageRefs = new Set();
  const variableIds = new Set();
  const out = { format: FORMAT, page: figma.currentPage.name, frames: [], icons: {}, images: {}, variables: {}, warnings: warnings };
  const progress = function (text) { figma.ui.postMessage({ type: 'progress', text: text }); };

  for (const node of nodes) {
    progress('Reading ' + node.name);
    const tree = await node.exportAsync({ format: 'JSON_REST_V1' });
    collect(tree, imageRefs, variableIds);
    const frame = { name: node.name, tree: tree, picture: null };
    try {
      frame.picture = figma.base64Encode(await node.exportAsync({ format: 'PNG', useAbsoluteBounds: true, colorProfile: 'SRGB' }));
    } catch (e) { warnings.push('No picture of ' + node.name + ': ' + reason(e)); }
    out.frames.push(frame);

    const icons = [];
    findIcons(node, icons);
    for (let i = 0; i < icons.length; i++) {
      if (i % 20 === 0) progress('Icons in ' + node.name + ': ' + i + ' of ' + icons.length);
      try {
        out.icons[icons[i].id] = { name: icons[i].name, svg: await icons[i].exportAsync({ format: 'SVG_STRING' }) };
      } catch (e) { warnings.push('Icon ' + icons[i].name + ' could not be saved: ' + reason(e)); }
    }
  }

  progress('Reading images and variables');
  for (const ref of Array.from(imageRefs)) {
    try {
      const image = figma.getImageByHash(ref);
      if (!image) throw new Error('not found');
      out.images[ref] = figma.base64Encode(await image.getBytesAsync());
    } catch (e) { warnings.push('Image ' + ref + ' could not be saved: ' + reason(e)); }
  }
  for (const id of Array.from(variableIds)) {
    try { out.variables[id] = await readVariable(id); } catch (e) { warnings.push('Variable ' + id + ' could not be read: ' + reason(e)); }
  }
  return out;
}

figma.skipInvisibleInstanceChildren = true;
figma.showUI(__html__, { width: 320, height: 300, themeColors: true });

figma.ui.onmessage = async function (message) {
  if (message.type === 'ready') { tellSelection(); return; }
  if (message.type !== 'read' || busy) return;
  const nodes = usable();
  if (!nodes.length) { tellSelection(); return; }
  busy = true;
  try {
    const out = await readFrames(nodes);
    figma.ui.postMessage({ type: 'done', name: nodes[0].name, count: nodes.length, warnings: out.warnings, json: JSON.stringify(out) });
  } catch (e) {
    console.error(e);
    figma.ui.postMessage({ type: 'failed', text: reason(e) });
  }
  busy = false;
};
figma.on('selectionchange', tellSelection);
