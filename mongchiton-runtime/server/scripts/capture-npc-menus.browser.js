/*
 * Read-only NPC-menu capture for the ORIGINAL Mộng Chí Tôn game (docs/NPC-FUNCTIONS.md).
 *
 * WHO RUNS IT: the operator, in their OWN logged-in browser tab of the original game. Nothing in this
 * repository ever contacts the original server; this file is only text you paste.
 *
 * WHAT IT DOES: it records the server's NPC menus (S320 Menu: function rows, transfer rows, shop type).
 *   - Passively, always: every NPC you click yourself while it is loaded is recorded.
 *   - Actively, with start(): it sends "C300 Talk npcId", the exact request the client sends when you click
 *     an NPC, for the NPCs of the scene you stand in, one every 1.5 s. It sends NOTHING else: no movement,
 *     no menu choice, no purchase. Talking opens the NPC dialog on screen; the script closes nothing and
 *     chooses nothing, so just leave it.
 *   The original server may only answer NPCs close to you; those it ignores are listed as `silent`.
 *   Walk to another part of town (or another city) and call start() again; results accumulate.
 *
 * HOW:
 *   1. node server/scripts/import-npc-menus.cjs bundle --out npc-capture-paste.js
 *   2. Log in to the original game, stand in a city, F12 > Console, paste the whole file, press Enter.
 *   3. __npcMenuCapture.start()           ask every NPC of the current scene
 *      __npcMenuCapture.start([1080,1709]) ask only these ids
 *      __npcMenuCapture.status() / .stop() / .download() / .clear()
 *   4. node server/scripts/import-npc-menus.cjs import <downloaded npc-menu-capture-*.json>
 *
 * How it stays out of the game's way: it uses the game's own socket object (window.vlcm.socket) and packet
 * writer, and only ADDS a 'message' listener to the WebSocket. It replaces no function, adds no keys to
 * window.vlcm and inserts nothing into the page.
 */
