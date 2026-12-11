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
