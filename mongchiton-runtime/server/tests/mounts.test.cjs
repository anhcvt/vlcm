const {test}=require('node:test'),assert=require('node:assert/strict');
const create=require('../src/gameplay/mounts.cjs'),{Writer}=require('../src/network/codec.cjs');
const growth=require('../src/gameplay/mount-growth.cjs');
const body=n=>new Writer().i32(n).bytes();
test('mount ownership, riding restrictions, release and persistence',()=>{
 const packets=[],ws={ready:true,role:{level:1}};let allowed=true,saves=0;
 const m=create({send:(ws,id,fn)=>{const w=new Writer();fn(w);packets.push({id,b:w.bytes()})},save:()=>saves++,speed:()=>155,onChange:()=>{},canRide:()=>allowed});
 m.login(ws);assert.equal(packets[0].id,360);assert.equal(ws.role.mounts.list.length,0);
 ws.role.mounts.list.push({id:1,horseId:12101,grade:1});
 m.handle(ws,351,body(999));assert.equal(ws.role.mounts.rideId,0);
 allowed=false;m.handle(ws,351,body(1));assert.equal(ws.role.mounts.rideId,0);
 allowed=true;m.handle(ws,351,body(-1));assert.equal(ws.role.mounts.rideId,1);
 m.handle(ws,353,body(1));assert.equal(ws.role.mounts.list.length,1);
 const restored=JSON.parse(JSON.stringify(ws.role));assert.equal(create.ridden(restored).horseId,12101);
 m.handle(ws,352,Buffer.alloc(0));assert.equal(ws.role.mounts.rideId,0);
 m.handle(ws,353,body(1));m.init(ws.role);assert.equal(ws.role.mounts.list.length,0);
 assert.throws(()=>m.handle(ws,351,Buffer.alloc(1)),/length/);assert.equal(saves,3);
});
test('a wild horse needs its use level to catch, shows it as [LV], and the mount carries it (docs/BUGS.md #12)',()=>{
 const notices=[],sent=[],entities=new Map(),world={add:e=>entities.set(e.id,e),remove:e=>entities.delete(e.id)};
 const defs=[[600001,12101],[600002,12111],[600003,12211],[600004,12311]].map(([entityId,horseId],i)=>({entityId,scene:20030,cfgId:horseId,horseId,x:11+i,y:11}));
 const m=create({send:(_,id,fn)=>{const w=new Writer();fn(w);const b=w.bytes();sent.push({id,b});if(id===112)notices.push(b.subarray(3).toString());},save:()=>{},speed:()=>150,onChange:()=>{},world,now:()=>0,wildDefinitions:defs});
 const ws={ready:true,role:{id:100,level:19,scene:20030,x:12,y:11}};m.login(ws);
 const level=id=>{const w=new Writer();entities.get(id).write(w);const b=w.bytes(),n=b.readUInt16BE(5);return b.readUInt16BE(5+2+n+4+4+1);};
 assert.deepEqual([600001,600002,600003,600004].map(level),[1,10,20,30]);
 m.handle(ws,354,body(600003));assert.equal(ws.mountCapture,undefined,'level 19 cannot catch Xích Thố');
 assert.ok(notices.some(t=>t.includes('cấp 20')&&t.includes('Xích Thố')));
 ws.role.level=20;m.handle(ws,354,body(600003));assert.ok(ws.mountCapture,'level 20 can');
 const mount={id:1,horseId:12211,grade:1};growth.prepare(mount);assert.equal(mount.statBase.useLevel,20,'not the borrowed Hắc Mã 10');
 const old={id:2,horseId:12311,grade:1,statVersion:1,statBase:{useLevel:10}};growth.prepare(old);assert.equal(old.statBase.useLevel,30,'a saved mount is corrected too');
});

test('capture without quests validates scene, range, timer and ownership; moving cancels',()=>{
 let now=0;const entities=new Map(),ws={ready:true,role:{id:100,level:10,scene:20030,x:10,y:10}},world={add:e=>entities.set(e.id,e),remove:e=>entities.delete(e.id)};
 const m=create({send:()=>{},save:()=>{},speed:()=>150,onChange:()=>{},world,now:()=>now,wildDefinitions:[{entityId:600001,scene:20030,cfgId:12111,horseId:12111,x:11,y:11,taskId:100}]});
 m.login(ws);assert.equal(ws.role.mounts.list.length,0);
 ws.role.scene=20001;m.handle(ws,354,body(600001));assert.equal(ws.mountCapture,undefined);
 ws.role.scene=20030;m.handle(ws,354,body(600001));assert.ok(ws.mountCapture);
 m.handle(ws,357,Buffer.alloc(0));assert.equal(ws.role.mounts.list.length,0);
 ws.role.x++;m.tick(ws);assert.equal(ws.mountCapture,undefined);
 m.handle(ws,354,body(600001));now=3001;m.handle(ws,357,Buffer.alloc(0));
 assert.equal(ws.role.mounts.list.length,1);assert.equal(ws.role.mounts.list[0].horseId,12111);assert.equal(entities.size,0);
 m.handle(ws,357,Buffer.alloc(0));assert.equal(ws.role.mounts.list.length,1);
});
test('all reference horse packs are capturable entities, never combat actors',()=>{
 const fs=require('fs'),{Grid}=require('../src/map/collision.cjs'),g=new Grid(fs.readFileSync('resolved-data/map/machang.vmap'));
 const monsters=require('../src/gameplay/monsters.cjs'),{horseId}=require('../src/gameplay/wild-horses.cjs');
 const rows=monsters.allSpawns(20030,g).filter(r=>horseId(20030,r.cfgId));assert.equal(rows.length,16);
 assert.equal(monsters.spawns(20030,g).some(r=>horseId(20030,r.cfgId)),false);
 const {World}=require('../src/world/world.cjs'),world=new World({enter:()=>{},leave:()=>{}}),packets=[];
 const ws={ready:true,role:{id:100001,level:10,party:1,scene:20030,x:58,y:16}};
 const game=require('../src/gameplay/gameplay.cjs')({send:(ws,id,fn)=>{const w=new Writer();fn(w);packets.push({id,b:w.bytes()});},clients:new Set([ws]),world,collision:{maps:new Map([[20030,g]])},save:()=>{}});
 try{
  game.init(ws.role);game.dummy(ws);game.mounts.login(ws);
  const horse=world.instance(20030).entities.get(rows[0].id);assert.ok(horse);assert.equal(horse.actor,undefined);
  for(const row of rows)assert.equal(world.instance(20030).entities.get(row.id).actor,undefined);
  const attack=body(horse.id);game.handle(ws,6,attack);const cast=new Writer().i32(51011).u32(horse.id).bytes();game.handle(ws,200,cast);
  assert.equal(packets.some(p=>p.id===109||p.id===110),false,'horse never takes combat damage');
  game.mounts.handle(ws,354,attack);assert.ok(ws.mountCapture,'same reference entity supports capture');
  const wild=packets.find(p=>p.id===363).b;const ids=Array.from({length:wild.readUInt16BE()},(_,i)=>wild.readInt32BE(2+i*4));for(const id of [4000,4010,4050,4090])assert.ok(ids.includes(id));
 }finally{game.effects.close();game.jump.close();}
});
