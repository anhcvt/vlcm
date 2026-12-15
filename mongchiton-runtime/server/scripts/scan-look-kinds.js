// scan-look-kinds.js — run in the game tab (Console or eval) to AUTO-extract the original server's
// equipment position -> S116 look-kind mapping from any geared character currently observable.
//
// How it works: the server sends each character's look as [{kind, avatar}]; for worn gear the `avatar`
// equals the item's `model`. We match each look entry's avatar to a captured equipment def (kind===2)
// whose `model` equals it, read that def's `position`, and record position -> look-kind. It scans the
// self character and every player in the current scene, so standing in a populated hub completes more
// of the table. It also returns rows ready to merge into resolved-data/captured/appearance-look-kinds.json.
//
// To fill positions this newbie scene can't show, be where geared players are (a hub city), or have a
// fully-geared character online, then run this again — rows accumulate.

(() => {
  const g = window.vlcm && window.vlcm.game;
  if (!g) { console.error('vlcm.game not found'); return; }
  const defs = g.items.store.defs;

  // model -> {position, id, name} for equipment, for reverse lookup from a look avatar.
  const byModel = new Map();
  for (const d of defs.values()) if (d.kind === 2 && d.model > 0 && !byModel.has(d.model)) byModel.set(d.model, { position: d.position, id: d.id, name: d.name });

  // kinds appearance.cjs already owns for non-gear — never treat these as gear rows.
  const NON_GEAR = new Set([2, 5, 6, 7, 30, 52, 53, 56]);

  const chars = [];
  const me = g.scene && g.scene.chars && [...g.scene.chars.values()].find(c => c.isSelf);
  if (g.self && g.self.look) chars.push({ who: 'self', look: g.self.look });
  if (me && me.look) chars.push({ who: 'self-entity', look: me.look });
  if (g.scene && g.scene.chars) for (const [eid, c] of g.scene.chars) if (c.kind === 1 && !c.isSelf && c.look) chars.push({ who: `player:${c.name}`, look: c.look });

  const rows = new Map(); // position -> kind
  const unmatched = [];
  for (const ch of chars) for (const e of ch.look) {
    if (NON_GEAR.has(e.kind)) continue;
    const hit = byModel.get(e.avatar);
    if (hit) { if (!rows.has(hit.position)) rows.set(hit.position, { kind: e.kind, via: `${hit.id}:${hit.name} model ${e.avatar}` }); }
    else unmatched.push({ kind: e.kind, avatar: e.avatar, from: ch.who });
  }

  const out = {};
  for (const [pos, v] of [...rows.entries()].sort((a, b) => a[0] - b[0])) out[pos] = v;
  const result = { scannedChars: chars.length, positions: out, unmatchedLookEntries: unmatched };
  console.log('[scan-look-kinds]', JSON.stringify(result, null, 2));
  window.__lookKinds = result;
  return result;
})();
