import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
const base = new URL(process.env.TANGLE_URL || 'https://tangle-holiday.netlify.app');
assert.equal(base.protocol, 'https:');
const endpoint = path => new URL(path, base);
const domain = {shape:['square','tall','round','wide'],paper:['cranberry','mint','gold','ice'],ribbon:['cranberry','mint','gold','ice'],tag:['star','heart','tree','bell']};
const attrs = Object.keys(domain);
const space = domain.shape.flatMap(shape => domain.paper.flatMap(paper => domain.ribbon.flatMap(ribbon => domain.tag.map(tag => ({shape,paper,ribbon,tag})))));
const solutions = clues => space.filter(p => clues.every(c => {
  switch(c.kind) {
    case 'is': return p[c.attribute] === c.value;
    case 'isNot': return p[c.attribute] !== c.value;
    case 'oneOf': return c.values.includes(p[c.attribute]);
    case 'sameColour': return p.paper === p.ribbon;
    case 'differentColour': return p.paper !== p.ribbon;
    default: throw new Error('Unknown clue predicate');
  }
}));
const equalParcel = (a,b) => attrs.every(k=>a[k]===b[k]);
const say = (label) => console.log('PASS: '+label);
async function request(path, method='GET', body, session, expected=200) {
  const response = await fetch(endpoint(path), {
    method, headers:{Origin:base.origin,'Cache-Control':'no-cache',...(body===undefined?{}:{'Content-Type':'application/json'}),...(session?{Authorization:'Bearer '+session.token}:{})},
    body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)
  });
  assert.equal(response.status,expected,method+' '+path.replace(/rooms\/[A-Z2-9]{6}/,'rooms/[test-room]')+' status');
  return response.json();
}
const roomPath = s => '/api/rooms/'+s.code;
const read = async s => (await request(roomPath(s),'GET',undefined,s)).room;
const move = async (s, room, action, expected=200, requestId=randomUUID()) => request(roomPath(s)+'/actions','POST',{action,expectedRevision:room.revision,requestId},s,expected);
const sessions = [], sockets = [];
async function create(body) {
  const result=await request('/api/rooms','POST',body,undefined,201);
  sessions.push(result.session);
  return result;
}
function live(session) {
  const url = endpoint('/api/live'); url.protocol='wss:';
  const ws = new WebSocket(url);
  sockets.push(ws);
  let current, failure;
  ws.addEventListener('open',()=>ws.send(JSON.stringify({type:'auth',...session})));
  ws.addEventListener('message',e=>{
    const event=JSON.parse(e.data);
    if(event.type==='state') current=event.room;
    else if(event.type==='error') failure=event.code;
  });
  ws.addEventListener('error',()=>{failure='socket_error'});
  ws.addEventListener('close',()=>{failure ||= 'socket_closed'});
  return {ws,async until(predicate) {
    for(let i=0;i<100;i++){
      if(failure)throw new Error('Live transport: '+failure);
      if(current&&predicate(current))return current;
      await sleep(100);
    }
    throw new Error('Timed out waiting for WebSocket state');
  }};
}
async function main() {
  // Retry only the read-only health check while Netlify builds.
  let health;
  for(let i=0;i<36;i++){
    try{health=await request('/api/health');if(health.ok&&health.storage==='netlify-database'&&health.environment==='netlify')break;}catch{}
    if(i===35)throw new Error('Production health endpoint not ready');
    await sleep(10000);
  }
  assert.equal(health.primitive,'Netlify Server'); assert.equal(health.transport,'WebSocket');
  say('Netlify Server health and production database adapter');
  const root=await fetch(base,{signal:AbortSignal.timeout(20000)});
  assert.equal(root.status,200); const html=await root.text();
  assert.match(html,/<title>Tangle/);
  const asset=html.match(/<script[^>]*src="([^"]+\.js)"[^>]*>/);
  assert.ok(asset,'Built JavaScript asset missing');
  const js=await fetch(endpoint(asset[1]),{signal:AbortSignal.timeout(20000)});
  assert.equal(js.status,200);assert.match(js.headers.get('content-type')||'',/javascript/);
  say('Public HTML and built JavaScript available');
  const host=await create({name:'Smoke Host',mode:'cozy'});
  const a=host.session;
  const guest=await request(roomPath(a)+'/join','POST',{name:'Smoke Guest'},undefined,201);
  const b=guest.session;
  let room=(await move(a,guest.room,{type:'start'})).room;
  const la=live(a),lb=live(b);
  let av=await la.until(r=>r.revision>=room.revision);
  let bv=await lb.until(r=>r.revision>=room.revision&&r.players.filter(p=>p.connected).length===2);
  assert.notDeepEqual(av.me.clues,bv.me.clues);
  for(const view of [av,bv]){
    assert.equal(view.certificate,null);
    assert.equal(view.demoHands.length,0);
    const serialized=JSON.stringify(view);
    for(const secret of ['"solution":','"puzzles":','"tokenHash":','"seed":',a.token,b.token])assert.ok(!serialized.includes(secret));
  }
  assert.deepEqual([...av.me.controls,...bv.me.controls].sort(),[...attrs].sort());
  const denied=await move(a,room,{type:'set',attribute:bv.me.controls[0],value:domain[bv.me.controls[0]][0]},403);
  assert.equal(denied.error.code,'not_your_control');
  const locked=await request(roomPath(a)+'/audit','GET',undefined,a,409);
  assert.equal(locked.error.code,'audit_locked');
  say('Two independent seats, private clues, control enforcement and locked receipt');
  const attribute=av.me.controls[0], value=domain[attribute].find(x=>x!==room.parcel[attribute]);
  room=(await move(a,room,{type:'set',attribute,value})).room;
  await lb.until(r=>r.revision>=room.revision&&r.parcel[attribute]===value);
  lb.ws.close();
  const reconnected=live(b);
  await reconnected.until(r=>r.revision>=room.revision&&r.parcel[attribute]===value);
  const persisted=await read(b);
  assert.equal(persisted.parcel[attribute],value);assert.equal(persisted.revision,room.revision);
  say('WebSocket synchronization, reconnect and database-backed read after write');
  const requestId=randomUUID(), before=room;
  room=(await move(a,before,{type:'chat',text:'Production check'},200,requestId)).room;
  const repeated=(await move(a,before,{type:'chat',text:'Production check'},200,requestId)).room;
  assert.equal(repeated.revision,room.revision);
  assert.equal(repeated.chat.filter(m=>m.text==='Production check').length,1);
  const stale=await move(b,before,{type:'chat',text:'Stale test'},409);
  assert.equal(stale.error.code,'stale_revision');
  say('Idempotency and stale revision protection');
  for(let round=1;round<=3;round++){
    av=await read(a);bv=await read(b);room=av;
    const hands=[av.me.clues,bv.me.clues];
    const candidates=solutions(hands.flat());
    assert.equal(candidates.length,1);
    for(let omitted=0;omitted<2;omitted++)assert.ok(solutions(hands[1-omitted]).length>1);
    for(const key of attrs){
      const owner=av.me.controls.includes(key)?a:b;
      room=(await move(owner,room,{type:'set',attribute:key,value:candidates[0][key]})).room;
    }
    room=(await move(a,room,{type:'check'})).room;
    assert.equal(room.certificate.verified,true);
    assert.equal(room.certificate.solutionCount,1);
    assert.equal(room.phase,round===3?'complete':'round-complete');
    say('Round '+round+': independent solution, essential clue hands and accepted parcel');
    if(round<3)room=(await move(a,room,{type:'advance'})).room;
  }
  const proof=await request(roomPath(a)+'/audit','GET',undefined,a);
  assert.equal(proof.rounds.length,3);assert.equal(proof.score.solved,3);
  for(const round of proof.rounds){
    const p=round.puzzle, hands=p.hands.map(h=>h.clues);
    const candidates=solutions(hands.flat());assert.equal(candidates.length,1);
    assert.ok(equalParcel(candidates[0],p.solution));
    assert.deepEqual(hands.map((_,i)=>solutions(hands.filter((_,j)=>i!==j).flat()).length),p.withoutHand);
    assert.ok(p.withoutHand.every(n=>n>1));assert.equal(round.solved,true);
  }
  for(const secret of [a.token,b.token,'Smoke Host','Smoke Guest','tokenHash'])assert.ok(!JSON.stringify(proof).includes(secret));
  say('Completed receipt independently validates all three puzzles and omits credentials and nicknames');
  const demo=await create({name:'Smoke Solo',demo:true,mode:'rush'});
  assert.equal(demo.room.phase,'playing');assert.equal(demo.room.players.length,1);
  assert.equal(demo.room.deadlineAt-demo.room.startedAt,120000);
  assert.deepEqual([...demo.room.me.controls].sort(),[...attrs].sort());
  assert.ok(demo.room.demoHands.every(h=>!h.revealed&&h.clues.length===0));
  const revealed=(await move(demo.session,demo.room,{type:'demo-clue',playerIndex:1})).room;
  assert.ok(revealed.demoHands[0].revealed&&revealed.demoHands[0].clues.length);
  const hinted=(await move(demo.session,revealed,{type:'hint'})).room;assert.equal(hinted.hints.length,1);
  say('Solo practice, helper disclosure, hint and authoritative Rush deadline');
  const deniedDelete=await request(roomPath(b),'DELETE',undefined,b,403);assert.equal(deniedDelete.error.code,'host_only');
  say('Host-only room deletion');
}
let failed=false;
try{await main()}catch(error){failed=true;console.error('FAIL:',error.message)}
finally{
  for(const socket of sockets)socket.close();
  for(const session of sessions){
    try{
      const result=await request(roomPath(session),'DELETE',undefined,session);
      assert.equal(result.deleted,true);
      await request(roomPath(session),'GET',undefined,session,404);
      say('Temporary test room removed and absent on subsequent read');
    }catch(error){failed=true;console.error('FAIL: test room cleanup:',error.message)}
  }
}
if(failed)process.exitCode=1;
else console.log('Production smoke test complete. Persistence checked across requests and reconnects, not a forced server restart.');
