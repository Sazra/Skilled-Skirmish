// Scope analysis with the acorn that ships inside Node: every identifier that is read or written but declared nowhere.
const { readdirSync, readFileSync, statSync } = require('node:fs');
const { join } = require('node:path');
const acorn = require('internal/deps/acorn/acorn/dist/acorn');

const root = process.argv[2];
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (name.endsWith('.mjs')) files.push(path);
  }
})(root);

const isNode = value => value && typeof value.type === 'string';
const children = node => Object.entries(node).filter(([key]) => key !== 'loc').flatMap(([, value]) => (Array.isArray(value) ? value.filter(isNode) : isNode(value) ? [value] : []));

function patternNames(pattern, out) {
  if (!pattern) return;
  if (pattern.type === 'Identifier') out.push(pattern.name);
  else if (pattern.type === 'ObjectPattern') pattern.properties.forEach(p => patternNames(p.type === 'RestElement' ? p.argument : p.value, out));
  else if (pattern.type === 'ArrayPattern') pattern.elements.forEach(e => patternNames(e, out));
  else if (pattern.type === 'RestElement') patternNames(pattern.argument, out);
  else if (pattern.type === 'AssignmentPattern') patternNames(pattern.left, out);
}

const isFunction = node => /Function/.test(node.type);

/** Names declared directly in the scope of `node` (var is hoisted to functions, which is all that matters here). */
function declared(node) {
  const names = [];
  if (isFunction(node)) {
    node.params.forEach(p => patternNames(p, names));
    if (node.id) names.push(node.id.name);
    names.push('arguments');
  }
  if (node.type === 'CatchClause') patternNames(node.param, names);
  if ((node.type === 'ClassExpression' || node.type === 'ClassDeclaration') && node.id) names.push(node.id.name);
  (function scan(current, top) {
    for (const child of children(current)) {
      if (child.type === 'VariableDeclaration') {
        const blockOk = child.kind === 'var' ? true : top;
        if (blockOk) child.declarations.forEach(d => patternNames(d.id, names));
      }
      if ((child.type === 'FunctionDeclaration' || child.type === 'ClassDeclaration') && child.id) names.push(child.id.name);
      if (child.type === 'ImportDeclaration') child.specifiers.forEach(s => names.push(s.local.name));
      if (isFunction(child)) continue;
      const transparent = ['ExportNamedDeclaration', 'ExportDefaultDeclaration'].includes(child.type);
      const forHead = ['ForStatement', 'ForOfStatement', 'ForInStatement', 'BlockStatement', 'SwitchStatement'].includes(child.type);
      scan(child, top && (transparent || !forHead));
    }
  })(node, true);
  return names;
}

const opensScope = node => isFunction(node) || ['Program', 'BlockStatement', 'CatchClause', 'ForStatement', 'ForOfStatement', 'ForInStatement', 'SwitchStatement', 'ClassExpression', 'StaticBlock'].includes(node.type);

const globals = new Set(Object.getOwnPropertyNames(globalThis));
['game', 'ui', 'canvas', 'CONFIG', 'CONST', 'foundry', 'Hooks', 'Roll', 'ChatMessage', 'Actor', 'Item', 'ActiveEffect', 'Combat', 'Combatant', 'Folder', 'Scene', 'TokenDocument', 'Macro', 'Dialog', 'document', 'window', 'fromUuid', 'fromUuidSync', 'Handlebars', 'CONFIG', 'PIXI', 'DOMParser', 'HTMLElement', 'MouseEvent', 'Event', 'CustomEvent', 'FormData', 'CSS', 'Node', 'Element', 'getComputedStyle', 'requestAnimationFrame', 'TextEditor', 'loadTemplates', 'renderTemplate', 'duplicate', 'mergeObject', 'Application', 'FormApplication', 'ItemSheet', 'ActorSheet', 'Items', 'Actors', 'Roll', 'Die', 'jQuery', '$', 'MeasuredTemplate', 'Token', 'Tile', 'Wall', 'Ray', 'AudioHelper', 'SimpleCalendar', 'FilePicker', 'KeyboardManager', 'DragDrop', 'Tabs', 'ContextMenu', 'SortingHelpers', 'HTMLInputElement', 'HTMLSelectElement', 'HTMLTextAreaElement', 'CompendiumCollection', 'ActorDelta', 'RollTable', 'JournalEntry', 'User', 'Setting', 'localStorage', 'MutationObserver'].forEach(n => globals.add(n));

let found = 0;
for (const file of files) {
  const ast = acorn.parse(readFileSync(file, 'utf8'), { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  const seen = new Set();
  (function visit(node, scopes, parent, key) {
    if (opensScope(node)) scopes = [...scopes, new Set(declared(node))];
    if (node.type === 'Identifier') {
      const notReference = (parent.type === 'MemberExpression' && key === 'property' && !parent.computed)
        || (['Property', 'MethodDefinition', 'PropertyDefinition'].includes(parent.type) && key === 'key' && !parent.computed && !parent.shorthand)
        || ['ImportSpecifier', 'ImportDefaultSpecifier', 'ImportNamespaceSpecifier', 'ExportSpecifier', 'LabeledStatement', 'BreakStatement', 'ContinueStatement', 'MetaProperty'].includes(parent.type);
      if (!notReference && !globals.has(node.name) && !scopes.some(s => s.has(node.name)) && !seen.has(node.name)) {
        seen.add(node.name);
        found++;
        console.log(`${file.slice(root.length + 1)}:${node.loc.start.line} ${node.name}`);
      }
      return;
    }
    for (const [childKey, value] of Object.entries(node)) {
      if (childKey === 'loc') continue;
      for (const child of Array.isArray(value) ? value : [value]) if (isNode(child)) visit(child, scopes, node, childKey);
    }
  })(ast, [], { type: 'None' }, '');
}
console.log(`${files.length} files, ${found} undeclared`);
