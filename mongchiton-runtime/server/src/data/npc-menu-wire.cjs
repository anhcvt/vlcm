// S320 NPC menu body, build 7c1bebf98598 (chunk-2VQ6R7QO pe()). Used by the importer to re-parse the raw
// frames of a capture (scripts/import-npc-menus.cjs) strictly; a frame that does not parse is rejected.
function parseMenu(buf) {
  let o = 0;
  const need = n => { if (o + n > buf.length) throw Error('truncated S320'); };
  const u8 = () => { need(1); return buf[o++]; };
  const u16 = () => { need(2); const v = buf.readUInt16BE(o); o += 2; return v; };
  const i32 = () => { need(4); const v = buf.readInt32BE(o); o += 4; return v; };
  const f64 = () => { need(8); const v = buf.readDoubleBE(o); o += 8; return v; };
  const str = () => { const n = u16(); need(n); const v = buf.toString('utf8', o, o + n); o += n; return v; };
  const m = { npcId: i32(), bigIcon: i32(), shopType: i32(), funcs: [], tasks: [], trans: [] };
  for (let n = u8(); n > 0; n--) m.funcs.push({ id: i32(), name: str(), kind: u8() });
  for (let n = u8(); n > 0; n--) m.tasks.push({ id: i32(), state: u8() });
  for (let n = u8(); n > 0; n--) m.trans.push({ func: i32(), sceneId: i32(), name: str(), des: str(), levelMin: u16(), levelMax: u16(), cost: f64(), open: u8() === 1 });
  m.face = u8() === 1;
  m.shopNeed = o < buf.length ? u8() === 1 : false;
  if (o !== buf.length) throw Error(`S320 has ${buf.length - o} trailing byte(s)`);
  return m;
}
module.exports = { parseMenu };
