#!/usr/bin/env node
'use strict';
// Compare captured client data against the offline server's data, and report the gaps.
// No gameplay needed: it reads files only. Point it at the captured/ folder (the default) or a
// single combined capture JSON written by browser-capture.js.
//
// Usage:
//   node server/scripts/compare-capture.cjs                         # uses resolved-data/captured/*
//   node server/scripts/compare-capture.cjs path/to/capture.json    # a single combined dump
//   node server/scripts/compare-capture.cjs --json                  # machine-readable report
//
// A combined dump may carry any of: { items:[], skills:[], features:{} | [] }. The per-file layout
// (item-defs.json {items:[]}, skill-defs.json [], features.json {}) is read when no file is given.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const CAP = path.join(ROOT, 'resolved-data/captured');
const asJson = process.argv.includes('--json');
const fileArg = process.argv.slice(2).find(a => !a.startsWith('--'));

const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const readIf = p => (fs.existsSync(p) ? read(p) : null);
const arrOf = v => (Array.isArray(v) ? v : v && Array.isArray(v.items) ? v.items : v && Array.isArray(v.skills) ? v.skills : []);

// ---- load the captured side ----
let capItems, capSkills, capFeatures;
if (fileArg) {
  const dump = read(path.resolve(fileArg));
  capItems = arrOf(dump.items ?? dump);
  capSkills = arrOf(dump.skills);
  capFeatures = dump.features ?? null;
} else {
  capItems = arrOf(readIf(path.join(CAP, 'item-defs.json')) || []);
  capSkills = arrOf(readIf(path.join(CAP, 'skill-defs.json')) || []);
  capFeatures = readIf(path.join(CAP, 'features.json'));
}

// ---- load the offline side ----
const offSkills = read(path.join(ROOT, 'server/data/skills.json'));
const offSkillIds = new Set(offSkills.map(s => s.id));
// The offline catalog, after the publisher + captured layers are applied (what the client is actually served).
const inventory = require('../src/gameplay/inventory.cjs');
const offDefs = inventory.itemDefinitions;
const offDefById = new Map(offDefs.map(d => [d.id, d]));
// The feature ids the offline login opens (S1190).
const { OPEN } = require('../src/gameplay/unlocks.cjs');
const offOpen = new Set(OPEN);

const report = { items: {}, skills: {}, features: {}, appearance: {} };

// ---- ITEMS ----
{
  const eq = capItems.filter(i => i.kind === 2);
  const eqStats = eq.filter(i => i.attack || i.defence || i.hp || i.crit || i.dodge);
  // Offline equipment that still has zero stats (publisher placeholder, not yet captured).
  const offEq = offDefs.filter(d => d.kind === 2);
  const offEqZero = offEq.filter(d => !(d.attack || d.defence || d.hp || d.crit || d.dodge));
  // Captured items the offline catalog does not know at all.
  const offIds = new Set(offDefs.map(d => d.id));
  const unknownToOffline = capItems.filter(i => !offIds.has(i.id)).map(i => i.id);
  report.items = {
    capturedTotal: capItems.length,
    capturedEquipment: eq.length,
    capturedEquipmentWithStats: eqStats.length,
    offlineCatalogTotal: offDefs.length,
    offlineEquipment: offEq.length,
    offlineEquipmentStillZeroStats: offEqZero.length,
    capturedUnknownToOffline: unknownToOffline.length,
    capturedUnknownSample: unknownToOffline.slice(0, 20),
  };
}

// ---- SKILLS ----
{
  const capIds = new Set(capSkills.map(s => s.id));
  const newSkills = capSkills.filter(s => !offSkillIds.has(s.id));
  const offlineOnly = offSkills.filter(s => !capIds.has(s.id)).map(s => s.id);
  // Field drift on the overlap (ignore the eNFile/eN naming difference).
  const norm = s => {
    const eid = v => { if (v == null || v === 0 || v === '') return 0; const m = /^eid(\d+)$/.exec(String(v)); return m ? +m[1] : (+v || 0); };
    return { ...s, e0: eid(s.e0File ?? s.e0), e1: eid(s.e1File ?? s.e1), e2: eid(s.e2File ?? s.e2), e0File: undefined, e1File: undefined, e2File: undefined };
  };
  const capById = new Map(capSkills.map(s => [s.id, norm(s)]));
  const drift = [];
  for (const o of offSkills) {
    const c = capById.get(o.id);
    if (!c) continue;
    for (const k of Object.keys(o)) if (JSON.stringify(o[k]) !== JSON.stringify(c[k])) drift.push(`${o.id}.${k}: offline=${JSON.stringify(o[k])} captured=${JSON.stringify(c[k])}`);
  }
  report.skills = {
    capturedTotal: capSkills.length,
    offlineImplemented: offSkills.length,
    missingFromOffline: newSkills.length,
    missingIds: newSkills.map(s => `${s.id}:${s.name}`),
    offlineOnly: offlineOnly.length,
    offlineOnlyIds: offlineOnly,
    fieldDriftOnOverlap: drift.length,
    fieldDriftSample: drift.slice(0, 20),
  };
}

