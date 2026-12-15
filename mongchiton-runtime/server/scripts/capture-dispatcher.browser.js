/*
 * Dispatcher-level packet capture for the ORIGINAL Mộng Chí Tôn client (docs/PROTOCOL.md).
 *
 * WHO RUNS IT: the operator, in their OWN logged-in production tab, AFTER entering the world.
 *
 * WHAT IT DOES: adds ONE 'message' listener to the game WebSocket and passively records every server
 * packet the client receives — framed `u16 len | i32 id | body` (big-endian). For each packet id it keeps
 * a few DISTINCT body samples (base64) plus the context they arrived in (scene id, character level), and
 * a count. It sends nothing, requests nothing, replays nothing — it only observes what normal play already
 * makes the server send. This is the "hook the dispatcher, not each packet" approach: the client's own 615
 * handlers (window.vlcm.socket.handlers) decode the bodies; we keep the raw bodies + context to decode
 * offline with the per-packet layout (e.g. server/src/data/npc-menu-wire.cjs for 320).
 *
 * DO NOT brute-force packet ids or NPC ids to probe the server — that can break the session, trigger
 * state-changing actions, or violate access rules. Capture only what normal play emits, across contexts.
 *
 * HOW:
 *   1. Enter the world (socket open). F12 > Console, paste this file.
 *   2. Play normally / open panels / talk to NPCs / change scenes — captures accumulate per id & context.
 *   3. __pktCap.status()            quick view (ids seen, frames, top-by-count)
 *      __pktCap.dump()              { build, frames, ids:[{id,count,ctxs,samples:[{len,b64,ctx}]}] }
 *      copy(JSON.stringify(__pktCap.dump()))   to clipboard, then import into resolved-data/captured/
 *      __pktCap.attach()            re-attach after a reconnect (call if status stops rising)
 *   4. The 615-id registry comes from window.vlcm.socket.handlers; see resolved-data/captured/protocol-registry.json.
 */
(() => {
  'use strict';
  const S = (window.__pktCap = window.__pktCap || { byId: new Map(), started: Date.now(), frames: 0 });
  if (S._installed) { console.log('%c[pkt]', 'color:#1e73be', 'already installed:', S.byId.size, 'ids'); return 'already'; }
  S._installed = true;
  const MAXSAMP = 4, MAXBODY = 16384;
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const ctx = () => { const v = window.vlcm || {}, g = v.game || {}; const info = (v.scene && v.scene.info) || (g.scene && g.scene.info); return { scene: info ? info.id : 0, lv: (g.self && g.self.level) || (g.attr && g.attr.level) || 0 }; };
  function onMsg(ev) {
    if (!(ev.data instanceof ArrayBuffer)) return;
    const view = new DataView(ev.data);
    for (let o = 0; o + 6 <= view.byteLength;) {
      const len = view.getUint16(o); if (len < 6 || o + len > view.byteLength) break;
      const id = view.getInt32(o + 2); const bodyLen = len - 6;
      S.frames++;
      let e = S.byId.get(id); if (!e) { e = { id, count: 0, samples: [], ctxs: new Set() }; S.byId.set(id, e); }
      e.count++;
      const c = ctx(); e.ctxs.add(c.scene + '/' + c.lv);
      if (e.samples.length < MAXSAMP && bodyLen <= MAXBODY) {
        const body = new Uint8Array(ev.data, o + 6, bodyLen);
        const sig = bodyLen + ':' + (bodyLen ? body[0] * 256 + (body[bodyLen - 1] || 0) : 0);
        if (!e.samples.some((s) => s.sig === sig)) e.samples.push({ sig, len: bodyLen, b64: b64(body), ctx: c });
      }
      o += len;
    }
  }
  let listened = null;
  S.attach = () => { const ws = window.vlcm && window.vlcm.socket && window.vlcm.socket.ws; if (ws && listened !== ws) { ws.addEventListener('message', onMsg); listened = ws; return true; } return false; };
  S.attach();
  S.status = () => ({ ids: S.byId.size, frames: S.frames, since: ((Date.now() - S.started) / 1000 | 0) + 's', top: [...S.byId.values()].sort((a, b) => b.count - a.count).slice(0, 8).map((e) => e.id + ':' + e.count) });
  S.dump = () => ({ build: '0d9fd47ae15f', frames: S.frames, ids: [...S.byId.values()].map((e) => ({ id: e.id, count: e.count, ctxs: [...e.ctxs], samples: e.samples.map((s) => ({ len: s.len, b64: s.b64, ctx: s.ctx })) })) });
  console.log('%c[pkt]', 'color:#2e8b57', 'installed — passively recording every server packet. __pktCap.status() / .dump(). Play normally to fill it.');
  return 'installed';
})();
