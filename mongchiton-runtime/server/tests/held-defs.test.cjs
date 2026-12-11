// The client draws a bag/worn record only once it holds that item's S240 definition, and its bag and
// character panels never send C1663 for one. Held items outside the login catalog (publisher gear such
// as the admin sets) must get their definitions pushed before the S241 records.
const { test } = require('node:test'), assert = require('node:assert/strict');
const { Writer } = require('../src/network/codec.cjs');
const { coreDefinitions } = require('../src/gameplay/inventory.cjs');

function setup(slots) {
  const packets = [];
  const ws = { role: { scene: 20001, x: 45, y: 96, level: 100, copper: 0 } };
  const inv = require('../src/gameplay/inventory.cjs')({ send: (_, id, fn) => { const w = new Writer(); fn(w); packets.push({ id, b: w.bytes() }); }, save() {}, self() {}, sheet() {} });
  inv.init(ws.role);
  ws.role.inventory.slots = slots;
  return { ws, inv, packets };
}
const ids240 = (b) => { const n = b.readUInt16BE(0), out = []; let o = 2;
  for (let i = 0; i < n; i++) { out.push(b.readInt32BE(o)); o += 7; const len = b.readUInt16BE(o); o += 2 + len + 137; } // party..optMax: 1+4+32+8+16+4+16+1+4+4+4+4+1+4+2+4+28
  return out; };

test('worn and bag items outside the login catalog get their S240 before the S241 records', () => {
  const core = new Set(coreDefinitions.map(d => d.id));
  assert.equal(core.has(101121), false, 'publisher gear is not in the login catalog');
  const { ws, inv, packets } = setup([{ slot: 1, id: 101121, count: 1, stars: [1, 1, 1] }, { slot: 3, id: 103121, count: 1 }, { slot: 100, id: 101311, count: 1 }]);
  inv.login(ws);
  const order = packets.map(p => p.id);
  const defs = packets.filter(p => p.id === 240).flatMap(p => ids240(p.b));
  for (const id of [101121, 103121, 101311]) assert.ok(defs.includes(id), 'def ' + id);
  const lastDef = order.lastIndexOf(240), firstRecord = order.indexOf(241);
  assert.ok(lastDef < firstRecord, 'definitions come before the records');
  // A second snapshot does not resend them.
  packets.length = 0;
  inv.snapshot(ws); inv.body(ws);
  assert.equal(packets.filter(p => p.id === 240).length, 0);
});

test('a character holding only login-catalog items gets no extra S240', () => {
  const { ws, inv, packets } = setup([{ slot: 100, id: 900001, count: 20 }]);
  inv.login(ws);
  assert.equal(packets.filter(p => p.id === 240).length, 1);
});
