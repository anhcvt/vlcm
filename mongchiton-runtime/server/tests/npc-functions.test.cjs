const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const table = require('../data/npc-functions.json');
const SCENES = path.join(__dirname, '../../resolved-data/scene');
// The client's own NPC function ids (chunk-E7EFUOWM depot `a`; chunk-XO7GRDPU `N`).
const CLIENT_FUNCTIONS = new Set([5, 6, 8, 19, 23]);

test('every NPC function row names a captured NPC and a client function id', () => {
  const npcs = new Map();
  for (const f of fs.readdirSync(SCENES)) {
    for (const n of JSON.parse(fs.readFileSync(path.join(SCENES, f))).npcs || []) npcs.set(String(n.id), n);
  }
  const rows = Object.entries(table).filter(([k]) => !k.startsWith('_'));
  assert.ok(rows.length > 0);
  for (const [id, funcs] of rows) {
    assert.ok(npcs.has(id), `NPC ${id} is not in any captured scene`);
    for (const f of funcs) {
      assert.ok(CLIENT_FUNCTIONS.has(f.id), `NPC ${id}: function ${f.id} is not a client function id`);
      assert.equal(typeof f.name, 'string');
      assert.ok(f.name.length > 0 && f.name.length < 32);
    }
  }
  // The two depot keepers in Tương Dương open the Thủ Khố depot.
  assert.equal(table['1080'][0].id, 8);
  assert.equal(table['1732'][0].id, 8);
});

const os = require('node:os');
const { parseMenu } = require('../src/data/npc-menu-wire.cjs');
const importer = require('../scripts/import-npc-menus.cjs');
const npcMenus = require('../src/data/npc-menus.cjs');

// An S320 body as the original server would send it: one function row, one quest row, one transfer row.
function menuFrame(npcId) {
  const parts = [];
  const i32 = v => { const b = Buffer.alloc(4); b.writeInt32BE(v); parts.push(b); };
  const u8 = v => parts.push(Buffer.from([v]));
  const u16 = v => { const b = Buffer.alloc(2); b.writeUInt16BE(v); parts.push(b); };
  const str = s => { const b = Buffer.from(s, 'utf8'); u16(b.length); parts.push(b); };
  i32(npcId); i32(2125); i32(0);
  u8(2); i32(8); str('Thủ Khố'); u8(0); i32(30); str('Đi Biện Kinh'); u8(2);
  u8(1); i32(4010); u8(1);
  u8(1); i32(30); i32(20001); str('Biện Kinh'); str(''); u16(1); u16(200); const f = Buffer.alloc(8); f.writeDoubleBE(100); parts.push(f); u8(1);
  u8(0); u8(0);
  return Buffer.concat(parts);
}

test('S320 frames parse strictly and import keeps only the menu', () => {
  const m = parseMenu(menuFrame(1080));
  assert.deepEqual(m.funcs, [{ id: 8, name: 'Thủ Khố', kind: 0 }, { id: 30, name: 'Đi Biện Kinh', kind: 2 }]);
  assert.equal(m.trans[0].sceneId, 20001);
  assert.throws(() => parseMenu(Buffer.concat([menuFrame(1080), Buffer.from([0, 0])])), /trailing/);
  const { menus, report } = importer.readCapture({ menus: [{ npcId: 1080, scene: 20002 }], frames: [menuFrame(1080).toString('base64'), 'AAAA'] });
  assert.equal(report.bad.length, 1);
  assert.equal(menus.get(1080).scene, 20002);
  assert.equal(menus.get(1080).tasks, undefined); // quest rows depend on the capturing character
});

test('captured menus win over the local table; kind 0 rows only', () => {
  const file = path.join(os.tmpdir(), `npc-menus-${process.pid}.json`);
  fs.writeFileSync(file, JSON.stringify({ menus: {
    1080: { funcs: [{ id: 8, name: 'Kho', kind: 0 }, { id: 30, name: 'Đi', kind: 2 }] },
    1709: { funcs: [] },
  } }));
  try {
    const t = npcMenus.load(file, { 1080: [{ id: 8, name: 'Thủ Khố' }], 1709: [{ id: 6, name: 'Cường hóa' }], 1708: [{ id: 5, name: 'Ghép' }] });
    assert.deepEqual(t.rows(1080), [{ id: 8, name: 'Kho', kind: 0 }]);
    assert.deepEqual(t.rows(1709), []); // captured with no rows: the real menu has none
    assert.deepEqual(t.rows(1708), [{ id: 5, name: 'Ghép', kind: 0 }]); // not captured: local fallback
    assert.deepEqual(npcMenus.load(path.join(os.tmpdir(), 'missing-npc-menus.json'), { 1: [{ id: 8, name: 'x' }] }).rows(1), [{ id: 8, name: 'x', kind: 0 }]);
  } finally { fs.rmSync(file, { force: true }); }
});

test('the bundle carries every captured scene NPC list', () => {
  const text = importer.bundle();
  const m = /\/\*NPCS\*\/(\{.*?\})\/\*END NPCS\*\//s.exec(text);
  const scenes = JSON.parse(m[1]);
  assert.ok(scenes[20002].includes(1080));
  assert.doesNotThrow(() => new Function(text));
});
