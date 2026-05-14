const fs = require('fs');
const html = fs.readFileSync('D:/object/first-cc/index.html', 'utf8');
const jsMatch = html.match(/<script>([\s\S]*?)<\/script>/);
const jsBody = jsMatch[1];

// ==================== Mock DOM ====================

class MockElement {
  constructor() {
    this.innerHTML = '';
    this.style = {};
    this._classList = [];
    this.classList = {
      _list: this._classList,
      add(x) { if (!this._list.includes(x)) this._list.push(x); },
      remove(x) { this._list = this._list.filter(i => i !== x); },
      contains(x) { return this._list.includes(x); },
    };
    this._listeners = {};
    this.children = [];
    this.value = '';
  }
  addEventListener(ev, fn, opts) { (this._listeners[ev] = this._listeners[ev] || []).push(fn); }
  getBoundingClientRect() { return { width: 1200, height: 800, left: 0, top: 0, right: 1200, bottom: 800 }; }
  appendChild(el) { this.children.push(el); return el; }
  contains(el) { return this.children.includes(el) || this === el; }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(c => c !== this); }
  getAttribute(k) { return (this._attrs || {})[k] || null; }
  setAttribute(k, v) { if (!this._attrs) this._attrs = {}; this._attrs[k] = v; }
  closest(sel) { return null; }
  querySelector(sel) { return new MockElement(); }
  focus() { return this; }
  select() { return this; }
}

const mockWrap = new MockElement();
const mockSvg = new MockElement();
const mockCtx = new MockElement();

const mockDoc = {
  getElementById(id) {
    if (id === 'canvas-wrap') return mockWrap;
    if (id === 'mindmap-svg') return mockSvg;
    if (id === 'context-menu') return mockCtx;
    return new MockElement();
  },
  createElement() { return new MockElement(); },
  createElementNS() { return new MockElement(); },
  addEventListener() {},
};

const mockWin = { addEventListener() {} };
const mockXMLSerializer = function() { this.serializeToString = () => '<svg></svg>'; };
const mockImg = function() { setTimeout(() => this.onload && this.onload(), 0); };
const mockBlob = function(data, opts) { return { data, type: opts.type }; };
const mockURL = { createObjectURL() { return 'blob:xxx'; }, revokeObjectURL() {} };

// ==================== Execute JS in shared scope ====================

// Build a wrapper that returns MindMap constructor
const wrappedCode = `
return (function() {
  ${jsBody}
  return MindMap;
})();
`;

const MindMapClass = new Function(
  'document', 'window', 'XMLSerializer', 'Image', 'Blob', 'URL', 'HTMLTextAreaElement',
  wrappedCode
)(
  mockDoc, mockWin, mockXMLSerializer, mockImg, mockBlob, mockURL, MockElement
);

const mm = new MindMapClass();
let pass = 0, fail = 0;

function check(name, cond) {
  if (cond) { pass++; console.log('  PASS:', name); }
  else { fail++; console.log('  FAIL:', name); }
}

// ==================== TESTS ====================

console.log('\n=== Core Data ===');
check('Root text is "中心主题"', mm.root.text === '中心主题');
check('Root has no children', mm.root.children.length === 0);

// Add 4 children to root (must deselect between calls, otherwise
// addChild adds to the selected node = nested, not siblings)
mm.clearSelection(); mm.addChild();  // child 0
mm.clearSelection(); mm.addChild();  // child 1
mm.clearSelection(); mm.addChild();  // child 2
mm.clearSelection(); mm.addChild();  // child 3
check('4 children added to root', mm.root.children.length === 4);

// Layout L/R alternation
mm.render();
const sides = mm.root.children.map(c => c._x > 0 ? 'R' : 'L');
check('Alternating R,L,R,L', sides.join('') === 'RLRL');

// Root at origin
check('Root at (0,0)', mm.root._x === 0 && mm.root._y === 0);

// Child at correct distance
check('All children at x=+-280', mm.root.children.every(c => Math.abs(c._x) === 280));

// Deep nesting
mm.selectNode(mm.root.children[0].id);
mm.addChild();
const gc = mm.root.children[0].children[0];
check('Grandchild created', gc !== undefined && gc.text === '新节点');

// Grandchild deeper
const parent = mm.root.children[0];
check('Grandchild x > parent x', Math.abs(gc._x) > Math.abs(parent._x));

