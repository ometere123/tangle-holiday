import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { RoomService, roomView } from '../netlify/server/game.ts';
import { LocalRepository } from '../netlify/server/repository.ts';
import { recipientKey, validateDraft } from '../netlify/server/gift.ts';
import type { StoredRoom } from '../netlify/server/model.ts';
import type { Action, Session } from '../shared/types.ts';
import type { GiftDraft } from '../shared/gifting.ts';
import { ATTRIBUTES } from '../shared/catalog.ts';

async function fixture(t: test.TestContext, now?:()=>number) {
  const dir=await mkdtemp(join(tmpdir(),'tangle-gift-')); const file=join(dir,'rooms.json');
  const repo=new LocalRepository(file); const service=new RoomService(repo,now);
  t.after(async()=>{await repo.close();await rm(dir,{recursive:true,force:true});});
  return {service,repo,file};
}
const draft=(chapter:GiftDraft['chapter'], message:string):GiftDraft=>({chapter,title:`Title ${chapter}`,message,emblem:'heart'});
async function act(service:RoomService, room:StoredRoom, session:Session, action:Action) {
  return (await service.act(room.code,session.token,{action,expectedRevision:room.revision,requestId:randomUUID()})).room;
}
async function solve(service:RoomService, room:StoredRoom, seats:{session:Session;playerId:string}[]) {
  for(const attribute of ATTRIBUTES){const seat=seats.find(s=>roomView(room,s.playerId).me.controls.includes(attribute))!;room=await act(service,room,seat.session,{type:'set',attribute,value:room.puzzles[room.roundIndex-1]!.solution[attribute]});}
  return act(service,room,seats[0]!.session,{type:'check'});
}

test('gift drafts are private per seat, edited and removed only before a host seals', async t=>{
  const {service}=await fixture(t);
  const host=await service.create({name:'Ada',recipient:'Nia'});
  const guest=await service.join(host.room.code,'Bisi'); let room=guest.room;
  assert.equal(room.expiresAt-room.createdAt,30*86400000);
  await assert.rejects(act(service,room,host.session,{type:'gift-seal'}),{code:'gift_empty'});
  room=await act(service,room,host.session,{type:'gift-save',draft:draft('past','Ada private memory')});
  room=await act(service,room,guest.session,{type:'gift-save',draft:draft('future','Bisi secret plan')});
  assert.equal(roomView(room,host.playerId).gift?.mine[0]?.message,'Ada private memory');
  assert.ok(!JSON.stringify(roomView(room,guest.playerId)).includes('Ada private memory'));
  assert.ok(!JSON.stringify(roomView(room,host.playerId)).includes('Bisi secret plan'));
  assert.equal(roomView(room,host.playerId).gift?.recipientKey,undefined);
  await assert.rejects(service.recipientGift(room.code,recipientKey(room),'read'),{code:'gift_unsealed'});
  await assert.rejects(act(service,room,guest.session,{type:'gift-seal'}),{code:'host_only'});
  room=await act(service,room,guest.session,{type:'gift-remove',chapter:'past'});
  assert.equal(room.gift?.entries.length,2);
  room=await act(service,room,guest.session,{type:'gift-remove',chapter:'future'});
  room=await act(service,room,guest.session,{type:'gift-save',draft:draft('future','Replacement plan')});
  room=await act(service,room,host.session,{type:'gift-seal'});
  const key=roomView(room,host.playerId).gift!.recipientKey!;
  assert.equal(key.length,43);assert.notEqual(key,host.session.token);
  assert.equal(roomView(room,guest.playerId).gift?.recipientKey,undefined);
  assert.ok(!JSON.stringify(roomView(room,guest.playerId)).includes(key));
  assert.ok(!JSON.stringify(roomView(room,host.playerId)).includes('Ada private memory'));
  const recipient=(await service.recipientGift(room.code,key,'read')).result!;
  assert.equal(recipient.canOpen,true);assert.ok(!JSON.stringify(recipient).includes('Replacement plan'));
  assert.ok(!JSON.stringify(recipient).includes(key));
  await assert.rejects(service.recipientGift(room.code,host.session.token,'read'),{code:'gift_unauthorized'});
  await assert.rejects(act(service,room,host.session,{type:'gift-save',draft:draft('present','Too late')}),{code:'gift_locked'});
});

