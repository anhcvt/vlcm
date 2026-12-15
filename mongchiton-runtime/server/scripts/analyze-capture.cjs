#!/usr/bin/env node
'use strict';
// Analyze a full-capture JSON: decode every packet type, report what's inside, write data files.
// Usage: node server/scripts/analyze-capture.cjs [path-to-capture.json]

const fs = require('fs');
const path = require('path');

const capturePath = process.argv[2] || path.resolve(__dirname, '../../resolved-data/captured/full-capture.json');
const capture = JSON.parse(fs.readFileSync(capturePath, 'utf8'));
const frames = capture.frames; // [[offsetMs, packetId, base64Body], ...]

function body(frame) { return Buffer.from(frame[2], 'base64'); }

function readStr(buf, off) {
  const len = buf.readUInt16BE(off);
  return { str: buf.subarray(off + 2, off + 2 + len).toString('utf8'), end: off + 2 + len };
}

const results = {};

// --- S825 MonsterSay: u32 entityId, u8 sayIndex ---
{
  const pks = frames.filter(f => f[1] === 825);
  const entries = pks.map(f => { const b = body(f); return { entity: b.readUInt32BE(0), idx: b[4] }; });
  results.S825 = { count: pks.length, desc: 'MonsterSay: u32 entityId + u8 sayIndex', sample: entries.slice(0, 5) };
}

// --- S824 Swing: u32 attacker, u32 target, u16 swingMs ---
{
  const pks = frames.filter(f => f[1] === 824);
  const entries = pks.map(f => {
    const b = body(f);
    return { attacker: b.readUInt32BE(0), target: b.readUInt32BE(4), swingMs: b.readUInt16BE(8) };
  });
  results.S824 = { count: pks.length, desc: 'Swing: u32 attacker + u32 target + u16 swingMs', sample: entries.slice(0, 5) };
}

// --- S1401 Skill Train: i32 skillId, i32 trainPoints ---
{
  const pks = frames.filter(f => f[1] === 1401);
  const entries = pks.map(f => {
    const b = body(f);
    return { skillId: b.readInt32BE(0), train: b.readInt32BE(4) };
  });
  results.S1401 = { count: pks.length, desc: 'SkillTrain: i32 skillId + i32 trainPoints', sample: entries.slice(0, 10) };
}

// --- S1404 QuickBar: u8 count + count * (i32 skillId + u8 type) ---
{
  const pks = frames.filter(f => f[1] === 1404);
  const entries = pks.map(f => {
    const b = body(f);
    const n = b[0];
    const slots = [];
    for (let i = 0; i < n && 1 + i * 5 + 5 <= b.length; i++) {
      const off = 1 + i * 5;
      slots.push({ id: b.readInt32BE(off), type: b[off + 4] });
    }
    return { count: n, slots };
  });
  results.S1404 = { count: pks.length, desc: 'QuickBar: u8 n + n * { i32 id, u8 type }', sample: entries.slice(0, 2) };
}

// --- S1405 Mental: variable ---
{
  const pks = frames.filter(f => f[1] === 1405);
  results.S1405 = { count: pks.length, desc: 'Mental', sizes: pks.map(f => body(f).length) };
}

// --- S1406 Append: u8 ---
{
  const pks = frames.filter(f => f[1] === 1406);
  results.S1406 = { count: pks.length, desc: 'SkillAppend: u8 value', values: pks.map(f => body(f)[0]) };
}

// --- S242 ItemUpdate: u16 bag, u16 slot, i32 itemId, i32 count, rest... ---
{
  const pks = frames.filter(f => f[1] === 242);
  const entries = pks.map(f => {
    const b = body(f);
    return {
      bag: b.readUInt16BE(0), slot: b.readUInt16BE(2),
      itemId: b.readInt32BE(4), count: b.readInt32BE(8),
      bodyLen: b.length, tail: b.subarray(12).toString('hex')
    };
  });
  results.S242 = { count: pks.length, desc: 'ItemUpdate: u16 bag + u16 slot + i32 itemId + i32 count + tail', sample: entries.slice(0, 5) };
}

