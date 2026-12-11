const test = require('node:test');
const assert = require('node:assert/strict');
const depot = require('../src/gameplay/depot.cjs');

// Stub writer: every method chains, so packet bodies can be built without a real codec.
const W = new Proxy({}, { get: () => () => W });

function setup(role) {
  const sent = [], saves = [], changes = [];
  const m = depot({
    send: (ws, id, fn) => { sent.push(id); fn(W); },
    save: () => saves.push(1),
    inventory: { writeItem() {}, snapshot() {}, held() {} },
    defs: new Map([[10, { stack: 99 }]]),
    onChange: () => changes.push(1),
  });
  const ws = { ready: true, role };
  return { m, ws, sent, saves, changes };
}
const pkt = (...bytes) => Buffer.from(bytes);
const move = (from, mode, to) => { const b = Buffer.alloc(5); b.writeInt16BE(from, 0); b[2] = mode; b.writeInt16BE(to, 3); return b; };
const copper = (mode, n) => { const b = Buffer.alloc(9); b[0] = mode; b.writeDoubleBE(n, 1); return b; };
const role = () => ({ copper: 500, inventory: { pages: 1, slots: [{ slot: 100, id: 10, count: 50 }, { slot: 101, id: 20, count: 1, stars: 3 }] } });

test('depot open answers state, list and mounts', () => {
  const { m, ws, sent } = setup(role());
  assert.equal(m.handle(ws, 1480, pkt()), true);
  assert.deepEqual(sent, [1470, 1471, 1474]);
  assert.deepEqual(ws.role.depot, { pages: 1, copper: 0, slots: [] });
});

test('store, merge and fetch items', () => {
  const r = role(); r.depot = { pages: 1, copper: 0, slots: [{ slot: 1000, id: 10, count: 90 }] };
  const { m, ws } = setup(r);
  m.handle(ws, 1481, move(100, 3, 0)); // 50 of id 10: 9 merge into 1000, 41 to 1001
  assert.deepEqual(r.depot.slots.map(v => [v.slot, v.id, v.count]), [[1000, 10, 99], [1001, 10, 41]]);
  assert.equal(r.inventory.slots.some(v => v.slot === 100), false);
  m.handle(ws, 1481, move(101, 3, 0)); // forged item keeps its state
  assert.deepEqual(r.depot.slots.find(v => v.id === 20), { slot: 1002, id: 20, count: 1, stars: 3 });
  m.handle(ws, 1481, move(1002, 2, 0));
  assert.deepEqual(r.inventory.slots.find(v => v.id === 20), { slot: 100, id: 20, count: 1, stars: 3 });
  assert.equal(r.depot.slots.some(v => v.id === 20), false);
});

test('a full depot refuses and the item stays in the bag', () => {
  const r = role(); r.depot = { pages: 1, copper: 0, slots: Array.from({ length: 30 }, (_, i) => ({ slot: 1000 + i, id: 30, count: 1, stars: 1 })) };
  const { m, ws } = setup(r);
  m.handle(ws, 1481, move(101, 3, 0));
  assert.ok(r.inventory.slots.find(v => v.slot === 101 && v.id === 20));
  assert.equal(r.depot.slots.length, 30);
});

test('moving onto an occupied slot swaps', () => {
  const r = role(); r.depot = { pages: 1, copper: 0, slots: [{ slot: 1005, id: 40, count: 1, stars: 2 }] };
  const { m, ws } = setup(r);
  m.handle(ws, 1481, move(101, 3, 1005));
  assert.equal(r.depot.slots.find(v => v.slot === 1005).id, 20);
  assert.equal(r.inventory.slots.find(v => v.slot === 101).id, 40);
});

test('sort merges stacks and packs slots', () => {
  const r = role(); r.depot = { pages: 1, copper: 0, slots: [{ slot: 1007, id: 10, count: 60 }, { slot: 1003, id: 10, count: 60 }, { slot: 1001, id: 5, count: 1 }] };
  const { m, ws } = setup(r);
  m.handle(ws, 1482, pkt());
  assert.deepEqual(r.depot.slots.map(v => [v.slot, v.id, v.count]), [[1000, 5, 1], [1001, 10, 99], [1002, 10, 21]]);
});

test('copper save and take are bounded', () => {
  const { m, ws, changes } = setup(role());
  m.handle(ws, 1484, copper(1, 600)); // more than carried
  assert.equal(ws.role.copper, 500);
  m.handle(ws, 1484, copper(1, 200));
  assert.equal(ws.role.copper, 300); assert.equal(ws.role.depot.copper, 200);
  m.handle(ws, 1484, copper(2, 201));
  assert.equal(ws.role.depot.copper, 200);
  m.handle(ws, 1484, copper(2, 200));
  assert.equal(ws.role.copper, 500); assert.equal(ws.role.depot.copper, 0);
  assert.equal(changes.length, 2);
});

test('expand adds a page up to the cap; mount depot is refused with a notice', () => {
  const r = role(); r.depot = { pages: 19, copper: 0, slots: [] };
  const { m, ws, sent } = setup(r);
  m.handle(ws, 1483, pkt()); m.handle(ws, 1483, pkt());
  assert.equal(r.depot.pages, 20);
  sent.length = 0;
  m.handle(ws, 1485, pkt(0, 0, 0, 1, 3));
  assert.deepEqual(sent, [112]);
  assert.throws(() => m.handle(ws, 1484, pkt(1)), /length/);
});
