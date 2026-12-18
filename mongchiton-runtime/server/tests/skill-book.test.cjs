// docs/BUGS.md #2: a new role knows only Đánh Thường; its sect's first skill comes from the book
// (main quest 4050 reward), and using any skill book (skills.json `book`) teaches that skill.
const { test } = require('node:test'), assert = require('node:assert/strict');
const { World } = require('../src/world/world.cjs');
const { Writer } = require('../src/network/codec.cjs');

function setup(role) {
  const packets = [], world = new World({ enter: () => {}, leave: () => {} });
  const ws = { ready: true, role: { id: 100001, scene: 20001, x: 66, y: 59, ...role } };
  const game = require('../src/gameplay/gameplay.cjs')({ send: (_, id, fn) => { const w = new Writer(); fn(w); packets.push({ id, b: w.bytes() }); },
    clients: new Set([ws]), save: () => {}, world, collision: { canStep: () => true } });
  game.init(ws.role);
  const use = (slot, id) => { packets.length = 0; game.handle(ws, 260, new Writer().i32(id).i16(slot).i32(1).bytes()); };
  const notices = () => packets.filter(p => p.id === 112).map(p => p.b.subarray(3).toString());
  return { game, ws, use, notices };
}

test('a new role of every sect starts with Đánh Thường only', () => {
  for (const party of [1, 2, 3, 4]) {
    const { game, ws } = setup({ party, level: 1 });
    try { assert.deepEqual(Object.keys(ws.role.known), ['50000']); } finally { game.effects.close(); }
  }
});

test('a role saved with its sect skill keeps it', () => {
  const { game, ws } = setup({ party: 2, level: 1, known: { 50000: { level: 1, slot: 2 }, 51021: { level: 3, slot: 1 } } });
  try { assert.deepEqual(ws.role.known[51021], { level: 3, slot: 1 }); } finally { game.effects.close(); }
});

test('using the sect skill book teaches the skill once and consumes the book', () => {
  const { game, ws, use, notices } = setup({ party: 2, level: 1 });
  try {
    ws.role.inventory.slots.push({ slot: 105, id: 51021, count: 2 });
    use(105, 51021);
    assert.deepEqual(ws.role.known[51021], { level: 1, slot: 1 }, 'learned, on the first free attack slot');
    assert.equal(ws.role.inventory.slots.find(it => it.slot === 105).count, 1);
    assert.ok(notices().some(t => t.includes('Thuần Dương Kiếm Quyết')));
    use(105, 51021);
    assert.equal(ws.role.inventory.slots.find(it => it.slot === 105).count, 1, 'a known skill keeps the book');
    assert.ok(notices().some(t => t.includes('Đã học')));
  } finally { game.effects.close(); }
});

test('a book of another sect or above the role level is refused and kept', () => {
  const { game, ws, use, notices } = setup({ party: 2, level: 1 });
  try {
    ws.role.inventory.slots.push({ slot: 105, id: 51011, count: 1 }, { slot: 106, id: 51022, count: 1 });
    use(105, 51011);
    assert.equal(ws.role.known[51011], undefined);
    assert.ok(notices().some(t => t.includes('Môn phái')));
    use(106, 51022);                                  // Thái Ất Kiếm Quyết needs level 5
    assert.equal(ws.role.known[51022], undefined);
    assert.ok(notices().some(t => t.includes('cấp 5')));
    assert.equal(ws.role.inventory.slots.length, 4, 'both books stay in the bag');
  } finally { game.effects.close(); }
});