(() => {
  'use strict';
  // sceneId -> NPC ids, from resolved-data/scene (filled in by import-npc-menus.cjs bundle).
  const SCENE_NPCS = /*NPCS*/{}/*END NPCS*/;

  const TALK = 300;            // C300, chunk-2VQ6R7QO `Talk`
  const S_MENU = 320;          // S320, chunk-2VQ6R7QO `Menu`
  const MIN_INTERVAL = 1000;   // never more than 1 request per second
  const TIMEOUT = 5000;
  const STORE = '__npcMenuCapture.v1';

  if (window.__npcMenuCapture && window.__npcMenuCapture.running) { console.warn('[npc] already running'); return; }
  const log = (...a) => console.log('%c[npc]', 'color:#2e8b57', ...a);
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const build = (() => { for (const el of document.querySelectorAll('script[src],link[href]')) { const m = /\/v\/([0-9a-f]{8,})\//.exec(el.src || el.href || ''); if (m) return m[1]; } return ''; })();

  const fresh = () => ({ capturedAt: new Date().toISOString(), menus: {}, frames: [], asked: [], silent: [] });
  const load = () => { try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch { return null; } };
  let st = load() || fresh();
  const persist = () => { try { localStorage.setItem(STORE, JSON.stringify(st)); } catch (e) { console.warn('[npc] could not save progress — call __npcMenuCapture.download() now', e); } };

  // S320 layout of build 7c1bebf98598 (chunk-2VQ6R7QO pe()).
  const utf8 = new TextDecoder();
  function readMenu(view, o, end) {
    const need = (n) => { if (o + n > end) throw Error('truncated'); };
    const u8 = () => { need(1); return view.getUint8(o++); };
    const u16 = () => { need(2); const v = view.getUint16(o); o += 2; return v; };
    const i32 = () => { need(4); const v = view.getInt32(o); o += 4; return v; };
    const f64 = () => { need(8); const v = view.getFloat64(o); o += 8; return v; };
    const str = () => { const n = u16(); need(n); const v = utf8.decode(new Uint8Array(view.buffer, view.byteOffset + o, n)); o += n; return v; };
    const m = { npcId: i32(), bigIcon: i32(), shopType: i32(), funcs: [], tasks: [], trans: [] };
    for (let n = u8(); n > 0; n--) m.funcs.push({ id: i32(), name: str(), kind: u8() });
    for (let n = u8(); n > 0; n--) m.tasks.push({ id: i32(), state: u8() });
    for (let n = u8(); n > 0; n--) m.trans.push({ func: i32(), sceneId: i32(), name: str(), des: str(), levelMin: u16(), levelMax: u16(), cost: f64(), open: u8() === 1 });
    m.face = u8() === 1; m.shopNeed = o < end ? u8() === 1 : false;
    return m;
  }

  let pending = null;
  function onMessage(ev) {
    if (!(ev.data instanceof ArrayBuffer)) return;
    const view = new DataView(ev.data);
    for (let o = 0; o + 6 <= view.byteLength;) {
      const len = view.getUint16(o);
      if (len < 6 || o + len > view.byteLength) break;
      if (view.getInt32(o + 2) === S_MENU) {
        st.frames.push(b64(new Uint8Array(view.buffer, view.byteOffset + o + 6, len - 6)));
        try {
          const m = readMenu(view, o + 6, o + len);
          st.menus[m.npcId] = { ...m, scene: sceneId() };
          if (pending && pending.id === m.npcId) pending.answered = true;
          log(`NPC ${m.npcId}: ${m.funcs.map((f) => `${f.id} "${f.name}" (kind ${f.kind})`).join(', ') || 'no function rows'}${m.trans.length ? `, ${m.trans.length} transfer row(s)` : ''}`);
        } catch (e) { console.warn('[npc] S320 did not parse with the 7c1bebf98598 layout; the raw frame is kept', e); }
        persist();
      }
      o += len;
    }
  }
  let listenedWs = null;
  function socket() {
    const s = window.vlcm && window.vlcm.socket;
    if (!s || !s.open || !s.ws) return null;
    if (listenedWs !== s.ws) { s.ws.addEventListener('message', onMessage); listenedWs = s.ws; }
    return s;
  }
  function sceneInfo() { const v = window.vlcm || {}; return (v.scene && v.scene.info) || (v.game && v.game.scene && v.game.scene.info) || null; }
  function sceneId() { const i = sceneInfo(); return i && Number.isInteger(i.id) ? i.id : (i && Number.isInteger(i.sceneId) ? i.sceneId : 0); }
  function sceneNpcIds() {
    const i = sceneInfo();
    if (i && Array.isArray(i.npcs) && i.npcs.length) return i.npcs.map((n) => n.id);
    return SCENE_NPCS[sceneId()] || [];
  }

  let timer = 0, queue = [], interval = 1500;
  const api = { running: false, build };
  function finish(reason) { clearTimeout(timer); timer = 0; api.running = false; pending = null; persist(); log(`${reason}: ${Object.keys(st.menus).length} NPC menu(s) recorded, ${st.silent.length} silent.`); }
  function tick() {
    timer = 0;
    if (!api.running) return;
    const s = socket();
    if (!s) { log('no open game connection — waiting'); timer = setTimeout(tick, 5000); return; }
    if (pending) {
      if (!pending.answered && Date.now() - pending.sentAt < TIMEOUT) { timer = setTimeout(tick, 250); return; }
      if (!pending.answered && !st.silent.includes(pending.id)) st.silent.push(pending.id);
      pending = null;
    }
    if (!queue.length) { finish('done'); return; }
    const id = queue.shift();
    if (s.send(TALK, (w) => w.i32(id)) === false) { queue.unshift(id); timer = setTimeout(tick, interval); return; }
    s.flush && s.flush();
    st.asked.push(id);
    pending = { id, sentAt: Date.now(), answered: false };
    timer = setTimeout(tick, interval);
  }
  Object.assign(api, {
    start(ids, o = {}) {
      if (api.running) return log('already running');
      if (!socket()) return log('no open game connection: log in and enter the world first');
      interval = Math.max(MIN_INTERVAL, o.interval | 0 || 1500);
      const want = [...new Set((ids || sceneNpcIds()).map(Number).filter((x) => Number.isInteger(x) && x > 0))];
      queue = want.filter((x) => !st.menus[x]);
      if (!queue.length) return log(want.length ? 'every NPC here is already recorded — download() or move on' : `no NPC list for scene ${sceneId()}: call start([npcId, ...])`);
      st.silent = st.silent.filter((x) => !queue.includes(x));
      api.running = true;
      log(`talking to ${queue.length} NPC(s) of scene ${sceneId() || '?'}, one every ${interval} ms (read-only C300)`);
      tick();
    },
    stop() { if (api.running) finish('stopped'); },
    status() { return { running: api.running, recorded: Object.keys(st.menus).length, left: queue.length, silent: st.silent.slice(), scene: sceneId(), build }; },
    download() {
      persist();
      const out = { format: 'mct-npc-menu-capture/1', build, capturedAt: st.capturedAt, finishedAt: new Date().toISOString(),
        asked: [...new Set(st.asked)], silent: st.silent, frames: st.frames, menus: Object.values(st.menus) };
      const a = document.createElement('a');   // never inserted into the page
      a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' }));
      a.download = `npc-menu-capture-${st.capturedAt.slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      log(`downloaded ${out.menus.length} NPC menu(s)`);
    },
    clear() { api.stop(); localStorage.removeItem(STORE); st = fresh(); log('progress cleared'); },
  });
  window.__npcMenuCapture = api;
  socket();
  log(`ready (${Object.keys(st.menus).length} already recorded${build ? ', client build ' + build : ''}). Clicks on NPCs are recorded now; __npcMenuCapture.start() asks every NPC of this scene.`);
})();
