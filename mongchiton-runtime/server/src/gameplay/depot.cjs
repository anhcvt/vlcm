// Thủ Khố (item depot): NPC function 8 (chunk-E7EFUOWM `a`), opened from the menu rows that
// npc-functions.json gives Lý Thủ Tài / Thủ Khố. Wire format read out of the client's depot store
// (main.js `sy`, chunk-E7EFUOWM):
//   C 1480 Open            (0)  -> S 1470 State, S 1471 List (flag 1 = replace), S 1474 Mounts
//   C 1481 Move            (5)  i16 from, u8 mode, i16 to. mode 3 = into the depot (from a bag slot, or
//                                between depot slots to arrange), mode 2 = out to the bag. to 0 = any free.
//   C 1482 Sort            (0)
//   C 1483 Expand          (0)  one more page of 30 (State.cost names the item; count 0 = free)
//   C 1484 Copper          (9)  u8 1 save / 2 take, f64 amount
//   C 1485 Mount           (5)  i32 mount id, u8 3 save / 2 take   } the mount depot is not implemented:
//   C 1486 MountExpand     (0)                                     } refused with the client's own
//   C 1487 MountList       (0)  -> S 1474 (empty lists)            } "Hệ thống chưa hỗ trợ tính năng này!"
//   S 1470 State   u8 pages, u8 maxPages, f64 copper, i32 costId, i32 costCount, u8 mountSlots,
//                  u8 mountMax, i32 mountCostId, i32 mountCostCount
//   S 1471 List    u8 flags, u16 n, n x item record (inventory.writeItem: the bag's S 241 record)
//   S 1474 Mounts  u8 n depot mounts, u8 n bag mounts
// Depot slots are 1000 + page*30 + i (client `a3I` = 1000, `a3K` = 30), up to 20 pages.
// LOCAL rules: the depot opens from any place once the client asks (the client only asks from the NPC
// row), expansion is free like the bag's (State cost = item 900013 x 0, the bag's expansion item), and a
// move that cannot fit refuses silently, as the client already greys such moves out.
const DEPOT = 1000, PAGE = 30, MAX_PAGES = 20;
const S = { State: 1470, List: 1471, Mounts: 1474 };
const C = { Open: 1480, Move: 1481, Sort: 1482, Expand: 1483, Copper: 1484, Mount: 1485, MountExpand: 1486, MountList: 1487 };
const SIZES = { 1480: 0, 1481: 5, 1482: 0, 1483: 0, 1484: 9, 1485: 5, 1486: 0, 1487: 0 };
const UNSUPPORTED = 'Hệ thống chưa hỗ trợ tính năng này!'; // main.js depot mount-look fallback text