test('three solved parcels construct the actual recipient world, reveal one chapter at a time and keep proof redacted',async t=>{
  const {service,repo,file}=await fixture(t);
  const host=await service.create({name:'Ada',recipient:'Nia'});const guest=await service.join(host.room.code,'Bisi');let room=guest.room;
  for(const chapter of ['past','present','future'] as const)room=await act(service,room,host.session,{type:'gift-save',draft:draft(chapter,`Private gift ${chapter}`)});
  room=await act(service,room,host.session,{type:'start'});
  const key=roomView(room,host.playerId).gift!.recipientKey!;
  for(let i=0;i<3;i++){
    const active=roomView(room,guest.playerId).gift!.chapters[i]!;assert.equal(active.status,'building');assert.deepEqual(active.parcel,room.parcel);assert.equal(active.entries.length,0);
    room=await solve(service,room,[host,guest]);
    const g=(await service.recipientGift(room.code,key,'read')).result!.gift;
    assert.equal(g.chapters.filter(c=>c.status==='revealed').length,i+1);
    assert.deepEqual(g.chapters[i]!.parcel,room.recap[i]!.finalParcel);
    assert.equal(g.chapters[i]!.entries[0]!.message,`Private gift ${g.chapters[i]!.chapter}`);
    if(i<2){assert.equal(g.chapters[i+1]!.entries.length,0);room=await act(service,room,host.session,{type:'advance'});}
  }
  assert.equal(room.phase,'complete');
  const proof=JSON.stringify(await service.audit(room.code,host.session.token));assert.ok(!proof.includes('Private gift'));assert.ok(!proof.includes(key));
  await repo.close();const rehydrated=new LocalRepository(file);t.after(()=>rehydrated.close());
  const view=(await new RoomService(rehydrated).recipientGift(room.code,key,'read')).result!;assert.equal(view.gift.allRevealed,true);assert.equal(view.canOpen,false);
  assert.ok((await readFile(file,'utf8')).includes('Private gift future'));assert.ok(!(await readFile(file,'utf8')).includes(key));
});

test('recipient fallback never changes the game score, remains private from the crew, and deletion purges contents',async t=>{
  const {service,repo,file}=await fixture(t);const host=await service.create({name:'Ada',recipient:'Nia'});let room=host.room;
  room=await act(service,room,host.session,{type:'gift-save',draft:draft('future','A secret lunch')});room=await act(service,room,host.session,{type:'gift-seal'});
  const key=recipientKey(room);const opened=(await service.recipientGift(room.code,key,'open'));
  assert.equal(opened.result!.openedEarly,true);assert.equal(opened.result!.gift.allRevealed,true);assert.equal(opened.room.phase,'lobby');assert.equal(opened.room.recap.length,0);
  assert.ok(!JSON.stringify(roomView(opened.room,host.playerId)).includes('A secret lunch'));
  const again=(await service.recipientGift(room.code,key,'open')).result!;assert.deepEqual(again.gift.chapters,opened.result!.gift.chapters);
  await assert.rejects(service.recipientGift(room.code,host.session.token,'delete'),{code:'gift_unauthorized'});
  await service.recipientGift(room.code,key,'delete');assert.equal((await repo.get(room.code))?.gift,undefined);assert.ok(!(await readFile(file,'utf8')).includes('A secret lunch'));
  await assert.rejects(service.recipientGift(room.code,key,'read'),{code:'gift_unauthorized'});
});

test('Rush expiry still releases personal content, and fictional guided demo is explicit',async t=>{
  let now=Date.now();const {service}=await fixture(t,()=>now);const demo=await service.create({name:'You',recipient:'demo',demo:true,mode:'rush'});let room=demo.room;
  assert.equal(room.gift?.fictional,true);assert.equal(roomView(room,demo.playerId).gift?.chapters[0]?.entries.length,0);
  room=await act(service,room,demo.session,{type:'gift-demo-guide'});assert.equal(room.demoRevealed.length,3);assert.ok(room.feedback?.message.includes('Guided practice')||room.feedback?.message.includes('All four parts'));
  now+=120001;room=(await service.get(room.code,demo.session.token)).room;assert.equal(room.recap[0]?.solved,false);assert.equal(roomView(room,demo.playerId).gift?.chapters[0]?.entries.length,1);
  const ordinary=await service.create({name:'Other',demo:true});await assert.rejects(act(service,ordinary.room,ordinary.session,{type:'gift-demo-guide'}),{code:'practice_only'});
});

test('bounded validation rejects invalid formats, photos, dates, guesses and scriptable image types',()=>{
  const base=draft('past','Memory');assert.deepEqual(validateDraft(base),base);
  for(const bad of [{...base,chapter:'other'},{...base,message:'x'.repeat(601)},{...base,emblem:'bad'},{...base,photo:'data:image/svg+xml;base64,PHN2Zz4='},{...base,photo:'data:image/jpeg;base64,/9j/AAA='},{...base,guess:{question:'Question',answer:'Same',decoy:'same'}},{...base,date:'2027-01-01'},{...base,chapter:'future',date:'2027-02-30'}])assert.throws(()=>validateDraft(bad),{code:'invalid_gift'});
  assert.equal(validateDraft({...draft('future','Dinner'),date:'2027-02-28'}).date,'2027-02-28');
  assert.deepEqual(validateDraft({...base,guess:{question:'What?',answer:'Tea',decoy:'Coffee'}}).guess,{question:'What?',answer:'Tea',decoy:'Coffee'});
});