// ---- FEATURES ----
if (capFeatures) {
  const openCap = [], closedCap = [];
  const entries = Array.isArray(capFeatures) ? capFeatures.map(f => [f.id ?? f, f.open ?? f.value ?? true]) : Object.entries(capFeatures).map(([k, v]) => [Number(k), (v && typeof v === 'object') ? (v.open ?? v.value ?? v) : v]);
  for (const [id, open] of entries) (open ? openCap : closedCap).push(Number(id));
  const openOffline = openCap.filter(id => offOpen.has(id));
  const openCapturedNotOffline = openCap.filter(id => !offOpen.has(id));
  report.features = {
    capturedOpen: openCap.length,
    capturedClosed: closedCap.length,
    offlineOpen: offOpen.size,
    openInBothCount: openOffline.length,
    openInCaptureClosedOffline: openCapturedNotOffline,
    note: 'unlocks.cjs intentionally keeps most closed (systems not implemented); treat this as reference, not a target',
  };
}

// ---- APPEARANCE (why worn gear may not change the look) ----
{
  const eq = capItems.filter(i => i.kind === 2);
  const withModel = eq.filter(i => i.model && i.model > 0);
  // Offline draws worn gear only when its def carries a look (items.cjs merges item-assets.json looks).
  const offWithLook = offDefs.filter(d => d.kind === 2 && d.look && d.look.kind > 0 && d.look.avatar > 0);
  // Positions whose captured items carry a model but the offline def has no look -> invisible on swap.
  const byPos = {};
  for (const i of withModel) {
    const off = offDefById.get(i.id);
    const drawn = off && off.look && off.look.kind > 0;
    if (!drawn) byPos[i.position] = (byPos[i.position] || 0) + 1;
  }
  report.appearance = {
    capturedEquipmentWithModel: withModel.length,
    offlineEquipmentWithLook: offWithLook.length,
    capturedModelsNotDrawnOffline: Object.values(byPos).reduce((a, b) => a + b, 0),
    byPosition: byPos,
    note: 'appearance.cjs gearLooks draws only items with a look; captured model>0 gear needs a position->look-kind mapping to show on swap',
  };
}

if (asJson) { console.log(JSON.stringify(report, null, 2)); process.exit(0); }

const line = (l = '') => console.log(l);
line('=== Capture vs Offline ===');
line(`source: ${fileArg ? path.resolve(fileArg) : CAP}`);
line();
line('ITEMS');
line(`  captured: ${report.items.capturedTotal} (equipment ${report.items.capturedEquipment}, with real stats ${report.items.capturedEquipmentWithStats})`);
line(`  offline catalog: ${report.items.offlineCatalogTotal} (equipment ${report.items.offlineEquipment}, still zero-stat ${report.items.offlineEquipmentStillZeroStats})`);
line(`  captured but unknown to offline: ${report.items.capturedUnknownToOffline}${report.items.capturedUnknownSample.length ? ' e.g. ' + report.items.capturedUnknownSample.join(',') : ''}`);
line();
line('SKILLS');
line(`  captured ${report.skills.capturedTotal} | offline implemented ${report.skills.offlineImplemented} | missing from offline ${report.skills.missingFromOffline}`);
line(`  field drift on overlap: ${report.skills.fieldDriftOnOverlap}`);
if (report.skills.missingFromOffline) line(`  missing: ${report.skills.missingIds.slice(0, 40).join(' | ')}${report.skills.missingFromOffline > 40 ? ' …' : ''}`);
if (report.skills.offlineOnly) line(`  offline-only (not in capture): ${report.skills.offlineOnlyIds.join(',')}`);
line();
if (capFeatures) {
  line('FEATURES');
  line(`  captured open ${report.features.capturedOpen} / closed ${report.features.capturedClosed} | offline open ${report.features.offlineOpen}`);
  line(`  open in capture but closed offline: ${report.features.openInCaptureClosedOffline.join(',') || '(none)'}`);
  line(`  (${report.features.note})`);
  line();
}
line('APPEARANCE');
line(`  captured equipment with a model: ${report.appearance.capturedEquipmentWithModel} | offline equipment with a drawn look: ${report.appearance.offlineEquipmentWithLook}`);
line(`  captured gear models NOT drawn offline: ${report.appearance.capturedModelsNotDrawnOffline}`);
line(`  by position: ${JSON.stringify(report.appearance.byPosition)}`);
line(`  (${report.appearance.note})`);
