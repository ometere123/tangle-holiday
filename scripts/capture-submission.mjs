import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
const base='https://tangle-holiday.netlify.app';
const path='submission-screenshots';
await mkdir(path,{recursive:true});
const domain={shape:['square','tall','round','wide'],paper:['cranberry','mint','gold','ice'],ribbon:['cranberry','mint','gold','ice'],tag:['star','heart','tree','bell']};
const attrs=Object.keys(domain);
const space=domain.shape.flatMap(shape=>domain.paper.flatMap(paper=>domain.ribbon.flatMap(ribbon=>domain.tag.map(tag=>({shape,paper,ribbon,tag})))));
const solve=clues=>space.filter(p=>clues.every(c=>{switch(c.kind){case'is':return p[c.attribute]===c.value;case'isNot':return p[c.attribute]!==c.value;case'oneOf':return c.values.includes(p[c.attribute]);case'sameColour':return p.paper===p.ribbon;case'differentColour':return p.paper!==p.ribbon;default:throw Error('Unknown clue');}}));
async function req(url,method='GET',body,session,status=200){const r=await fetch(base+url,{method,headers:{Origin:base,...(session?{Authorization:'Bearer '+session.token}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)});assert.equal(r.status,status,method+' request failed');return r.json()}
let host,browser;
try {
  const health=await req('/api/health');assert.equal(health.giftWorld,'v1');assert.equal(health.storage,'netlify-database');
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  const home=await browser.newPage({viewport:{width:1440,height:950},deviceScaleFactor:1,reducedMotion:'reduce'});
  await home.goto(base,{waitUntil:'networkidle'});await home.getByRole('button',{name:'Make a gift',exact:true}).waitFor();await home.evaluate(()=>document.fonts.ready);await home.screenshot({path:path+'/01-home.png',animations:'disabled'});await home.close();
  const created=await req('/api/rooms','POST',{name:'Maya',recipient:'The holiday crew',mode:'cozy'},null,201);
  host=created.session;const roomPath='/api/rooms/'+host.code;
  const joined=await req(roomPath+'/join','POST',{name:'Alex'},null,201);
  const seats=[host,joined.session];let room=joined.room;
  async function read(seat){return(await req(roomPath,'GET',undefined,seat)).room}
  async function act(seat,action){room=await read(seat);room=(await req(roomPath+'/actions','POST',{action,expectedRevision:room.revision,requestId:randomUUID()},seat)).room;return room}
  const drafts=[{chapter:'past',title:'The night we got lost',message:'We laughed all the way home, even when it started raining. That is my favourite memory of us.',emblem:'heart'},{chapter:'present',title:'The official friendship award',message:'For outstanding service in terrible jokes, emergency snacks and showing up for your people.',emblem:'star'},{chapter:'future',title:'One Saturday together',message:'A picnic, hot chocolate and absolutely no work talk. A little adventure for the whole crew.',emblem:'tree',date:'2027-01-16'}];
  for(let i=0;i<3;i++)await act(seats[i%2],{type:'gift-save',draft:drafts[i]});
  await act(host,{type:'start'});
  const pages=await Promise.all(seats.map(async seat=>{const ctx=await browser.newContext({viewport:{width:1360,height:960},deviceScaleFactor:1,reducedMotion:'reduce'});await ctx.addInitScript(s=>{if(location.origin==='https://tangle-holiday.netlify.app')sessionStorage.setItem('tangle-seat',JSON.stringify(s));},seat);const page=await ctx.newPage();await page.goto(base,{waitUntil:'domcontentloaded'});await page.locator('.team-ribbon .connection:not(.waiting)').waitFor({timeout:45000});await page.evaluate(()=>document.fonts.ready);return page}));
  const views=await Promise.all(seats.map(read));assert.notDeepEqual(views[0].me.clues,views[1].me.clues);
  await pages[0].getByText('FOR YOUR EYES ONLY',{exact:true}).waitFor();await pages[1].getByText('FOR YOUR EYES ONLY',{exact:true}).waitFor();
  // Capture the first player changing a part and the other browser receiving it live.
  const key=views[0].me.controls[0];const value=domain[key].find(v=>v!==views[0].parcel[key]);
  const changeFrame=pages[1].waitForEvent('websocket',{timeout:100}).catch(()=>null); // Existing connection is already established; the live view is checked below.
  await pages[0].locator('#tab-'+key).click();
  const buttons=pages[0].locator('#control-'+key+' button');const index=domain[key].indexOf(value);
  await buttons.nth(index).click();
  await pages[1].waitForFunction(({key,value})=>{const label=value[0].toUpperCase()+value.slice(1);return [...document.querySelectorAll('.parcel-summary span')].some(el=>el.textContent.trim().toLowerCase()===label.toLowerCase());},{key,value},{timeout:15000});
  await changeFrame;
  await Promise.all(pages.map((page,i)=>page.screenshot({path:path+'/0'+(i+2)+'-live-player-'+(i+1)+'.png',animations:'disabled'})));
  console.log('PASS: Two real browser sessions connected to production and captured different private hands.');
  for(let round=0;round<3;round++){
    const current=await Promise.all(seats.map(read));const hands=current.map(v=>v.me.clues);const targets=solve(hands.flat());assert.equal(targets.length,1);for(let i=0;i<2;i++)assert.ok(solve(hands[1-i]).length>1);
    for(const attr of attrs){const owner=current.findIndex(v=>v.me.controls.includes(attr));await act(seats[owner],{type:'set',attribute:attr,value:targets[0][attr]})}
    await act(host,{type:'check'});assert.equal(room.certificate.verified,true);if(round<2)await act(host,{type:'advance'});
  }
  assert.equal(room.gift.allRevealed,true);
  await pages[0].getByText('YOUR SHARED KEEPSAKE · 3/3 LANDMARKS OPEN',{exact:true}).waitFor({timeout:30000});
  const world=pages[0].locator('.gift-world');await world.getByRole('button',{name:/Look forward/}).click();await world.screenshot({path:path+'/04-completed-gift-world.png',animations:'disabled'});
  await pages[0].getByRole('button',{name:'See how every clue mattered'}).click();await pages[0].getByRole('dialog').screenshot({path:path+'/05-puzzle-proof.png',animations:'disabled'});
  console.log('PASS: All three actual live puzzles solved; completed world and mathematical proof captured.');
} finally {if(browser)await browser.close();if(host)await req('/api/rooms/'+host.code,'DELETE',undefined,host);}
