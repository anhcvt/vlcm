#!/usr/bin/env node
'use strict';
// Decode S240 item definition packets from a full-capture.json and write item-defs.json.
// Usage: node server/scripts/import-item-defs-from-capture.cjs [capture.json]

const fs = require('fs');
const path = require('path');

const capturePath = process.argv[2] || path.resolve(__dirname, '../../resolved-data/captured/full-capture.json');
const outPath = path.resolve(__dirname, '../../resolved-data/captured/item-defs.json');

const capture = JSON.parse(fs.readFileSync(capturePath, 'utf8'));
const frames = capture.frames;

class Reader {
  constructor(buf) { this.buf = buf; this.off = 0; this.bad = false; }
  get left() { return this.buf.length - this.off; }
  u8() { if (this.off + 1 > this.buf.length) { this.bad = true; return 0; } return this.buf[this.off++]; }
  u16() { if (this.off + 2 > this.buf.length) { this.bad = true; return 0; } const v = this.buf.readUInt16BE(this.off); this.off += 2; return v; }
  i16() { if (this.off + 2 > this.buf.length) { this.bad = true; return 0; } const v = this.buf.readInt16BE(this.off); this.off += 2; return v; }
  i32() { if (this.off + 4 > this.buf.length) { this.bad = true; return 0; } const v = this.buf.readInt32BE(this.off); this.off += 4; return v; }
  u32() { if (this.off + 4 > this.buf.length) { this.bad = true; return 0; } const v = this.buf.readUInt32BE(this.off); this.off += 4; return v; }
  f64() { if (this.off + 8 > this.buf.length) { this.bad = true; return 0; } const v = this.buf.readDoubleBE(this.off); this.off += 8; return v; }
  str() {
    const len = this.u16();
    if (this.off + len > this.buf.length) { this.bad = true; return ''; }
    const s = this.buf.subarray(this.off, this.off + len).toString('utf8');
    this.off += len;
    return s;
  }
}

// S240 item definition format (chunk-LTSCT4IL function Z)
function readItemDef(r) {
  const def = {
    id: r.i32(),
    kind: r.u8(),
    limitGrade: r.u16(),
    name: r.str(),
    party: r.u8(),
    position: r.i32(),
    attack: r.f64(),
    defence: r.f64(),
    crit: r.f64(),
    dodge: r.f64(),
    attackSpeed: r.i32(),
    moveSpeed: r.i32(),
    hp: r.f64(),
    mp: r.f64(),
    sp: r.i32(),
    icon: r.i32(),
    iconBig: r.i32(),
    model: r.i32(),
    coolingTime: r.i32(),
    publicType: r.u8(),
    publicTime: r.i32(),
    stack: r.i32(),
    buyPrice: r.i32(),
    salePrice: r.i32(),
    flags: r.u8(),
    durability: r.i32(),
    drugType: r.u16(),
    drugValue: r.i32(),
    optMax: [],
  };
  for (let i = 0; i < 7; i++) def.optMax.push(r.i32());
  return def;
}

// S240 body format: u16 count, then count * readItemDef (inventory.cjs line 180)
const allDefs = new Map();
let decoded = 0, errors = 0;

for (const frame of frames) {
  if (frame[1] !== 240) continue;
  const buf = Buffer.from(frame[2], 'base64');
  const r = new Reader(buf);

  const count = r.u16();
  let ok = 0;
  for (let i = 0; i < count && !r.bad; i++) {
    const def = readItemDef(r);
    if (r.bad || def.id <= 0) { errors++; break; }
    allDefs.set(def.id, def);
    ok++;
  }
  if (ok > 0) decoded++;
  console.log(`S240 frame: ${buf.length} bytes, header count=${count}, decoded ${ok}${r.bad ? ' (parse error)' : ''}`);
}

console.log(`\nTotal: ${decoded} S240 frames decoded, ${allDefs.size} unique item definitions, ${errors} errors`);

if (allDefs.size > 0) {
  // Sort by id
  const items = [...allDefs.values()].sort((a, b) => a.id - b.id);

  // Show some stats
  const kinds = {};
  for (const d of items) { kinds[d.kind] = (kinds[d.kind] || 0) + 1; }
  console.log('By kind:', kinds);

  // Show sample equipment items (kind that has attack/defence)
  const equip = items.filter(d => d.attack > 0 || d.defence > 0);
  console.log('\nEquipment items (with attack/defence):', equip.length);
  for (const d of equip.slice(0, 5)) {
    console.log(`  ${d.id} ${d.name}: atk=${d.attack} def=${d.defence} hp=${d.hp} kind=${d.kind} pos=${d.position}`);
    if (d.optMax.some(v => v > 0)) console.log('    optMax:', d.optMax);
  }

  // Show some drug items
  const drugs = items.filter(d => d.drugType > 0);
  console.log('\nDrug items:', drugs.length);
  for (const d of drugs.slice(0, 3)) {
    console.log(`  ${d.id} ${d.name}: drugType=${d.drugType} drugValue=${d.drugValue}`);
  }

  // Write output
  const output = {
    source: 'Decoded from captured S240 packets, ' + new Date().toISOString(),
    items
  };
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2));
  console.log(`\nWritten ${items.length} items to ${path.basename(outPath)}`);
}
