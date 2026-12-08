import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
const base=new URL(process.env.TANGLE_URL||'https://tangle-holiday.netlify.app');
assert.equal(base.protocol,'https:');
const domain={shape:['square','tall','round','wide'],paper:['cranberry','mint','gold','ice'],ribbon:['cranberry','mint','gold','ice'],tag:['star','heart','tree','bell']};
const attrs=Object.keys(domain);
const space=domain.shape.flatMap(shape=>domain.paper.flatMap(paper=>domain.ribbon.flatMap(ribbon=>domain.tag.map(tag=>({shape,paper,ribbon,tag})))));
const solutions=clues=>space.filter(p=>clues.every(c=>{switch(c.kind){case'is':return p[c.attribute]===c.value;case'isNot':return p[c.attribute]!==c.value;case'oneOf':return c.values.includes(p[c.attribute]);case'sameColour':return p.paper===p.ribbon;case'differentColour':return p.paper!==p.ribbon;default:throw Error('Unknown predicate');}}));
const say=s=>console.log('PASS: '+s);
const hosts=[], sockets=[];
async function req(path,method='GET',body,token,status=200){const r=await fetch(new URL(path,base),{method,headers:{Origin:base.origin,'Cache-Control':'no-cache',...(body===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)});assert.equal(r.status,status,method+' '+path.replace(/rooms\/[A-Z2-9]{6}/,'rooms/[test]')+' status');return r.json();}
const roomPath=s=>'/api/rooms/'+s.code;
const read=async s=>(await req(roomPath(s),'GET',undefined,s.token)).room;
const move=async(s,room,action,status=200)=>req(roomPath(s)+'/actions','POST',{action,expectedRevision:room.revision,requestId:randomUUID()},s.token,status);
const getGift=(s,key,method='GET',status=200)=>req(roomPath(s)+'/gift',method,method==='POST'?{}:undefined,key,status);
async function create(name,recipient,more={}){const r=await req('/api/rooms','POST',{name,recipient,...more},undefined,201);hosts.push(r.session);return r;}
const draft=(chapter,message,extra={})=>({chapter,title:'Verification '+chapter,message,emblem:'heart',...extra});
function live(session){const url=new URL('/api/live',base);url.protocol='wss:';const socket=new WebSocket(url);sockets.push(socket);let current,error;socket.addEventListener('open',()=>socket.send(JSON.stringify({type:'auth',...session})));socket.addEventListener('message',e=>{const message=JSON.parse(e.data);if(message.type==='state')current=message.room;if(message.type==='error')error=message.code;});socket.addEventListener('error',()=>{error='socket_error'});return{socket,async until(fn){for(let i=0;i<150;i++){if(error)throw Error('Live transport: '+error);if(current&&fn(current))return current;await sleep(100);}throw Error('Timed out waiting for live gift state');}};}
async function main(){
  for(let i=0;i<50;i++){try{const health=await req('/api/health');if(health.ok&&health.giftWorld==='v1'&&health.storage==='netlify-database'){say('New gift-world release and production database ready');break;}}catch{}if(i===49)throw Error('Gift-world deployment not ready');await sleep(10000);}
  const host=await create('World host','Fictional recipient');const a=host.session;let room=host.room;const seats=[a];
  for(const name of ['World friend 2','World friend 3','World friend 4']){const joined=await req(roomPath(a)+'/join','POST',{name},undefined,201);seats.push(joined.session);room=joined.room;}
  const names=['past','present','future'];const marker='PRIVATE TEST NOTE '+randomUUID();
  for(let i=0;i<3;i++)room=(await move(seats[i],room,{type:'gift-save',draft:draft(names[i],marker+i,i===0?{guess:{question:'What was shared?',answer:'Tea',decoy:'Pizza'}}:i===2?{date:'2027-01-16'}:{})})).room;
  const hostView=await read(a),guestView=await read(seats[1]);assert.ok(JSON.stringify(hostView).includes(marker+'0'));assert.ok(!JSON.stringify(hostView).includes(marker+'1'));assert.ok(!JSON.stringify(guestView).includes(marker+'0'));assert.equal(hostView.gift.recipientKey,undefined);
  const denied=await move(seats[1],room,{type:'gift-seal'},403);assert.equal(denied.error.code,'host_only');
  room=(await move(a,room,{type:'start'})).room;const key=room.gift.recipientKey;assert.equal(key.length,43);assert.equal((await read(seats[1])).gift.recipientKey,undefined);
  assert.ok(!JSON.stringify(room).includes(marker));assert.equal((await getGift(a,a.token,'GET',401)).error.code,'gift_unauthorized');
  let recipient=await getGift(a,key);assert.equal(recipient.canOpen,true);assert.ok(!JSON.stringify(recipient).includes(marker));assert.ok(!JSON.stringify(recipient).includes(key));
  say('Four real seats, isolated drafts, host-only seal, no recipient capability leakage');
  const ws=seats.map(live);await Promise.all(ws.map(s=>s.until(r=>r.players.filter(p=>p.connected).length===4)));
  for(let round=0;round<3;round++){
    const views=await Promise.all(seats.map(read));room=views[0];const hands=views.map(v=>v.me.clues),target=solutions(hands.flat());assert.equal(target.length,1);for(let i=0;i<4;i++)assert.ok(solutions(hands.filter((_,j)=>j!==i).flat()).length>1);
    for(const attr of attrs){const index=views.findIndex(v=>v.me.controls.includes(attr));assert.ok(index>=0);room=(await move(seats[index],room,{type:'set',attribute:attr,value:target[0][attr]})).room;}
    const state=await ws[3].until(r=>r.revision>=room.revision);assert.deepEqual(state.gift.chapters[round].parcel,target[0]);assert.equal(state.gift.chapters[round].entries.length,0);
    room=(await move(a,room,{type:'check'})).room;assert.equal(room.certificate.verified,true);
    await ws[1].until(r=>r.revision>=room.revision&&r.gift.chapters[round].status==='revealed');
    recipient=await getGift(a,key);assert.deepEqual(recipient.gift.chapters[round].parcel,target[0]);assert.equal(recipient.gift.chapters[round].entries[0].message,marker+round);assert.equal(recipient.gift.chapters.filter(c=>c.status==='revealed').length,round+1);
    if(round<2){assert.equal(recipient.gift.chapters[round+1].entries.length,0);room=(await move(a,room,{type:'advance'})).room;}
    say('Chapter '+(round+1)+': independent four-hand solution constructs actual landmark and releases only that gift');
  }
  assert.equal(recipient.gift.allRevealed,true);assert.equal(recipient.canOpen,false);const audit=await req(roomPath(a)+'/audit','GET',undefined,a.token);assert.equal(audit.score.solved,3);assert.ok(!JSON.stringify(audit).includes(marker));assert.ok(!JSON.stringify(audit).includes(key));
  ws[3].socket.close();const rejoined=live(seats[3]);await rejoined.until(r=>r.gift.allRevealed);assert.equal((await getGift(a,key)).gift.chapters[2].entries[0].date,'2027-01-16');say('Recipient keepsake and four-player reconnect persist; puzzle receipt contains no gift contents');
  const solo=await create('World solo','Fictional future');let sr=solo.room;sr=(await move(solo.session,sr,{type:'gift-save',draft:draft('future','PRIVATE fallback invitation')})).room;sr=(await move(solo.session,sr,{type:'gift-seal'})).room;const sk=sr.gift.recipientKey;
  const opened=await getGift(solo.session,sk,'POST');assert.equal(opened.openedEarly,true);assert.equal(opened.gift.allRevealed,true);assert.equal(opened.gift.chapters[2].entries[0].message,'PRIVATE fallback invitation');const still=await read(solo.session);assert.equal(still.phase,'lobby');assert.equal(still.score.solved,0);assert.equal(still.gift.chapters[2].entries.length,0);
  await getGift(solo.session,sk,'DELETE');assert.equal((await read(solo.session)).gift,undefined);await getGift(solo.session,sk,'GET',401);say('Independent recipient opening and recipient-controlled purge, without fabricated game completion');
  const demo=await create('World demo','Demo',{demo:true});assert.equal(demo.room.gift.fictional,true);assert.equal(demo.room.gift.chapters[0].entries.length,0);let dr=demo.room;for(let i=0;i<4;i++)dr=(await move(demo.session,dr,{type:'gift-demo-guide'})).room;assert.equal(dr.demoHands.filter(h=>h.revealed).length,3);dr=(await move(demo.session,dr,{type:'check'})).room;assert.equal(dr.gift.chapters[0].status,'revealed');assert.ok(dr.gift.chapters[0].entries[0].author.includes('fictional'));say('Honest fictional guided demo reaches a genuine puzzle reveal');
}
let failed=false;try{await main()}catch(e){failed=true;console.error('FAIL:',e.message)}finally{for(const ws of sockets)ws.close();for(const host of hosts){try{await req(roomPath(host),'DELETE',undefined,host.token);await req(roomPath(host),'GET',undefined,host.token,404);}catch(e){failed=true;console.error('FAIL: cleanup:',e.message);}}if(hosts.length)say('Temporary verification rooms removed');}if(failed)process.exitCode=1;else console.log('Gift World production verification complete. Reconnection and database reads verified; forced infrastructure restart and human playtesting not performed.');
