// browser-capture.js — paste this whole file into the game tab's DevTools Console (or run via the
// agent-browser eval tool) while logged in. It serializes the client's live game state and downloads a
// single JSON to your Downloads folder, named vlcm-capture-<timestamp>.json. No gameplay needed:
// catalog data (items/skills/features) is read straight from window.vlcm.game.* and, for items, can be
// pulled in bulk first by setting window.__sweepIds before running (see OPTIONAL below).
//
// Then compare it offline with:  node server/scripts/compare-capture.cjs path/to/vlcm-capture-*.json
//
// OPTIONAL full item sweep (so the dump is not limited to what the character has already seen):
//   1) run the one-liner below once to pull every publisher item id into the client store, wait for it
//      to settle, then run this capture. The id list is the publisher catalog (server prints it with:
//      node -e "console.log(JSON.stringify([...require('./server/src/data/publisher.cjs').catalog.keys()]))")
//      window.__sweepIds = [/* paste ids */];
//      (async()=>{const g=window.vlcm.game,s=ms=>new Promise(r=>setTimeout(r,ms));
//        for(let i=0;i<__sweepIds.length;i+=100){try{g.items.askDefs(__sweepIds.slice(i,i+100))}catch(e){}; await s(900)}
//        console.log('swept',__sweepIds.length,'store now',g.items.store.defs.size)})();

(() => {
  const g = window.vlcm && window.vlcm.game;
  if (!g) { console.error('vlcm.game not found — are you logged in on the game tab?'); return; }

  const mapToObj = m => { const o = {}; for (const [k, v] of m) o[k] = v; return o; };
  const arrOfMap = m => [...m.values()];

  const safe = fn => { try { return fn(); } catch (e) { return { __error: String(e && e.message || e) }; } };

  const dump = {
    capturedAt: new Date().toISOString(),
    build: safe(() => (location.pathname.match(/\/v\/([0-9a-f]+)\//) || [])[1] || null),
    self: safe(() => g.self),
    attr: safe(() => g.attr),
    sceneId: safe(() => g.scene && g.scene.id),
    // --- catalogs (the valuable, decoded data) ---
    items: safe(() => arrOfMap(g.items.store.defs)),
    skills: safe(() => arrOfMap(g.skills.model.defs)),
    features: safe(() => mapToObj(g.features)),
    // --- scene entities (NPCs/monsters/players currently loaded) ---
    sceneEntities: safe(() => {
      const out = [];
      if (g.scene && g.scene.chars) for (const [eid, c] of g.scene.chars)
        out.push({ eid, kind: c.kind, cfgId: c.cfgId, name: c.name, x: c.px ?? c.x, y: c.py ?? c.y, level: c.level });
      return out;
    }),
    // --- per-subsystem state (not config tables — those are static) ---
    state: safe(() => {
      const pick = {};
      for (const name of ['lianti', 'dantian', 'weaponStore', 'amulet', 'prestige', 'mounts', 'wallet', 'pk', 'auto'])
        pick[name] = safe(() => {
          const s = g[name]; if (!s) return null; const o = {};
          for (const k of ['st', 'state', 'hidden', 'bow', 'xiao', 'nguhanh', 'list', 'cfg']) if (s[k] !== undefined) o[k] = s[k];
          return o;
        });
      return pick;
    }),
    // --- live frame recorder, if one is installed (window.__frameRec) ---
    frames: safe(() => window.__frameRec ? { start: window.__frameRec.start, frames: window.__frameRec.frames } : null),
  };

  const json = JSON.stringify(dump);
  const name = `vlcm-capture-${Date.now()}.json`;
  try {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
    console.log(`[capture] downloaded ${name} — items:${(dump.items || []).length} skills:${(dump.skills || []).length} entities:${(dump.sceneEntities || []).length} bytes:${json.length}`);
  } catch (e) {
    // headless/eval context without DOM download: stash on window so the caller can read it out.
    window.__capture = json;
    console.log(`[capture] download unavailable; stashed on window.__capture (bytes:${json.length})`);
  }
  return { name, bytes: json.length, items: (dump.items || []).length, skills: (dump.skills || []).length };
})();