// --- S243 ItemRemove: u16 bag, u16 slot ---
{
  const pks = frames.filter(f => f[1] === 243);
  const entries = pks.map(f => {
    const b = body(f);
    return { bag: b.readUInt16BE(0), slot: b.readUInt16BE(2) };
  });
  results.S243 = { count: pks.length, desc: 'ItemRemove: u16 bag + u16 slot', sample: entries.slice(0, 5) };
}

// --- S400 SystemChat ---
{
  const pks = frames.filter(f => f[1] === 400);
  const entries = pks.map(f => {
    const b = body(f);
    const channel = b[0];
    const subChannel = b[1];
    // Find the text: skip 15 header bytes, then read a length-prefixed string
    let textStart = 15;
    if (textStart < b.length) {
      const len = b[textStart];
      const text = b.subarray(textStart + 1, textStart + 1 + len).toString('utf8');
      return { channel, subChannel, bodyLen: b.length, text: text.slice(0, 120) };
    }
    return { channel, subChannel, bodyLen: b.length };
  });
  results.S400 = { count: pks.length, desc: 'SystemChat/Announcement', sample: entries.slice(0, 5) };
}

// --- S810 PK mode ---
{
  const pks = frames.filter(f => f[1] === 810);
  const entries = pks.map(f => {
    const b = body(f);
    return { mode: b[0], flag: b[1] };
  });
  results.S810 = { count: pks.length, desc: 'PKMode: u8 mode + u8 flag', sample: entries };
}

// --- S2380 (unknown) ---
{
  const pks = frames.filter(f => f[1] === 2380);
  const sizes = [...new Set(pks.map(f => body(f).length))];
  results.S2380 = { count: pks.length, desc: 'Unknown', sizes, sample: pks.slice(0, 3).map(f => body(f).toString('hex').slice(0, 60)) };
}

// --- S1214 (near daily activities) ---
{
  const pks = frames.filter(f => f[1] === 1214);
  results.S1214 = { count: pks.length, desc: 'DailyActivity detail?', sizes: [...new Set(pks.map(f => body(f).length))],
    sample: pks.slice(0, 2).map(f => body(f).toString('hex').slice(0, 80)) };
}

// --- S1300/S1301/S1307 Loot/Reward ---
{
  for (const id of [1300, 1301, 1307]) {
    const pks = frames.filter(f => f[1] === id);
    if (pks.length) {
      results['S' + id] = { count: pks.length, sizes: [...new Set(pks.map(f => body(f).length))],
        sample: pks.slice(0, 2).map(f => body(f).toString('hex').slice(0, 60)) };
    }
  }
}

// --- S879/S898 Wedding ---
{
  for (const id of [879, 898]) {
    const pks = frames.filter(f => f[1] === id);
    if (pks.length) {
      results['S' + id] = { count: pks.length, sizes: [...new Set(pks.map(f => body(f).length))],
        sample: pks.slice(0, 2).map(f => body(f).toString('hex').slice(0, 60)) };
    }
  }
}

// --- Summary of ALL new packets with sizes ---
const allNew = {};
for (const f of frames) {
  const id = f[1];
  if (!allNew[id]) allNew[id] = { count: 0, sizes: new Set() };
  allNew[id].count++;
  allNew[id].sizes.add(body(f).length);
}

console.log('=== Full Capture Analysis ===');
console.log('Total frames:', frames.length);
console.log('Unique packet types:', Object.keys(allNew).length);
console.log('\nAll packet sizes:');
for (const [id, info] of Object.entries(allNew).sort((a,b) => b[1].count - a[1].count)) {
  console.log(`  S${id}: ${info.count}x, sizes: [${[...info.sizes].sort((a,b) => a-b).join(', ')}]`);
}

console.log('\n=== Decoded Packets ===');
for (const [name, data] of Object.entries(results)) {
  console.log(`\n${name} (${data.count}x): ${data.desc || ''}`);
  if (data.sample) console.log('  Sample:', JSON.stringify(data.sample.slice(0, 3)));
  if (data.sizes) console.log('  Sizes:', data.sizes);
  if (data.values) console.log('  Values:', data.values);
}