module.exports = function depot({ send, save, inventory, defs, onChange }) {
  const notice = (ws, text) => send(ws, 112, w => w.u8(1).str(text));
  function init(r) {
    r.depot ??= { pages: 1, copper: 0, slots: [] };
    r.depot.pages = Math.max(1, Math.min(MAX_PAGES, r.depot.pages | 0));
    if (!Number.isSafeInteger(r.depot.copper) || r.depot.copper < 0) r.depot.copper = 0;
    return r.depot;
  }
  const inDepot = (d, slot) => slot >= DEPOT && slot < DEPOT + d.pages * PAGE;
  const inBag = (r, slot) => slot >= 100 && slot < 100 + r.inventory.pages * PAGE;
  // Only plain stacks merge; an item with forge state (stars/opts/innate/gems...) stays one instance.
  const plain = it => Object.keys(it).every(k => k === 'slot' || k === 'id' || k === 'count');
  const limit = id => defs.get(id)?.stack || 99;

  function state(ws) {
    const d = init(ws.role);
    send(ws, S.State, w => w.u8(d.pages).u8(MAX_PAGES).f64(d.copper).i32(900013).i32(0)
      .u8(1).u8(1).i32(0).i32(0));
  }
  function list(ws) {
    const d = init(ws.role);
    inventory.held?.(ws, d.slots);
    send(ws, S.List, w => { w.u8(1).u16(d.slots.length); for (const it of d.slots) inventory.writeItem(w, it); });
  }
  function mounts(ws) { send(ws, S.Mounts, w => w.u8(0).u8(0)); }
  function refresh(ws, bag) { list(ws); if (bag) { inventory.snapshot(ws); } save(); }

  // Moves `it` (already removed from its source) into `slots` within [lo, hi), merging plain stacks first.
  // Returns the leftover count (0 = all placed).
  function place(slots, it, lo, hi, at) {
    if (at) {
      const there = slots.find(v => v.slot === at);
      if (!there) { slots.push({ ...it, slot: at }); return 0; }
      if (there.id === it.id && plain(there) && plain(it)) {
        const n = Math.min(limit(it.id) - there.count, it.count);
        there.count += n; return it.count - n;
      }
      return it.count; // occupied by something else: caller swaps
    }
    let left = it.count;
    if (plain(it)) for (const v of slots) {
      if (!left) break;
      if (v.slot < lo || v.slot >= hi || v.id !== it.id || !plain(v)) continue;
      const n = Math.min(limit(it.id) - v.count, left); v.count += n; left -= n;
    }
    for (let s = lo; left && s < hi; s++) {
      if (slots.some(v => v.slot === s)) continue;
      const n = plain(it) ? Math.min(limit(it.id), left) : left;
      slots.push({ ...it, slot: s, count: n }); left -= n;
    }
    return left;
  }

  function move(ws, from, mode, to) {
    const r = ws.role, d = init(r), bag = r.inventory.slots;
    if (mode === 3 && inDepot(d, from)) { // arrange inside the depot
      if (!inDepot(d, to) || from === to) return;
      const a = d.slots.find(v => v.slot === from); if (!a) return;
      const b = d.slots.find(v => v.slot === to);
      if (b && b.id === a.id && plain(a) && plain(b)) {
        const n = Math.min(limit(a.id) - b.count, a.count); b.count += n; a.count -= n;
        if (!a.count) d.slots.splice(d.slots.indexOf(a), 1);
      } else { a.slot = to; if (b) b.slot = from; }
      return refresh(ws, false);
    }
    const store = mode === 3, src = store ? bag : d.slots, dst = store ? d.slots : bag;
    if (store ? !inBag(r, from) : !inDepot(d, from)) return;
    if (to && (store ? !inDepot(d, to) : !inBag(r, to))) return;
    const it = src.find(v => v.slot === from); if (!it) return;
    const lo = store ? DEPOT : 100, hi = store ? DEPOT + d.pages * PAGE : 100 + r.inventory.pages * PAGE;
    src.splice(src.indexOf(it), 1);
    const moving = { ...it };
    let left = place(dst, moving, lo, hi, to);
    if (left && to) { // target holds another item: swap the two when the target was a whole other slot
      const other = dst.find(v => v.slot === to);
      if (left === moving.count && other) {
        dst.splice(dst.indexOf(other), 1);
        dst.push({ ...moving, slot: to });
        src.push({ ...other, slot: from });
        left = 0;
      }
    }
    if (left) src.push({ ...it, count: left }); // what did not fit goes back where it was
    refresh(ws, true);
  }

  function sort(ws) {
    const d = init(ws.role), merged = [];
    for (const it of [...d.slots].sort((a, b) => a.id - b.id || a.slot - b.slot)) {
      const last = merged[merged.length - 1];
      if (last && last.id === it.id && plain(last) && plain(it) && last.count < limit(it.id)) {
        const n = Math.min(limit(it.id) - last.count, it.count); last.count += n;
        if (it.count - n) merged.push({ ...it, count: it.count - n });
      } else merged.push({ ...it });
    }
    merged.forEach((it, i) => { it.slot = DEPOT + i; });
    d.slots = merged;
    refresh(ws, false);
  }

  function copper(ws, mode, amount) {
    const r = ws.role, d = init(r);
    if (!Number.isSafeInteger(amount) || amount <= 0) return;
    if (mode === 1) { if (amount > (r.copper || 0)) return; r.copper -= amount; d.copper += amount; }
    else if (mode === 2) { if (amount > d.copper || !Number.isSafeInteger((r.copper || 0) + amount)) return; d.copper -= amount; r.copper = (r.copper || 0) + amount; }
    else return;
    state(ws); onChange(ws); save();
  }

  function handle(ws, id, b) {
    if (SIZES[id] === undefined) return false;
    if (b.length !== SIZES[id]) throw Error('depot packet length');
    if (!ws.ready || !ws.role) return true;
    init(ws.role);
    if (id === C.Open) { state(ws); list(ws); mounts(ws); return true; }
    if (id === C.Move) { move(ws, b.readInt16BE(0), b[2], b.readInt16BE(3)); return true; }
    if (id === C.Sort) { sort(ws); return true; }
    if (id === C.Expand) { const d = ws.role.depot; if (d.pages < MAX_PAGES) { d.pages++; state(ws); save(); } return true; }
    if (id === C.Copper) { copper(ws, b[0], b.readDoubleBE(1)); return true; }
    if (id === C.MountList) { mounts(ws); return true; }
    notice(ws, UNSUPPORTED); // C 1485 Mount, C 1486 MountExpand
    return true;
  }
  return { handle, init };
};
module.exports.packets = { sizes: SIZES };
module.exports.DEPOT = DEPOT;
