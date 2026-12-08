import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Action, RoomView } from '../shared/types.ts';
import { CHAPTERS, CHAPTER_INFO, EMBLEMS, MAX_PHOTO_CHARS } from '../shared/gifting.ts';
import type { Chapter, GiftDraft, GiftEntry, GiftView, RecipientGift, GiftChapter } from '../shared/gifting.ts';
import type { Parcel } from '../shared/catalog.ts';
import { COLOUR_HEX, DEFAULT_PARCEL } from '../shared/catalog.ts';
import { Icon } from './ui.tsx';
import { request } from './api.ts';
import './gift-world.css';

export function giftLink(code: string, key: string) { return `${location.origin}${location.pathname}#gift=${code}.${key}`; }
function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const escape = (s: string) => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const glyph = { heart: '♥', star: '✦', tree: '♠', bell: '♪' };
function palette(parcel: Parcel | null) { const p = parcel || DEFAULT_PARCEL; return { body: COLOUR_HEX[p.paper], trim: COLOUR_HEX[p.ribbon], tag: glyph[p.tag], scaleX: p.shape === 'wide' ? 1.18 : p.shape === 'tall' ? .83 : 1, scaleY: p.shape === 'tall' ? 1.15 : p.shape === 'wide' ? .84 : 1, round: p.shape === 'round' }; }
function calendar(entry: GiftEntry) {
  if (!entry.date) return;
  const esc = (s: string) => s.replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;');
  const now = new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
  const date = entry.date.replace(/-/g,'');
  const dayAfter = new Date(entry.date+'T00:00:00Z'); dayAfter.setUTCDate(dayAfter.getUTCDate()+1);
  const end = dayAfter.toISOString().slice(0,10).replace(/-/g,'');
  download('tangle-future-memory.ics', ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Tangle//Future Memory//EN','CALSCALE:GREGORIAN','BEGIN:VEVENT',`UID:${crypto.randomUUID()}@tangle`,`DTSTAMP:${now}`,`DTSTART;VALUE=DATE:${date}`,`DTEND;VALUE=DATE:${end}`,`SUMMARY:${esc(entry.title)}`,`DESCRIPTION:${esc(entry.message+' — '+entry.author)}`,'END:VEVENT','END:VCALENDAR',''].join('\r\n'),'text/calendar;charset=utf-8');
}
export function exportKeepsake(view: GiftView) {
  if (!view.allRevealed) return;
  const sections = view.chapters.map(c => {
    const p=palette(c.parcel), info=CHAPTER_INFO[c.chapter];
    return `<details open><summary><span class="ornament" style="background:${p.body};border-color:${p.trim}">${p.tag}</span>${escape(info.name)} · ${escape(info.landmark)}</summary>${c.entries.length ? c.entries.map(e=>`<article><small>${escape(e.author)}</small><h2>${escape(e.title)}</h2>${e.guess ? `<details><summary>${escape(e.guess.question)}</summary><p>The real answer: ${escape(e.guess.answer)}.</p></details>` : ''}${e.photo && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(e.photo) ? `<img alt="Photo contributed by ${escape(e.author)}" src="${escape(e.photo)}">` : ''}<p>${escape(e.message)}</p>${e.date ? `<small>Save the date: ${escape(e.date)}</small>` : ''}</article>`).join('') : '<p>A little landmark made by your crew.</p>'}</details>`;
  }).join('');
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>A world for ${escape(view.recipient)} · Tangle</title><style>*{box-sizing:border-box}body{margin:0;background:#0f3033;color:#f5ebd6;font:17px/1.6 system-ui,sans-serif}main{max-width:760px;margin:auto;padding:36px 20px}header{text-align:center;margin:30px 0}h1,h2{font-family:Georgia,serif;line-height:1.2}h1{font-size:clamp(2rem,7vw,4rem)}details{background:#fcf3df;color:#183b36;border-radius:16px;margin:14px 0;padding:18px}summary{cursor:pointer;font-weight:bold}article{border-top:1px solid #d9c8a5;margin-top:14px;padding-top:10px}article p{white-space:pre-wrap;overflow-wrap:anywhere}img{max-width:100%;width:360px;border-radius:12px;display:block;margin:10px 0}small{color:#547066}.ornament{display:inline-grid;place-items:center;margin-right:12px;width:44px;height:44px;border:4px solid;border-radius:12px;color:#143e36;font-size:24px}footer{text-align:center;color:#ddcba2;font-size:14px}</style><main><header><p>✦ TANGLE · MADE TOGETHER ✦</p><h1>A world for ${escape(view.recipient)}</h1><p>${view.fictional ? 'A fictional demonstration gift.' : 'A little world made by your people.'}</p></header>${sections}<footer>Made with Tangle. This offline keepsake contains the revealed contributions, not the private access link. Keep it somewhere safe.</footer></main></html>`;
  download('tangle-keepsake.html',html,'text/html;charset=utf-8');
}
async function smallPhoto(file: File): Promise<string> {
  if (file.size > 8_000_000 || !['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Choose a JPG, PNG or WebP photo under 8 MB.');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image(); image.src=url; await image.decode();
    if (!image.width || !image.height || image.width*image.height>40_000_000) throw new Error('That photo is too large to process safely.');
    const canvas=document.createElement('canvas'); const ctx=canvas.getContext('2d'); if (!ctx) throw new Error('Photo processing is unavailable.');
    for (const size of [360,280,220,160]) {
      const scale=Math.min(1,size/Math.max(image.width,image.height)); canvas.width=Math.max(1,Math.round(image.width*scale)); canvas.height=Math.max(1,Math.round(image.height*scale));
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
      for (const q of [.75,.55,.38]) { const data=canvas.toDataURL('image/jpeg',q); if (data.length<=MAX_PHOTO_CHARS) return data; }
    }
    throw new Error('This photo cannot fit in a small keepsake. Try another.');
  } finally { URL.revokeObjectURL(url); }
}
function DraftForm({ chapter, initial, busy, act }: { chapter: Chapter; initial?: GiftDraft; busy: boolean; act: (a: Action) => Promise<boolean> }) {
  const [title,setTitle]=useState(initial?.title||''); const [message,setMessage]=useState(initial?.message||'');
  const [emblem,setEmblem]=useState<GiftDraft['emblem']>(initial?.emblem||'heart'); const [photo,setPhoto]=useState(initial?.photo||'');
  const [quiz,setQuiz]=useState(!!initial?.guess); const [question,setQuestion]=useState(initial?.guess?.question||''); const [answer,setAnswer]=useState(initial?.guess?.answer||''); const [decoy,setDecoy]=useState(initial?.guess?.decoy||'');
  const [date,setDate]=useState(initial?.date||''); const [photoBusy,setPhotoBusy]=useState(false); const [notice,setNotice]=useState('');
  async function submit(e: FormEvent) {
    e.preventDefault(); setNotice('');
    const draft: GiftDraft={chapter,title,message,emblem,...(photo?{photo}:{}),...(chapter==='past'&&quiz?{guess:{question,answer,decoy}}:{}),...(chapter==='future'&&date?{date}:{})};
    if(await act({type:'gift-save',draft}))setNotice('Saved privately. Only you can see this until the chapter opens.');
  }
  return <form className="gift-draft" onSubmit={submit}>
    <p className="gift-muted">{CHAPTER_INFO[chapter].description}</p>
    <label>Title<input className="text-input" value={title} onChange={e=>setTitle(e.target.value)} maxLength={64} required placeholder={CHAPTER_INFO[chapter].prompt}/></label>
    <label>Your contribution<textarea value={message} onChange={e=>setMessage(e.target.value)} maxLength={600} required rows={4} placeholder="Something only you could give…"/></label><small>{message.length}/600</small>
    <fieldset className="gift-emblems"><legend>Your emblem</legend>{EMBLEMS.map(e=><button key={e} type="button" aria-label={e} aria-pressed={emblem===e} onClick={()=>setEmblem(e)}><Icon name={e} size={22}/></button>)}</fieldset>
    <label className="gift-photo-label">Optional small photo<input type="file" accept="image/jpeg,image/png,image/webp" disabled={photoBusy||busy} onChange={async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;setPhotoBusy(true);setNotice('');try{setPhoto(await smallPhoto(file));setNotice('Photo ready. Save to add it.');}catch(error){setNotice(error instanceof Error?error.message:'Could not process photo.');}finally{setPhotoBusy(false);}}}/></label>
    {photo&&<div className="gift-photo-preview"><img src={photo} alt="Your attached photo"/><button type="button" className="text-button" onClick={()=>setPhoto('')}>Remove photo</button></div>}
    {chapter==='past'&&<><label className="gift-checkbox"><input type="checkbox" checked={quiz} onChange={e=>setQuiz(e.target.checked)}/> Add a playful memory question</label>{quiz&&<div className="gift-quiz-fields"><label>Question<input value={question} onChange={e=>setQuestion(e.target.value)} maxLength={100} required placeholder="What did we eat that night?"/></label><label>Real answer<input value={answer} onChange={e=>setAnswer(e.target.value)} maxLength={80} required/></label><label>Funny decoy<input value={decoy} onChange={e=>setDecoy(e.target.value)} maxLength={80} required/></label></div>}</>}
    {chapter==='future'&&<label>Optional date for the experience<input type="date" value={date} onChange={e=>setDate(e.target.value)} min="2020-01-01" max="2099-12-31"/></label>}
    <div className="gift-actions"><button className="button button-green" type="submit" disabled={busy||photoBusy||!title.trim()||!message.trim()}><Icon name="lock" size={17}/> {initial?'Update private gift':'Save private gift'}</button>{initial&&<button type="button" className="text-button" disabled={busy} onClick={async()=>{if(await act({type:'gift-remove',chapter})){setTitle('');setMessage('');setPhoto('');setQuiz(false);setDate('');setNotice('Contribution removed.');}}}>Remove saved gift</button>}</div>
    {notice&&<p className="gift-muted" role="status">{notice}</p>}
  </form>;
}
export function GiftEditor({ room, busy, act }: { room: RoomView; busy: boolean; act: (a: Action)=>Promise<boolean> }) {
  const [chapter,setChapter]=useState<Chapter>('past'); const [copied,setCopied]=useState(false); const [confirmSeal,setConfirmSeal]=useState(false);
  const g=room.gift; if(!g)return null;
  const total=g.chapters.reduce((n,c)=>n+c.count,0);
  return <section className="gift-editor" aria-label="Private gift contributions">
    <span className="gift-kicker">THE WORLD YOU'LL MAKE</span><h2>A world for {g.recipient}</h2><p>{g.sealed?'Your contributions are sealed. The game will reveal them chapter by chapter.':'Add one little gift in any or all chapters. Each friend can add their own. You can also just help build.'}</p>
    <div className="gift-chapter-tabs">{g.chapters.map(c=><button key={c.chapter} type="button" aria-pressed={chapter===c.chapter} onClick={()=>setChapter(c.chapter)}><strong>{CHAPTER_INFO[c.chapter].name}</strong><small>{c.count} {g.sealed?'sealed':'saved'} contribution{c.count!==1?'s':''}</small></button>)}</div>
    {!g.sealed?<><DraftForm key={`${room.code}:${chapter}`} chapter={chapter} initial={g.mine.find(e=>e.chapter===chapter)} busy={busy} act={act}/><p className="gift-muted">Once sealed, entries are visible to your invited crew as chapters open and to the private recipient. Don’t include passwords, payment details or anything you don't want the crew to read. You can remove your own entry before sealing.</p>{room.me.isHost&&(confirmSeal?<div className="gift-sealed"><div><p>Seal every saved contribution? This locks edits for the whole crew. You can still invite wrappers and play later.</p><div className="gift-actions"><button className="button button-green" disabled={busy||!total} onClick={()=>void act({type:'gift-seal'})}>Confirm seal</button><button type="button" className="text-button" onClick={()=>setConfirmSeal(false)}>Cancel</button></div></div></div>:<button type="button" className="button button-outline full-width" disabled={busy||!total} onClick={()=>setConfirmSeal(true)}><Icon name="lock"/>Seal for delivery now</button>)}</>:<div className="gift-sealed"><Icon name="lock"/><span>{total} contribution{total!==1?'s':''} sealed. No more editing.</span></div>}
    {g.recipientKey&&<div className="gift-private-link"><strong>Private recipient link</strong><p>Share only with the recipient. They may open without playing; the link can also delete hosted gift contents.</p><input readOnly aria-label="Private recipient link" value={giftLink(room.code,g.recipientKey)} onFocus={e=>e.target.select()}/><div className="gift-actions"><button className="button button-green" type="button" onClick={async()=>{try{await navigator.clipboard.writeText(giftLink(room.code,g.recipientKey!));setCopied(true);}catch{setCopied(false);}}}><Icon name="copy"/>{copied?'Copied':'Copy private link'}</button><a className="text-button" href={giftLink(room.code,g.recipientKey)} target="_blank" rel="noreferrer">Open recipient view</a></div></div>}
  </section>;
}
function Landmark({ c, index }: {c: GiftChapter;index:number}) {
  const x=[145,360,575][index]!, y=249; const p=palette(c.parcel), locked=c.status==='locked';
  return <g transform={`translate(${x} ${y}) scale(${p.scaleX} ${p.scaleY})`} opacity={locked?.22:1}>
    {index===0?<g><ellipse cy="6" rx="82" ry="14" fill="#0d3438" opacity=".28"/><rect x="-61" y="-103" width="122" height="105" rx={p.round?25:5} fill={p.body}/><path d="M-79-101 0-166 79-101Z" fill={p.trim}/><path d="M-81-102 0-171 81-102" stroke="#fcf3e6" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" fill="none"/><rect x="-16" y="-45" width="32" height="48" rx="5" fill="#204945"/><rect x="-43" y="-83" width="25" height="27" rx="3" fill="#ffdb80"/><rect x="18" y="-83" width="25" height="27" rx="3" fill="#ffdb80"/><path d="M-31-83v27M31-83v27M-43-69h25M18-69h25" stroke="#204945" strokeWidth="2.5"/><text x="0" y="-112" textAnchor="middle" fill="#183c37" fontSize="23">{p.tag}</text></g>:index===1?<g><ellipse cy="7" rx="80" ry="14" fill="#0d3438" opacity=".28"/><rect x="-10" y="-26" width="20" height="32" rx="4" fill="#976b4c"/><path d="M0-184-60-103h29l-46 51h30L-91-10H91L47-52h30L31-103h29Z" fill={p.body}/><path d="M-37-93Q11-75 46-59M-61-39Q-4-9 64-39" stroke={p.trim} strokeWidth="9" strokeLinecap="round" fill="none"/><g fill="#fff2bf">{[-48,-14,31,55,-22,12].map((ox,i)=><circle key={i} cx={ox} cy={-25-i%3*35} r="7"/>)}</g><text x="0" y="-173" textAnchor="middle" fontSize="34" fill="#fff3c5">{p.tag}</text></g>:<g><ellipse cy="5" rx="69" ry="14" fill="#0d3438" opacity=".28"/><rect x="-8" y="-112" width="16" height="114" rx="5" fill="#a58258"/><rect x="-55" y="-158" width="110" height="100" rx={p.round?45:14} fill={p.body} stroke={p.trim} strokeWidth="8"/><path d="M-62-161 0-190 62-161Z" fill={p.trim}/><rect x="-28" y="-136" width="56" height="55" rx="16" fill="#fff2b3"/><path d="M0-131v46M-25-108h50" stroke="#b99563" strokeWidth="4"/><text x="0" y="-90" fontSize="24" textAnchor="middle" fill="#80592e">{p.tag}</text><path d="M-30-60h60" stroke={p.trim} strokeWidth="10" strokeLinecap="round"/></g>}
    {locked&&<g transform="translate(0 -45)"><circle r="24" fill="#153b39"/><rect x="-8" y="-3" width="16" height="13" rx="2" fill="#f5e4be"/><path d="M-5-3v-5a5 5 0 0 1 10 0v5" fill="none" stroke="#f5e4be" strokeWidth="3"/></g>}
  </g>;
}
export function ChapterPreview({view,chapter}:{view:GiftView;chapter:Chapter}) {
  const index=CHAPTERS.indexOf(chapter); const c=view.chapters[index]!; const cx=[145,360,575][index]!;
  return <svg className="gift-landmark-preview" viewBox={`${cx-135} 28 270 270`} role="img" aria-label={`${CHAPTER_INFO[chapter].landmark} — ${c.parcel ? `${c.parcel.shape}, ${c.parcel.paper} body, ${c.parcel.ribbon} trim, ${c.parcel.tag} emblem` : 'still wrapped'}`}>
    <rect x={cx-135} y="28" width="270" height="270" rx="28" fill="#174650"/><circle cx={cx+85} cy="66" r="20" fill="#eac77c"/>
    <path d={`M${cx-135} 240 Q${cx} 215 ${cx+135} 240V298H${cx-135}Z`} fill="#dce6df"/>
    {Array.from({length:17},(_,i)=><circle key={i} className="gift-snow" cx={cx-125+(i*61)%250} cy={40+(i*41)%180} r={i%3===0?2:1} fill="#fff" opacity=".72"/>)}
    <Landmark c={c} index={index}/>
  </svg>;
}
function Scene({view}:{view:GiftView}) {
  return <div className="gift-scene"><svg viewBox="0 0 720 330" role="img" aria-label="Snowy miniature world. The house, tree and lantern change with the shared puzzle controls.">
    <rect width="720" height="330" rx="24" fill="#133c46"/><circle cx="610" cy="62" r="28" fill="#f8dda4"/><circle cx="623" cy="52" r="28" fill="#133c46"/>
    <path d="M0 190 115 83 230 192 320 75 465 205 560 113 720 195V330H0Z" fill="#285c62"/><path d="M0 228Q130 190 280 224T530 211T720 226V330H0Z" fill="#c3d9d8"/><path d="M0 259Q140 216 280 268T560 246T720 270V330H0Z" fill="#f0eee1"/><path d="M55 292Q180 264 300 293T570 282T695 300" stroke="#c3d7cc" strokeWidth="6" strokeDasharray="3 14" fill="none" strokeLinecap="round"/>
    {Array.from({length:36},(_,i)=><circle className="gift-snow" key={i} cx={(i*71+23)%720} cy={(i*43+7)%260} r={i%4===0?2.3:1.4} fill="#fff" opacity=".64" style={{animationDelay:`${i%6}s`}}/>)}
    {view.chapters.map((c,i)=><Landmark key={c.chapter} c={c} index={i}/>)}
    <rect x="250" y="294" width="220" height="23" rx="11" fill="#143d3c"/><text x="360" y="310" textAnchor="middle" fontSize="12" fontWeight="bold" letterSpacing="2" fill="#f8e5b4">MADE TOGETHER</text>
  </svg></div>;
}
function Entry({entry}:{entry:GiftEntry}) {
  const [guess,setGuess]=useState<string|null>(null);
  const g=entry.guess, show=!g||guess!==null; const options=g?([...entry.id].reduce((n,c)=>n+c.charCodeAt(0),0)%2?[g.decoy,g.answer]:[g.answer,g.decoy]):[];
  return <article className="gift-entry"><span className="gift-entry-author"><Icon name={entry.emblem} size={19}/>{entry.author}</span><h3>{entry.title}</h3>
    {g&&!show&&<div className="gift-memory-quiz"><strong>{g.question}</strong><div>{options.map(option=><button key={option} type="button" className="button button-outline" onClick={()=>setGuess(option)}>{option}</button>)}</div><button className="text-button" type="button" onClick={()=>setGuess('skip')}>Just reveal the memory</button></div>}
    {show&&<>{g&&<p className="gift-answer" role="status">{guess==='skip'?'The answer':guess===g.answer?'You remembered!':'A little memory surprise'}: {g.answer}.</p>}{entry.photo&&<img src={entry.photo} alt={`Photo contributed by ${entry.author}`} loading="lazy"/>}<p className="gift-entry-message">{entry.message}</p>{entry.date&&<button className="button button-outline" onClick={()=>calendar(entry)}><Icon name="clock"/>Save {entry.date} to calendar</button>}</>}
  </article>;
}
function playMusic(view:GiftView) {
  const context=new AudioContext(); const notes=[261.63,293.66,329.63,392,440,523.25]; const colours=['cranberry','mint','gold','ice']; const shapes=['square','wide','tall','round'];
  void context.resume().then(()=>{view.chapters.forEach((chapter,i)=>{const p=chapter.parcel||DEFAULT_PARCEL;const motif=[notes[(colours.indexOf(p.paper)+i)%6]!,notes[(shapes.indexOf(p.shape)+i+2)%6]!,notes[(colours.indexOf(p.ribbon)+i+3)%6]!];motif.forEach((frequency,j)=>{const at=context.currentTime+.1+i*.86+j*.23;const osc=context.createOscillator(),gain=context.createGain();osc.type='sine';osc.frequency.value=frequency;gain.gain.setValueAtTime(.001,at);gain.gain.exponentialRampToValueAtTime(.14,at+.03);gain.gain.exponentialRampToValueAtTime(.001,at+.65);osc.connect(gain);gain.connect(context.destination);osc.start(at);osc.stop(at+.68);});});setTimeout(()=>void context.close().catch(()=>{}),3700);}).catch(()=>void context.close().catch(()=>{}));
}
export function GiftWorld({view, activeChapter, compact=false}:{view:GiftView;activeChapter?:Chapter;compact?:boolean}) {
  const [selected,setSelected]=useState<Chapter>(activeChapter||view.chapters.find(c=>c.status==='revealed')?.chapter||'past');
  useEffect(()=>{if(activeChapter)setSelected(activeChapter)},[activeChapter]);
  const current=view.chapters.find(c=>c.chapter===selected)!;
  const opened=view.chapters.filter(c=>c.status==='revealed').length;
  return <section className={`gift-world ${compact?'gift-world-compact':''}`} aria-label="Interactive keepsake world"><div className="gift-world-heading"><span className="gift-kicker">{view.fictional?'FICTIONAL DEMO · ':'YOUR SHARED KEEPSAKE · '}{opened}/3 LANDMARKS OPEN</span><h2>A world for {view.recipient}</h2><p>{view.allRevealed?'Three little gifts. One world. Explore what your people made.':'Your wrapping tools shape the landmarks. Each completed parcel opens another piece of the story.'}</p></div><Scene view={view}/>
    <div className="gift-chapter-tabs" role="group" aria-label="Explore the landmarks">{view.chapters.map(c=><button key={c.chapter} type="button" aria-pressed={c.chapter===selected} onClick={()=>setSelected(c.chapter)}><Icon name={c.status==='revealed'?'check':c.status==='building'?'spark':'lock'} size={17}/><strong>{CHAPTER_INFO[c.chapter].name}</strong><small>{c.status==='revealed'?`${c.count} gift${c.count!==1?'s':''}`:c.status==='building'?'Building now':'Still wrapped'}</small></button>)}</div>
    <div className="gift-chapter-content"><h3>{CHAPTER_INFO[selected].landmark}</h3>{current.status==='revealed'?(current.entries.length?current.entries.map(e=><Entry key={e.id} entry={e}/>):<p>This little landmark was made by your crew. No personal notes were added to this chapter.</p>):<p>{current.status==='building'?'Watch the landmark change as the team works on the current parcel. Its contributions remain wrapped.':'The contents are still sealed on the server.'}</p>}</div>
    {view.allRevealed&&<div className="gift-world-finale"><h3>Keep this little world.</h3><p>Download an offline interactive keepsake with all revealed notes and photos. No sign-in or internet needed to reopen the file.</p><div className="gift-actions"><button className="button button-green" onClick={()=>exportKeepsake(view)}><Icon name="download"/>Save keepsake</button><button className="button button-outline" onClick={()=>{try{playMusic(view)}catch{/* optional */}}}><Icon name="sound"/>Play our music box</button></div><small>Hosted gift available until {new Date(view.expiresAt).toLocaleDateString()}. An offline copy is yours to keep.</small></div>}
  </section>;
}
export function GiftDeliveryLink({room}:{room:RoomView}) {
  const [copied,setCopied]=useState(false); const key=room.gift?.recipientKey;
  if(!key||room.demo)return null;
  return <div className="gift-delivery-link"><div><strong>Give this world to {room.gift!.recipient}</strong><p>Send the private recipient link. They can open it even without the crew.</p></div><div className="gift-actions"><button className="button button-outline" onClick={async()=>{try{await navigator.clipboard.writeText(giftLink(room.code,key));setCopied(true);}catch{setCopied(false);}}}><Icon name="copy"/>{copied?'Copied':'Copy gift link'}</button><a className="text-button" href={giftLink(room.code,key)} target="_blank" rel="noreferrer">Recipient view</a></div><input readOnly aria-label="Gift delivery link" value={giftLink(room.code,key)} onFocus={e=>e.target.select()}/></div>;
}
export function RecipientPage({code,accessKey}:{code:string;accessKey:string}) {
  const [data,setData]=useState<RecipientGift|null>(null); const [error,setError]=useState(''); const [busy,setBusy]=useState(false); const [deleted,setDeleted]=useState(false); const [confirmDelete,setConfirmDelete]=useState(false); const generation=useRef(0);
  const path=`/api/rooms/${code}/gift`;
  useEffect(()=>{let disposed=false;const tick=async()=>{const n=generation.current;try{const result=await request<RecipientGift>(path,undefined,{code,token:accessKey});if(!disposed&&n===generation.current){setData(current=>current&&current.gift.revision>result.gift.revision?current:result);setError('');}}catch(e){if(!disposed&&n===generation.current){setError(e instanceof Error?e.message:'Could not open this gift.');setData(null);}}};if(!deleted){void tick();const timer=setInterval(()=>void tick(),8000);return()=>{disposed=true;clearInterval(timer);};}},[code,accessKey,path,deleted]);
  async function change(method:'POST'|'DELETE') { const n=++generation.current;setBusy(true);setError('');try{const result=await request<RecipientGift>(path,method==='POST'?{}:undefined,{code,token:accessKey},method);if(n===generation.current){if(method==='DELETE'){setDeleted(true);setData(null);}else setData(current=>current&&current.gift.revision>result.gift.revision?current:result);}}catch(e){if(n===generation.current)setError(e instanceof Error?e.message:'Could not update this gift.');}finally{if(n===generation.current)setBusy(false);}}
  return <main className="recipient-page"><div className="recipient-heading"><a className="brand" href={location.pathname}><span className="brand-bow"><Icon name="bow" size={33}/></span><span>tangle<span className="brand-period">.</span></span></a><span className="gift-kicker">A PRIVATE DELIVERY</span></div>{deleted?<section className="recipient-panel"><h1>Gift removed.</h1><p>The hosted contributions and photos have been deleted. Any offline copies saved earlier remain with their owners.</p><a className="button button-green" href={location.pathname}>Make a new gift</a></section>:<>{error&&<p className="recipient-error" role="alert">{error}</p>}{!data&&!error&&<p role="status">Opening the gift…</p>}{data&&<><div className="recipient-intro"><span className="gift-kicker">SOME GIFTS TAKE ALL OF US</span><h1>For {data.gift.recipient}.</h1><p>{data.openedEarly?'Opened at your request. No puzzle score or completion is claimed.':'Your people made something just for you. Explore the chapters as they open.'}</p>{data.canOpen&&<div className="recipient-open"><strong>Your gift is yours, whether you play or not.</strong><p>Wait for the crew’s next parcel, or reveal everything now.</p><button className="button button-red" disabled={busy} onClick={()=>void change('POST')}><Icon name="unlock"/> {busy?'Opening…':'Open my gift now'}</button></div>}</div><GiftWorld view={data.gift}/><div className="recipient-delete"><p>This private link grants access to the gift and its deletion. Keep it private.</p>{confirmDelete?<><p>Delete the hosted gift for everyone? Offline copies cannot be recalled.</p><button className="button button-red" disabled={busy} onClick={()=>void change('DELETE')}>Delete hosted gift</button><button className="text-button" onClick={()=>setConfirmDelete(false)}>Cancel</button></>:<button className="text-button" onClick={()=>setConfirmDelete(true)}>Remove my hosted gift</button>}</div></>}</>}</main>;
}
