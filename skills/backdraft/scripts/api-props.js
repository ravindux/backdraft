// Lists which properties exist on each Figma node type, from Figma's official typings.
// The mock uses the list to reject anything that would throw in Figma.
const fs = require('fs'), path = require('path');
const NAMES = ['PluginAPI', 'VariablesAPI', 'FrameNode', 'ComponentNode', 'ComponentSetNode', 'InstanceNode', 'TextNode', 'RectangleNode', 'EllipseNode', 'VectorNode'];

exports.build = (deps) => {
  const ts = require(path.join(deps, 'node_modules', 'typescript'));
  const file = path.join(deps, 'node_modules', '@figma', 'plugin-typings', 'plugin-api.d.ts');
  const program = ts.createProgram([file], { types: [], lib: ['lib.es2017.d.ts'] });
  const checker = program.getTypeChecker();
  const out = {};
  const visit = (node) => {
    if (ts.isModuleBlock(node) || ts.isModuleDeclaration(node)) return ts.forEachChild(node, visit);
    if (!ts.isInterfaceDeclaration(node) || !NAMES.includes(node.name.text) || out[node.name.text]) return;
    const props = out[node.name.text] = {};
    for (const s of checker.getTypeAtLocation(node.name).getProperties()) {
      const d = s.declarations && s.declarations[0];
      const readonly = !!d && (ts.getCombinedModifierFlags(d) & ts.ModifierFlags.Readonly) !== 0;
      props[s.name] = d && ts.isMethodSignature(d) ? 'm' : readonly ? 'r' : 'w'; // method, read-only, writable
    }
  };
  ts.forEachChild(program.getSourceFile(file), visit);
  const missing = NAMES.filter((n) => !out[n]);
  if (missing.length) throw new Error('Not found in the Figma typings: ' + missing.join(', '));
  fs.writeFileSync(path.join(deps, 'props.json'), JSON.stringify(out));
};
