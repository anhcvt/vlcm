#!/usr/bin/env node
// NPC-menu capture (docs/NPC-FUNCTIONS.md): bundle the browser helper, then import what it captured.
//
//   node server/scripts/import-npc-menus.cjs bundle [--out npc-capture-paste.js]
//        Write capture-npc-menus.browser.js with the NPC ids of every captured scene filled in, ready to
//        paste into the DevTools console of YOUR OWN logged-in tab of the original game. This script
//        itself never opens a network connection.
//   node server/scripts/import-npc-menus.cjs import <capture.json> [--replace]
//        Re-parse the raw S320 frames strictly (build 7c1bebf98598 layout) and merge the menus into
//        resolved-data/captured/npc-menus.json (new menus win per NPC; --replace starts empty). Quest
//        rows are dropped (they depend on the capturing character); nothing about the server, account or
//        character is written.
//   node server/scripts/import-npc-menus.cjs report
//        Which captured NPCs have function rows, and which local rows they replace.
const fs = require('node:fs');
const path = require('node:path');
const { parseMenu } = require('../src/data/npc-menu-wire.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const HELPER = path.join(__dirname, 'capture-npc-menus.browser.js');
const SCENES = path.join(ROOT, 'resolved-data', 'scene');
const OUT = path.join(ROOT, 'resolved-data', 'captured', 'npc-menus.json');
const BUILD = '7c1bebf98598';

function args(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') out.out = argv[++i];
    else if (a.startsWith('--')) out[a.slice(2)] = true;
    else out._.push(a);
  }
  return out;
}

function sceneNpcs() {
  const out = {};
  for (const f of fs.readdirSync(SCENES).filter(f => f.endsWith('.json'))) {
    const s = JSON.parse(fs.readFileSync(path.join(SCENES, f), 'utf8'));
    const ids = (s.npcs || []).map(n => n.id).filter(Number.isInteger);
    if (ids.length) out[s.id ?? Number(path.basename(f, '.json'))] = ids;
  }
  return out;
}

function bundle() {
  const src = fs.readFileSync(HELPER, 'utf8');
  const marker = /\/\*NPCS\*\/\{[^}]*\}\/\*END NPCS\*\//;
  if (!marker.test(src)) throw Error('NPC marker not found in capture-npc-menus.browser.js');
  return src.replace(marker, () => `/*NPCS*/${JSON.stringify(sceneNpcs())}/*END NPCS*/`);
}

// Raw frames are authoritative; the helper's own parse is used only for its scene tag.
function readCapture(json) {
  const report = { frames: 0, bad: [], build: json?.build || '' };
  const scenes = new Map((json?.menus || []).map(m => [m.npcId, m.scene | 0]));
  const menus = new Map();
  (json?.frames || []).forEach((f, i) => {
    report.frames++;
    try {
      const m = parseMenu(Buffer.from(f, 'base64'));
      if (!Number.isInteger(m.npcId) || m.npcId <= 0) throw Error('bad npc id');
      for (const fn of m.funcs) if (!Number.isInteger(fn.id) || typeof fn.name !== 'string' || fn.name.length > 64) throw Error('bad function row');
      menus.set(m.npcId, { scene: scenes.get(m.npcId) || 0, bigIcon: m.bigIcon, shopType: m.shopType, funcs: m.funcs, trans: m.trans, face: m.face, shopNeed: m.shopNeed });
    } catch (e) { report.bad.push(`frame #${i}: ${e.message}`); }
  });
  return { menus, report };
}

function loadOut() {
  try { return JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { return null; }
}

function main() {
  const a = args(process.argv.slice(2));
  const cmd = a._[0];
  if (cmd === 'bundle') {
    const text = bundle();
    if (a.out) { fs.writeFileSync(a.out, text); console.log(`wrote ${a.out}`); } else process.stdout.write(text);
    return;
  }
  if (cmd === 'import') {
    const file = a._[1];
    if (!file) throw Error('usage: import <capture.json> [--replace]');
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (json.format !== 'mct-npc-menu-capture/1') throw Error('not an NPC menu capture (format mct-npc-menu-capture/1)');
    const { menus, report } = readCapture(json);
    if (report.build && report.build !== BUILD) console.warn(`warning: captured on client build ${report.build}, this server speaks ${BUILD}`);
    const prev = !a.replace && loadOut();
    const merged = { ...(prev?.menus || {}) };
    for (const [id, m] of menus) merged[id] = m;
    const out = { _comment: 'Captured from the original server (S320 NPC menus) with scripts/capture-npc-menus.browser.js; quest rows dropped. See docs/NPC-FUNCTIONS.md.', build: BUILD, updatedAt: new Date().toISOString().slice(0, 10), menus: merged };
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
    console.log(`${report.frames} frame(s), ${menus.size} menu(s) imported, ${report.bad.length} rejected; ${Object.keys(merged).length} NPC(s) in ${path.relative(ROOT, OUT)}`);
    for (const b of report.bad) console.log('  rejected', b);
    if (json.silent?.length) console.log(`  silent (no answer, probably too far): ${json.silent.join(', ')}`);
    return;
  }
  if (cmd === 'report') {
    const out = loadOut(), local = require('../data/npc-functions.json');
    const menus = out?.menus || {};
    console.log(`${Object.keys(menus).length} captured NPC menu(s)`);
    for (const [id, m] of Object.entries(menus)) if (m.funcs.length) console.log(`  ${id}: ${m.funcs.map(f => `${f.id} "${f.name}" k${f.kind}`).join(', ')}`);
    const left = Object.keys(local).filter(k => !k.startsWith('_') && !menus[k]);
    console.log(`local rows still used for: ${left.join(', ') || 'none'}`);
    return;
  }
  console.log('usage: import-npc-menus.cjs bundle [--out file] | import <capture.json> [--replace] | report');
}
if (require.main === module) {
  try { main(); } catch (e) { console.error(e.message); process.exitCode = 1; }
}
module.exports = { bundle, readCapture, sceneNpcs };