// Find node
check('findNode works', mm.findNode(gc.id) !== null);

// findParentAndIndex
const pni = mm.findParentAndIndex(gc.id);
check('findParentAndIndex correct', pni && pni.parent.id === parent.id && pni.index === 0);

// Toggle collapse
mm.selectNode(parent.id);
mm.toggleCollapse();
check('Node collapsed', parent.collapsed === true);
mm.toggleCollapse();
check('Node uncollapsed', parent.collapsed === false);

// Undo/Redo
mm.selectNode(mm.root.children[0].id);
mm.addChild();
const gcCountAfter = mm.root.children[0].children.length;
mm.undo();
check('Undo removes grandchild', mm.root.children[0].children.length === gcCountAfter - 1);
mm.redo();
check('Redo restores grandchild', mm.root.children[0].children.length === gcCountAfter);

// Delete
mm.selectNode(parent.id);
const count = mm.root.children.length;
mm.deleteNode();
check('Delete removes child', mm.root.children.length === count - 1);

// Root protection
mm.selectNode(mm.root.id);
mm.deleteNode();
check('Root cannot be deleted', mm.root.id !== null);

// Serialization
const cleaned = mm.rootToSave(mm.root);
const restored = mm.restoreNode(JSON.parse(JSON.stringify(cleaned)));
check('Save/load preserves text', restored.text === mm.root.text);
check('Save/load preserves child count', restored.children.length === mm.root.children.length);

// Zoom limits
mm.setScale(5);
check('Zoom clamped to 3', mm.scale === 3);
mm.setScale(0.01);
check('Zoom clamped to 0.1', mm.scale === 0.1);
mm.setScale(1);

// Undo stack cap
for (let i = 0; i < 110; i++) mm.saveState();
check('Undo stack capped at 100', mm.undoStack.length === 100);

// EscapeXml
check('escapeXml escapes &', mm.escapeXml('&') === '&amp;');
check('escapeXml escapes <', mm.escapeXml('<') === '&lt;');

console.log('\n=== Edge Cases ===');

// Empty undo
const t2 = new MindMapClass();
t2.undo(); // should not crash
check('Undo on fresh state no crash', true);

// Empty tree render
t2.root.children = [];
t2.render();
check('Empty tree renders no crash', true);

// 20 children layout
const t3 = new MindMapClass();
for (let i = 0; i < 20; i++) {
  t3.root.children.push({ id: 'n' + i, text: 'C' + i, children: [], collapsed: false, color: null, _x: 0, _y: 0, _w: 120, _h: 36 });
}
t3.render();
const allValid = t3.root.children.every(c => !isNaN(c._x) && !isNaN(c._y) && isFinite(c._x));
check('20 children have valid coords', allValid);

// No overlap within same side
const leftYs = t3.root.children.filter(c => c._x < 0).map(c => c._y).sort((a,b)=>a-b);
const rightYs = t3.root.children.filter(c => c._x > 0).map(c => c._y).sort((a,b)=>a-b);
let noOverlap = true;
for (let i = 1; i < leftYs.length; i++) {
  if (leftYs[i] - leftYs[i-1] < 30) noOverlap = false;
}
for (let i = 1; i < rightYs.length; i++) {
  if (rightYs[i] - rightYs[i-1] < 30) noOverlap = false;
}
check('No overlap within same side', noOverlap);

// Add sibling
const t4 = new MindMapClass();
t4.addChild();
t4.selectNode(t4.root.children[0].id);
t4.addSibling();
t4.render();
check('Sibling added', t4.root.children.length === 2);

// Collapsed layout - children still have coords
mm.selectNode(mm.root.children.length > 0 ? mm.root.children[0].id : null);
if (mm.selectedId) {
  const n = mm.findNode(mm.selectedId);
  if (n.children.length > 0) {
    n.collapsed = true;
    mm.render();
    check('Collapsed node children have coords', n.children.every(c => !isNaN(c._x)));
  }
}

// Editor lifecycle
mm.startEdit(mm.root);
check('Editor created', mm.editor !== null);
mm.removeEditor();
check('Editor removed', mm.editor === null);

console.log('\n=== SUMMARY: ' + pass + ' passed, ' + fail + ' failed ===');
if (fail > 0) process.exit(1);
