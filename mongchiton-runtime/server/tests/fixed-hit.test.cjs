// docs/BUGS.md #3 (LOCAL rule from the user): every hit on a Chuột removes 2 HP, so the 10-HP level-5
// Chuột at Chung Nam Sơn 2 takes 5 hits however strong the attacker is; other monsters are unchanged.
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs');
const { Grid } = require('../src/map/collision.cjs');
const { World } = require('../src/world/world.cjs');
const { Writer } = require('../src/network/codec.cjs');

test('a Chuột loses 2 HP per hit and dies on the fifth; a Heo Rừng takes full damage', () => {
  const grid = new Grid(fs.readFileSync('resolved-data/map/zhongnanshanxia.vmap')), packets = [];
  const world = new World({ enter: () => {}, leave: () => {} });
  const ws = { ready: true, role: { id: 100001, party: 2, level: 50, scene: 20001, x: 54, y: 32 } };
  const game = require('../src/gameplay/gameplay.cjs')({ send: (_, id, fn) => { const w = new Writer(); fn(w); packets.push({ id, b: w.bytes() }); },
    clients: new Set([ws]), save: () => {}, world, scenes: new Map([[20001, require('../../resolved-data/scene/20001.json')]]),
    collision: { maps: new Map([[20001, grid]]), canStep: (s, x, y, nx, ny) => grid.canStep(x, y, nx, ny) } });
  try {
    game.init(ws.role); ws.entity = { id: 100001, scene: 20001, x: 54, y: 32, peer: ws }; world.add(ws.entity); game.dummy(ws);
    game.runtime.random = () => 0.99;                // no crits or double hits
    const actors = [...world.instance(20001).entities.values()].map(e => e.actor).filter(Boolean);
    const hit = target => {
      Object.assign(ws.role, { x: target.x, y: target.y + 1 }); world.move(ws.entity, target.x, target.y + 1);
      ws.role.combat.castUntil = 0; ws.role.combat.cooldowns = {}; packets.length = 0;
      game.handle(ws, 200, new Writer().i32(50000).u32(target.id).bytes());
      const s109 = packets.find(p => p.id === 109)?.b;
      return s109 && s109.readInt32BE(12);
    };
    const rat = actors.find(a => a.cfgId === 5001);
    assert.equal(rat.maxHp, 10);
    for (let i = 1; i <= 4; i++) { assert.equal(hit(rat), 2); assert.equal(rat.hp, 10 - 2 * i); }
    assert.equal(hit(rat), 2); assert.equal(rat.hp, 0, 'dead on the fifth hit');
    const boar = actors.find(a => a.name === 'Heo Rừng');
    assert.ok(hit(boar) > 2, 'other monsters take the normal damage');
  } finally { game.effects.close(); }
});
