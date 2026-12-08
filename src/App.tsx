import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { Action, Audit, RoomResponse, RoomView, Session } from '../shared/types.ts';
import type { Attribute, Parcel } from '../game/puzzle.ts';
import { request, RequestError, readSession, keepSession, sendAction } from './api.ts';
import { Gift, Icon, Confetti, COLOURS, LABELS, DEFAULT_PARCEL } from './ui.tsx';
import { GiftEditor, GiftWorld, GiftDeliveryLink, RecipientPage, ChapterPreview } from './GiftWorld.tsx';
import { CHAPTERS, CHAPTER_INFO } from '../shared/gifting.ts';

type ModalName = 'create' | 'join' | 'how' | 'privacy' | 'proof' | 'leave' | null;
const ATTRS: Attribute[] = ['shape', 'paper', 'ribbon', 'tag'];
const VALUES: Record<Attribute, string[]> = { shape: ['square','tall','round','wide'], paper: ['cranberry','mint','gold','ice'], ribbon: ['cranberry','mint','gold','ice'], tag: ['star','heart','tree','bell'] };
const ATTR_ICON: Record<Attribute, string> = { shape: 'box', paper: 'paper', ribbon: 'bow', tag: 'tag' };
const HELPER_NAMES = ['Pip', 'Clover', 'Merry', 'Juniper'];
const INTRO_PARCELS: Parcel[] = [{ shape: 'tall', paper: 'mint', ribbon: 'cranberry', tag: 'heart' }, DEFAULT_PARCEL, { shape: 'round', paper: 'ice', ribbon: 'gold', tag: 'tree' }];

function Modal({ title, children, onClose, wide = false }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement;
    const el = ref.current;
    (el?.querySelector<HTMLElement>('input') || el?.querySelector<HTMLElement>('button'))?.focus();
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && el) {
        const nodes = [...el.querySelectorAll<HTMLElement>('button:not(:disabled), input, a[href], select, textarea, [tabindex="0"]')].filter(n => n.offsetParent !== null);
        if (e.shiftKey && document.activeElement === nodes[0]) { e.preventDefault(); nodes.at(-1)?.focus(); }
        else if (!e.shiftKey && document.activeElement === nodes.at(-1)) { e.preventDefault(); nodes[0]?.focus(); }
      }
    };
    document.addEventListener('keydown', handler);
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', handler); document.body.style.overflow = oldOverflow; before?.focus(); };
  }, [onClose]);
  return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><div ref={ref} className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby="modal-title"><button className="icon-button modal-close" onClick={onClose} aria-label="Close dialog"><Icon name="close"/></button><h2 id="modal-title">{title}</h2>{children}</div></div>;
}

function Stars({ count, max = 3 }: { count: number; max?: number }) {
  return <span className="stars" aria-label={`${count} of ${max} stars`}>{Array.from({length: max}, (_, i) => <Icon key={i} name="star" className={i < count ? 'star-filled' : 'star-empty'} size={23}/>)}</span>;
}

export default function App() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => { const changed = () => setHash(location.hash); window.addEventListener('hashchange', changed); return () => window.removeEventListener('hashchange', changed); }, []);
  const gift = /^#gift=([A-Z2-9]{6})\.([A-Za-z0-9_-]{43})$/i.exec(hash);
  return gift ? <RecipientPage key={hash} code={gift[1]!.toUpperCase()} accessKey={gift[2]!}/> : <WorkshopApp/>;
}
function WorkshopApp() {
  const [session, setSession] = useState<Session | null>(() => readSession());
  const [room, setRoom] = useState<RoomView | null>(null);
  const [screen, setScreen] = useState<'home' | 'room'>(readSession() ? 'room' : 'home');
  const [modal, setModal] = useState<ModalName>(() => location.hash.startsWith('#join=') ? 'join' : null);
  const [name, setName] = useState('');
  const [code, setCode] = useState(() => /^#join=([A-Z2-9]{6})$/i.exec(location.hash)?.[1].toUpperCase() || '');
  const [mode, setMode] = useState<'cozy' | 'rush'>('cozy');
  const [giftMode, setGiftMode] = useState(true);
  const [recipient, setRecipient] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [connection, setConnection] = useState('connecting');
  const [sound, setSound] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [chatText, setChatText] = useState('');
  const [showChat, setShowChat] = useState(false);
  const [activeControl, setActiveControl] = useState<Attribute>('shape');
  const [heroParcel, setHeroParcel] = useState(0);
  const [heroRibbon, setHeroRibbon] = useState<Parcel['ribbon'] | null>(null);
  const roomRef = useRef<RoomView | null>(null);
  const sessionRef = useRef<Session | null>(session);
  const sessionGeneration = useRef(0);
  const entrySequence = useRef(0);
  const actionLock = useRef(false);
  const clockOffset = useRef(0);
  const soundRef = useRef(sound);
  const audioRef = useRef<AudioContext | null>(null);
  const lastSuccess = useRef('');
  const isCurrentSession = useCallback((owner: Session) => sessionRef.current?.token === owner.token && sessionRef.current?.code === owner.code, []);
  const replaceSession = useCallback((next: Session | null) => {
    sessionGeneration.current += 1;
    sessionRef.current = next;
    roomRef.current = null;
    actionLock.current = false;
    keepSession(next); setSession(next); setRoom(null); setActionBusy(false); setChatText('');
  }, []);
  const accept = useCallback((next: RoomView, owner: Session) => {
    if (sessionRef.current?.token !== owner.token || sessionRef.current?.code !== owner.code || next.code !== owner.code) return false;
    if (roomRef.current?.code === next.code && next.revision < roomRef.current.revision) return false;
    clockOffset.current = next.serverTime - Date.now();
    roomRef.current = next;
    setRoom(next);
    return true;
  }, []);
  const closeModal = useCallback(() => setModal(null), []);

  useEffect(() => { soundRef.current = sound; }, [sound]);
  const chime = useCallback(() => {
    if (!soundRef.current) return;
    try {
      const ctx = audioRef.current || new AudioContext(); audioRef.current = ctx;
      if (ctx.state === 'suspended') void ctx.resume();
      [523.25, 659.25, 783.99, 1046.5].forEach((frequency, i) => {
        const osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.type = 'sine'; osc.frequency.value = frequency;
        gain.gain.setValueAtTime(0, ctx.currentTime + i * .11);
        gain.gain.linearRampToValueAtTime(.09, ctx.currentTime + i * .11 + .01);
        gain.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + i * .11 + .6);
        osc.connect(gain); gain.connect(ctx.destination); osc.start(ctx.currentTime + i * .11); osc.stop(ctx.currentTime + i * .11 + .65);
      });
    } catch { /* Sound is an optional enhancement. */ }
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() + clockOffset.current), 250);
    return () => clearInterval(id);
  }, []);
  useEffect(() => { if (!notice) return; const id = setTimeout(() => setNotice(''), 4200); return () => clearTimeout(id); }, [notice]);
  useEffect(() => {
    if (!room || room.phase === 'lobby') return;
    if (!room.me.controls.includes(activeControl)) setActiveControl(room.me.controls[0] || 'shape');
    if ((room.phase === 'round-complete' || room.phase === 'complete') && lastSuccess.current !== room.roundId) {
      lastSuccess.current = room.roundId || ''; if (room.recap.at(-1)?.solved) chime();
    }
  }, [room, activeControl, chime]);
  useEffect(() => {
    if (!session) return;
    let disposed = false, socket: WebSocket | undefined, retry: ReturnType<typeof setTimeout> | undefined, attempts = 0;
    let heart: ReturnType<typeof setInterval> | undefined;
    const refresh = async () => {
      try { const data = await request<RoomResponse>(`/api/rooms/${session.code}`, undefined, session); if (!disposed && accept(data.room, session)) setError(''); }
      catch (err) {
        if (disposed || !isCurrentSession(session)) return;
        if (err instanceof RequestError && ['ROOM_NOT_FOUND','NOT_FOUND','EXPIRED','UNAUTHORIZED','ROOM_EXPIRED'].includes(err.code)) { replaceSession(null); setScreen('home'); }
        setError(err instanceof Error ? err.message : 'Could not reopen your workshop.');
      }
    };
    const connect = () => {
      if (disposed || !isCurrentSession(session)) return;
      setConnection(attempts ? 'reconnecting' : 'connecting');
      socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/live`);
      socket.onopen = () => { if (disposed || !isCurrentSession(session)) { socket?.close(); return; } socket?.send(JSON.stringify({ type: 'auth', ...session })); };
      socket.onmessage = event => {
        if (disposed || !isCurrentSession(session)) return;
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'state' && data.room) { attempts = 0; setConnection('live'); accept(data.room, session); }
          if (data.type === 'error') setError(data.message || 'Could not connect to the room.');
        } catch { setError('The workshop sent an unreadable update. Reconnecting…'); socket?.close(); }
      };
      socket.onclose = () => { if (!disposed && isCurrentSession(session)) { setConnection('reconnecting'); retry = setTimeout(connect, Math.min(8000, 600 * 2 ** attempts++)); } };
      socket.onerror = () => { socket?.close(); };
    };
    void refresh(); connect();
    const poll = setInterval(() => void refresh(), 8000);
    heart = setInterval(() => { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'ping' })); }, 15000);
    const online = () => void refresh(); window.addEventListener('online', online);
    return () => { disposed = true; clearTimeout(retry); clearInterval(poll); clearInterval(heart); socket?.close(); window.removeEventListener('online', online); };
  }, [session, accept, isCurrentSession, replaceSession]);

  const enter = (data: RoomResponse) => {
    if (!data.session) throw new Error('The workshop did not return a seat. Please try again.');
    replaceSession(data.session);
    accept(data.room, data.session); setScreen('room'); setModal(null); setError(''); setConnection('connecting');
    history.replaceState(null, '', `${location.pathname}#room=${data.room.code}`);
  };
  const create = async (demo = false) => {
    const entry = ++entrySequence.current;
    setBusy(true); setError('');
    try { const data = await request<RoomResponse>('/api/rooms', { name: demo ? 'You' : name.trim(), mode: demo ? 'cozy' : mode, demo, ...(demo ? { recipient: 'Demo' } : giftMode ? { recipient: recipient.trim() } : {}) }); if (entry === entrySequence.current) enter(data); }
    catch (e) { if (entry === entrySequence.current) setError(e instanceof Error ? e.message : 'Could not create a room.'); }
    finally { if (entry === entrySequence.current) setBusy(false); }
  };
  const join = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    const entry = ++entrySequence.current;
    try { const data = await request<RoomResponse>(`/api/rooms/${code.toUpperCase().trim()}/join`, { name: name.trim() }); if (entry === entrySequence.current) enter(data); }
    catch (e) { if (entry === entrySequence.current) setError(e instanceof Error ? e.message : 'Could not join the workshop.'); }
    finally { if (entry === entrySequence.current) setBusy(false); }
  };
  const act = async (action: Action) => {
    const owner = sessionRef.current;
    const snapshot = roomRef.current;
    const generation = sessionGeneration.current;
    const relevant = () => generation === sessionGeneration.current && !!owner && isCurrentSession(owner);
    if (!owner || !snapshot || actionLock.current) return false;
    actionLock.current = true;
    setActionBusy(true); setError('');
    try { const data = await sendAction(owner, action, snapshot.revision); if (!relevant()) return false; accept(data.room, owner); return true; }
    catch (e) {
      if (!relevant()) return false;
      if (e instanceof RequestError && e.room) accept(e.room, owner);
      if (e instanceof RequestError && /STALE|REVISION/.test(e.code) && action.type === 'set') {
        try {
          const fresh = await request<RoomResponse>(`/api/rooms/${owner.code}`, undefined, owner);
          if (!relevant()) return false;
          const data = await sendAction(owner, action, fresh.room.revision);
          if (!relevant()) return false;
          accept(data.room, owner); return true;
        } catch (again) { if (relevant()) setError(again instanceof Error ? again.message : 'Please try that change again.'); }
      } else setError(e instanceof Error ? e.message : 'Please try again.');
      return false;
    } finally { if (relevant()) { actionLock.current = false; setActionBusy(false); } }
  };
  const share = async () => {
    if (!room) return;
    const url = `${location.origin}${location.pathname}#join=${room.code}`;
    try { await navigator.clipboard.writeText(url); setNotice('Invitation copied. Drop it in your group chat!'); }
    catch { setNotice(`Your room code is ${room.code}. Ask your friends to choose “Join a party”.`); }
  };
  const downloadAudit = async () => {
    if (!session) return;
    try {
      const audit = await request<Audit>(`/api/rooms/${session.code}/audit`, undefined, session);
      if (!isCurrentSession(session)) return;
      const url = URL.createObjectURL(new Blob([JSON.stringify(audit, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a'); a.href = url; a.download = `tangle-${session.code}-proof.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { if (isCurrentSession(session)) setError(e instanceof Error ? e.message : 'Could not download proof.'); }
  };
  const closeWorkshop = async () => {
    if (!session) return;
    const entry = ++entrySequence.current;
    setBusy(true); setError('');
    try {
      await request(`/api/rooms/${session.code}`, undefined, session, 'DELETE');
      if (entry !== entrySequence.current || !isCurrentSession(session)) return;
      replaceSession(null); setScreen('home'); setModal(null);
      history.replaceState(null, '', location.pathname); setNotice('Workshop closed. Its gameplay data has been deleted.');
    } catch (e) { if (entry === entrySequence.current && isCurrentSession(session)) setError(e instanceof Error ? e.message : 'Could not close this workshop.'); }
    finally { if (entry === entrySequence.current) setBusy(false); }
  };
  const onSubmitChat = async (e: FormEvent) => {
    e.preventDefault();
    const draft = chatText;
    if (draft.trim() && await act({ type: 'chat', text: draft.trim() })) setChatText(current => current === draft ? '' : current);
  };
  const isHome = screen === 'home' || !session;
  const finishedRound = room?.phase === 'round-complete' || room?.phase === 'complete';
  const seconds = room?.deadlineAt ? Math.max(0, Math.ceil((room.deadlineAt - now) / 1000)) : 0;
  const latestRecap = room?.recap.at(-1);
  const openCreate = () => { setError(''); setModal('create'); };
  const openJoin = () => { setError(''); setModal('join'); };

  return <div className={`app ${isHome ? 'at-home' : 'at-workshop'}`}>
    <div className="holiday-strip" aria-hidden="true"/>
    <header className="site-header">
      <button className="brand" aria-label="Tangle home" onClick={() => setScreen('home')}><span className="brand-bow"><Icon name="bow" size={33}/></span><span>tangle<span className="brand-period">.</span></span></button>
      <span className="header-note">A little holiday chaos.</span>
      <nav aria-label="Main navigation">
        {isHome && room && <button className="text-button resume" onClick={() => setScreen('room')}>Back to workshop</button>}
        <button className="text-button how-button" onClick={() => setModal('how')}><Icon name="help" size={18}/><span>How to play</span></button>
        <button className={`icon-button sound-button ${sound ? 'sound-on' : ''}`} aria-label={sound ? 'Turn sound off' : 'Turn sound on'} aria-pressed={sound} onClick={() => { setSound(!sound); if (!sound) { try { const ctx = audioRef.current || new AudioContext(); audioRef.current = ctx; void ctx.resume(); } catch {} } }}><Icon name={sound ? 'sound' : 'mute'}/></button>
      </nav>
    </header>

    {error && !modal && <div className="error-banner" role="alert"><Icon name="help"/><span>{error}</span><button aria-label="Dismiss error" onClick={() => setError('')}><Icon name="close" size={17}/></button></div>}
    {notice && <div className="toast" role="status"><Icon name="check"/>{notice}</div>}

    {isHome && room && <div className="mobile-resume"><span><Icon name="gift" size={18}/>Your workshop is still here.</span><button className="text-button" onClick={() => setScreen('room')}>Jump back in</button></div>}

    {isHome ? <main className="home-main">
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow"><Icon name="spark" size={15}/> A GIFT YOU MAKE TOGETHER</span>
          <h1>Some gifts<br/><span>take all</span><br/>of us.</h1>
          <p className="hero-description">Bring a memory, a laugh or a little promise. Your friends hold different clues and tools. Wrap three parcels together and build a miniature world filled with your real gifts.</p>
          <div className="hero-actions"><button className="button button-red" onClick={openCreate}><Icon name="gift"/>Make a gift</button><button className="button button-outline" onClick={openJoin}>Join a party</button></div>
          <button className="demo-button" onClick={() => void create(true)} disabled={busy}><span className="play-circle"><Icon name="play" size={13}/></span>{busy ? 'Opening the workshop…' : 'Just you? Open a sample gift world'}<span className="demo-small">No signup</span></button>
          <div className="hero-facts"><span><Icon name="people" size={17}/>2–4 friends</span><span><Icon name="gift" size={17}/>3 chapters of your story</span><span><Icon name="leaf" size={17}/>Cozy or chaotic</span></div>
        </div>
        <div className="hero-art" aria-label="Interactive gift wrapping preview">
          <div className="scene-grid"/>
          <div className="scene-orbit orbit-one"/><div className="scene-orbit orbit-two"/>
          <span className="scene-star star-one"><Icon name="spark" size={43}/></span><span className="scene-star star-two"><Icon name="star" size={26}/></span>
          <div className="paper-slip slip-one"><span>YOUR SECRET INSTRUCTION</span><p>“The ribbon is<br/><strong>cranberry.</strong>”</p><i>Tell your teammate!</i></div>
          <button className="hero-gift-button" onClick={() => setHeroParcel((heroParcel + 1) % INTRO_PARCELS.length)} aria-label="Change the preview present"><Gift parcel={{...INTRO_PARCELS[heroParcel], ...(heroRibbon ? {ribbon:heroRibbon} : {})}} label={false}/></button>
          <div className="sticker sticker-round"><Icon name="heart" size={23}/><span>WRAPPED<br/>TOGETHER</span></div>
          <div className="mini-control"><span>YOU’RE ON RIBBON DUTY</span><div>{Object.entries(COLOURS).map(([key, colour]) => <button key={key} title={LABELS[key]} aria-label={`Preview ${key} ribbon`} style={{background: colour}} onClick={() => setHeroRibbon(key as Parcel['ribbon'])}><span className="sr-only">{key}</span></button>)}</div></div>
          <span className="scene-caption">Tap the present. Get a little festive.</span>
        </div>
      </section>
      <section className="how-strip" aria-label="Three simple rules"><div><span className="step-doodle"><Icon name="lock" size={25}/></span><p><strong>Read your secret slip.</strong><span>Everyone knows something different.</span></p></div><div><span className="step-doodle pink"><Icon name="chat" size={25}/></span><p><strong>Make some merry noise.</strong><span>Your clue helps someone else.</span></p></div><div><span className="step-doodle yellow"><Icon name="gift" size={26}/></span><p><strong>Wrap it up. Together.</strong><span>Three parcels become a keepsake.</span></p></div></section>
      <div className="home-bottom"><span><Icon name="heart" size={17}/>Same sofa or different cities. No extra screen needed.</span><button className="text-button" onClick={() => setModal('how')}>Peek at the rules<Icon name="eye" size={17}/></button></div>
    </main> : !room ? <main className="loading-screen"><span className="loading-gift"><Icon name="gift" size={45}/></span><h1>Opening your workshop…</h1><p>Your seat and parcels will be right where you left them.</p><button className="button button-outline" onClick={() => setScreen('home')}>Back home</button></main> : room.phase === 'lobby' ? <main className="lobby-main">
      <div className="section-heading"><span className="eyebrow">THE MORE, THE MERRIER</span><h1>Gather your<br/><em>wrapping crew.</em></h1><p>A little teamwork. A few tangled ribbons. Send your friends the code and let the good chaos begin.</p></div>
      <div className="lobby-card">
        <div className="lobby-top"><span className="chip"><Icon name={room.mode === 'cozy' ? 'leaf' : 'bolt'} size={16}/>{room.mode === 'cozy' ? 'Cozy • no timer' : 'Rush • 2 minutes per parcel'}</span><span className={`connection ${connection !== 'live' ? 'waiting' : ''}`}><i/>{connection === 'live' ? 'Connected' : 'Reconnecting'}</span></div>
        <p className="small-label">YOUR PARTY CODE</p><div className="room-code" aria-label={`Room code ${room.code}`}>{room.code}</div>
        <button className="button button-outline copy-invite" onClick={() => void share()}><Icon name="copy" size={18}/>Copy invitation link</button>
        {room.gift && <GiftEditor key={room.code} room={room} busy={actionBusy} act={act}/>}
        <div className="crew-heading"><h2>Your crew</h2><span>{room.players.length} / 4 here</span></div>
        <div className="crew-list">{room.players.map((player, i) => <div className="crew-player" key={player.id}><span className={`avatar avatar-${i}`}><Icon name={['star','heart','tree','bell'][i]} size={23}/></span><span><strong>{player.name}{player.id === room.me.id ? ' (you)' : ''}</strong><small>{player.isHost ? 'Party starter' : 'Ready to wrap'}</small></span><Icon name="check" className="crew-check"/></div>)}{Array.from({length: 4-room.players.length}, (_,i) => <div className="crew-empty" key={i}><span>+</span>A spot for your friend</div>)}</div>
        {room.me.isHost ? <button className="button button-green full-width" disabled={room.players.length < 2 || actionBusy} onClick={() => void act({type:'start'})}><Icon name="gift"/>{room.players.length < 2 ? 'Waiting for one more friend…' : actionBusy ? 'Dealing your secret slips…' : room.gift ? 'Seal & build our world' : 'Let’s get wrapping'}</button> : <p className="waiting-host"><Icon name="clock"/>Your party starter will open the workshop.</p>}
        <p className="lobby-note">Two to four players. Your controls are assigned when the party starts. Gift rooms need at least one saved contribution.</p>{room.me.isHost && <button className="text-button close-workshop" onClick={()=>setModal('leave')}>Close this workshop</button>}
      </div>
      <div className="lobby-decoration"><Gift parcel={{shape:'tall',paper:'mint',ribbon:'cranberry',tag:'heart'}}/><span className="handwritten">Save a little chaos<br/>for your friends.</span></div>
    </main> : <main className="game-main">
      <div className="game-topbar"><div><span className="eyebrow">{room.demo ? 'SOLO DEMO • EXPLORE EVERY ROLE' : `WORKSHOP ${room.code}`}</span><h1>{room.gift ? (room.phase === 'complete' ? 'A world made together.' : CHAPTER_INFO[CHAPTERS[Math.max(0,room.roundIndex-1)]!].landmark) : room.phase === 'complete' ? 'That’s a wrap.' : finishedRound ? 'Special delivery!' : 'A little teamwork. A lot of ribbon.'}</h1></div><div className="game-top-actions"><span className="round-chip"><Icon name="gift" size={17}/>Parcel {Math.min(room.roundIndex,3)} of 3</span><span className={`timer-chip ${room.mode === 'rush' && seconds < 20 ? 'timer-low' : ''}`}><Icon name={room.mode === 'cozy' ? 'leaf' : 'clock'} size={17}/>{room.mode === 'cozy' ? 'Take your time' : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2,'0')}`}</span></div></div>
      {!room.demo && <div className="team-ribbon">{room.players.map((player,i) => <span key={player.id} className={player.id === room.me.id ? 'is-me' : ''}><span className={`tiny-avatar avatar-${i}`}><Icon name={['star','heart','tree','bell'][i]} size={14}/></span><strong>{player.name}{player.id === room.me.id ? ' (you)' : ''}</strong><span>{player.controls.map(c=>LABELS[c]).join(' + ')}</span></span>)}<span className={`connection ${connection !== 'live' ? 'waiting' : ''}`}><i/>{connection === 'live' ? 'Live' : 'Reconnecting…'}</span></div>}
      <div className="workshop-grid">
        <aside className="instructions-panel">
          <div className="order-slip"><div className="order-slip-top"><Icon name="lock" size={17}/><span>{finishedRound ? 'YOUR ORDER SLIP' : 'FOR YOUR EYES ONLY'}</span><Icon name="spark" size={16}/></div><h2>{room.demo ? 'Your first clue.' : 'Psst, '+room.me.name+'.'}</h2><p className="slip-instruction">{room.demo ? 'Read this, then ask the demo helpers for their clues.' : 'Read these out. Your crew needs what you know.'}</p><ul className="clue-list">{room.me.clues.map(clue => <li key={clue.id}><Icon name="star" size={15}/><span>{clue.text}</span></li>)}</ul><span className="slip-footer">GOOD GIFTS NEED GOOD COMMUNICATION.</span></div>
          {room.demo ? <div className="demo-helpers"><h3>Your demo helpers</h3>{room.gift && !finishedRound && <button className="button button-outline full-width" disabled={actionBusy} onClick={()=>void act({type:'gift-demo-guide'})}><Icon name="spark"/>Guided demo: build next piece</button>}<p>These are clue cards, not live players. You control every part in this demo.</p>{room.demoHands.map((hand,i)=><div className="helper-card" key={hand.playerIndex}><div><span className={`tiny-avatar avatar-${i+1}`}><Icon name={['heart','tree','bell'][i%3]} size={16}/></span><strong>{hand.name || HELPER_NAMES[i]}</strong>{hand.revealed ? <span className="helper-open"><Icon name="unlock" size={15}/>Opened</span> : <button disabled={actionBusy || !!finishedRound} onClick={()=>void act({type:'demo-clue',playerIndex:hand.playerIndex})}>Read clue</button>}</div>{hand.revealed && <ul>{hand.clues.map(clue=><li key={clue.id}>{clue.text}</li>)}</ul>}</div>)}</div> : <div className="talk-note"><Icon name="chat" size={23}/><div><strong>Talk it through.</strong><p>In the same room? Read your slips aloud. Far apart? Use your call or the party chat.</p><button className="text-button" onClick={()=>setShowChat(!showChat)}>{showChat ? 'Hide party chat' : 'Open party chat'} {room.chat.length > 0 && `(${room.chat.length})`}</button></div></div>}
          {!finishedRound && <div className="hint-box"><button className="text-button" disabled={actionBusy} onClick={()=>void act({type:'hint'})}><Icon name="help" size={18}/>A little nudge?</button><span>Hints cost one team star.</span>{room.hints.map((hint,i)=><p key={i}>{hint}</p>)}</div>}
        </aside>
        <section className={`wrapping-station ${finishedRound ? 'parcel-delivered' : ''}`} aria-label="Shared wrapping station">
          <div className="station-top"><span className="small-label">{finishedRound ? latestRecap?.solved ? 'WRAPPED WITH TEAMWORK' : 'A LITTLE MORE PRACTICE' : 'YOUR SHARED WRAPPING TABLE'}</span><span className="station-stamp"><Icon name="bow" size={21}/></span></div>
          <div className="parcel-stage"><div className="stage-circle"/><span className="stage-spark spark-left"><Icon name="spark" size={28}/></span><span className="stage-spark spark-right"><Icon name="spark" size={20}/></span>{room.gift ? <ChapterPreview view={room.gift} chapter={CHAPTERS[room.roundIndex-1]!}/> : <Gift parcel={room.parcel || DEFAULT_PARCEL}/>}{finishedRound && latestRecap?.solved && <Confetti/>}</div>
          {room.gift && <p className="gift-hero-note">You are shaping the {CHAPTER_INFO[CHAPTERS[room.roundIndex-1]!].landmark.toLowerCase()}. Your choices change its shape, body, trim and emblem live. The chapter opens even if the timer runs out.</p>}
          <div className="parcel-summary">{ATTRS.map(attr => <span key={attr}><Icon name={ATTR_ICON[attr]} size={15}/>{LABELS[room.parcel?.[attr] || DEFAULT_PARCEL[attr]]}</span>)}</div>
          {finishedRound ? <div className="delivery-panel" role="status"><Stars count={latestRecap?.stars || 0}/><h2>{latestRecap?.solved ? ['Made with a little merry magic.','A parcel worth talking about.','The sleigh says thank you.'][room.roundIndex-1] : 'The sleigh had to go.'}</h2><p>{room.phase === 'complete' ? `${room.score.solved} of 3 parcels delivered. ${room.score.stars} of ${room.score.maxStars} team stars. Every ribbon, a team effort.` : latestRecap?.solved ? 'One lovely parcel down. Next up: fresh clues and new wrapping duties.' : 'No one gets left out. Try the next parcel, or switch to Cozy for an untimed game.'}</p>{room.phase === 'complete' ? <div className="finish-actions"><button className="button button-green" onClick={openCreate}><Icon name="reset" size={18}/>Wrap again with friends</button><button className="text-button" onClick={()=>setModal('proof')}><Icon name="eye" size={17}/>See how every clue mattered</button></div> : room.me.isHost ? <button className="button button-green" disabled={actionBusy} onClick={()=>void act({type:'advance'})}><Icon name="gift"/>Next little delivery</button> : <span className="waiting-host">Your party starter will deal the next parcel.</span>}</div> : <div className="control-panel"><div className="control-heading"><h2>{room.demo ? 'Your wrapping tools' : 'You’re on '+room.me.controls.map(c=>LABELS[c].toLowerCase()).join(' + ')+' duty.'}</h2><span>{actionBusy ? 'Saving…' : 'Tap to change'}</span></div><div className="control-tabs" role="group" aria-label="Wrapping tools">{ATTRS.map(attr=><button key={attr} aria-pressed={activeControl===attr} aria-controls={`control-${attr}`} id={`tab-${attr}`} disabled={!room.me.controls.includes(attr)} onClick={()=>setActiveControl(attr)}><Icon name={ATTR_ICON[attr]} size={19}/>{LABELS[attr]}{!room.me.controls.includes(attr)&&<Icon name="lock" size={12}/>}</button>)}</div><div className={`control-options options-${activeControl}`} role="group" id={`control-${activeControl}`} aria-labelledby={`tab-${activeControl}`}>{VALUES[activeControl].map(value=><button key={value} aria-label={`${LABELS[activeControl]} ${LABELS[value]}`} aria-pressed={room.parcel?.[activeControl]===value} disabled={actionBusy || !room.me.controls.includes(activeControl)} className={room.parcel?.[activeControl]===value ? 'selected' : ''} onClick={()=>void act({type:'set',attribute:activeControl,value})}>{activeControl==='paper'||activeControl==='ribbon' ? <span className={`colour-swatch swatch-${value}`} style={{background:COLOURS[value]}}>{room.parcel?.[activeControl]===value&&<Icon name="check" size={18}/>}</span> : activeControl==='tag' ? <Icon name={value} size={26}/> : <span className={`box-swatch box-${value}`}/>}<span>{LABELS[value]}</span></button>)}</div><button className="button button-green seal-button" disabled={actionBusy || connection !== 'live'} onClick={()=>void act({type:'check'})}><Icon name="check" size={20}/>{actionBusy ? 'One little moment…' : 'That’s a wrap — check parcel'}</button><p className="check-note">Make sure everyone has shared their clues.</p></div>}
          {room.feedback && !finishedRound && <div className={`feedback feedback-${room.feedback.kind}`} role="status"><Icon name={room.feedback.kind==='error'?'help':'spark'} size={18}/>{room.feedback.message}</div>}
        </section>
      </div>
      {showChat && !room.demo && <section className="party-chat"><div className="chat-title"><h2><Icon name="chat"/>Party chat</h2><button className="icon-button" onClick={()=>setShowChat(false)} aria-label="Close party chat"><Icon name="close"/></button></div><div className="chat-history" aria-live="polite">{room.chat.length ? room.chat.map(m=><p key={m.id}><strong>{m.name}</strong><span>{m.text}</span></p>) : <p className="chat-empty">Share your clues here if you’re not on a call.</p>}</div><form onSubmit={onSubmitChat}><input value={chatText} onChange={e=>setChatText(e.target.value)} maxLength={200} placeholder="Tell your crew what you know…" aria-label="Message your crew"/><button className="button button-green" disabled={actionBusy||!chatText.trim()}>Send</button></form></section>}
      {room.gift && <div className="gift-live-world"><GiftWorld key={room.code} view={room.gift} activeChapter={CHAPTERS[room.roundIndex-1]}/><GiftDeliveryLink room={room}/></div>}
      <section className="delivery-shelf" aria-label="Your deliveries"><span className="small-label">THE DELIVERY SHELF</span><div>{[0,1,2].map(i=>{const recap=room.recap.find(r=>r.roundIndex===i+1);return <div key={i} className={`shelf-slot ${recap?'shelf-filled':''}`}><span className="shelf-number">{String(i+1).padStart(2,'0')}</span>{recap?<><Gift parcel={recap.finalParcel} label={false}/><span>{recap.solved?'Delivered with love':'A practice parcel'}</span><Stars count={recap.stars}/></>:<><span className="shelf-placeholder"><Icon name="gift" size={28}/></span><span>{i+1===room.roundIndex?'On the wrapping table':'A little surprise to come'}</span></>}</div>;})}</div></section>
      <div className="game-footer">{room.me.isHost && <button className="text-button" onClick={()=>setModal('leave')}>Close workshop</button>}<button className="text-button" onClick={()=>setModal('how')}><Icon name="help" size={16}/>A quick reminder</button>{room.phase==='complete'&&<button className="text-button" onClick={()=>void downloadAudit()}><Icon name="download" size={16}/>Download game proof</button>}<button className="text-button" onClick={()=>setScreen('home')}><Icon name="home" size={16}/>Home</button></div>
    </main>}

    <footer className="site-footer"><span>Made for moments together.</span><span className="footer-right"><button onClick={()=>setModal('privacy')}>Privacy &amp; room data</button><a href="https://www.netlify.com/unwrapped/" target="_blank" rel="noreferrer"><Icon name="netlify" size={15}/>Built for Netlify Unwrapped</a></span></footer>

    {modal==='create'&&<Modal title="Let’s make a little merry." onClose={closeModal}><p className="modal-intro">Choose a gift workshop or the original puzzle-only game. Invite your people and build something together.</p><form onSubmit={e=>{e.preventDefault();void create();}}><label className="field-label" htmlFor="host-name">What should we call you?</label><input id="host-name" className="text-input" placeholder="Your nickname" value={name} onChange={e=>setName(e.target.value)} maxLength={20} minLength={1} required autoComplete="off"/><div className="gift-mode-choice"><label><input type="checkbox" checked={giftMode} onChange={e=>setGiftMode(e.target.checked)}/> Make a personal keepsake world</label>{giftMode?<><label className="field-label" htmlFor="recipient-name">Who is it for?</label><input id="recipient-name" className="text-input" value={recipient} onChange={e=>setRecipient(e.target.value)} maxLength={40} required placeholder="Someone special"/><small>Contributions can include memories, photos and future plans. Hosted for up to 30 days; download to keep.</small></>:<small>Classic wrapping game. No personal gift data.</small>}</div><fieldset className="mode-options"><legend>Your kind of merry</legend><label className={mode==='cozy'?'mode-selected':''}><input type="radio" name="mode" value="cozy" checked={mode==='cozy'} onChange={()=>setMode('cozy')}/><Icon name="leaf" size={25}/><span><strong>Cozy</strong><small>No timer. Plenty of festive chatter.</small></span><span className="radio-dot"/></label><label className={mode==='rush'?'mode-selected':''}><input type="radio" name="mode" value="rush" checked={mode==='rush'} onChange={()=>setMode('rush')}/><Icon name="bolt" size={25}/><span><strong>Rush</strong><small>Two minutes per parcel. Merry mayhem.</small></span><span className="radio-dot"/></label></fieldset>{error&&<p className="form-error" role="alert">{error}</p>}<button className="button button-red full-width" disabled={busy||!name.trim()||(giftMode&&!recipient.trim())}><Icon name="gift"/>{busy?'Setting the table…':'Create my workshop'}</button><p className="form-footnote">No account needed. Classic rooms expire after 24 hours; personal gift rooms after 30 days.</p></form></Modal>}
    {modal==='join'&&<Modal title="Your crew is waiting." onClose={closeModal}><p className="modal-intro">Bring your nickname. We’ve got the ribbons.</p><form onSubmit={join}><label className="field-label" htmlFor="join-code">Party code</label><input id="join-code" className="text-input code-input" placeholder="ABCDEF" value={code} onChange={e=>setCode(e.target.value.toUpperCase().replace(/[^A-Z2-9]/g,'').slice(0,6))} minLength={6} maxLength={6} required autoComplete="off"/><label className="field-label" htmlFor="join-name">Your nickname</label><input id="join-name" className="text-input" placeholder="Your nickname" value={name} onChange={e=>setName(e.target.value)} maxLength={20} required autoComplete="off"/>{error&&<p className="form-error" role="alert">{error}</p>}<button className="button button-green full-width" disabled={busy||!name.trim()||code.length!==6}><Icon name="people"/>{busy?'Finding your crew…':'Join the good chaos'}</button><p className="form-footnote">Join before the first parcel starts. Reloading keeps your seat in this tab.</p></form></Modal>}
    {modal==='how'&&<Modal title="One present. All of you." onClose={closeModal}><p className="modal-intro">Tangle is a cooperative wrapping game for 2–4 people. You’re on the same team.</p><ol className="rules-list"><li><Icon name="lock"/><div><strong>Read your secret order slip.</strong><p>Everyone gets different clues about the same parcel. Share yours aloud or in party chat.</p></div></li><li><Icon name="bow"/><div><strong>You own part of the wrapping.</strong><p>Box, paper, ribbon or tag. The clue for your control might be on a friend’s phone.</p></div></li><li><Icon name="check"/><div><strong>Check it together.</strong><p>Match every clue, then check the parcel. Wrong guesses cost a star, but no one gets eliminated.</p></div></li><li><Icon name="gift"/><div><strong>Three deliveries. Fresh duties.</strong><p>Controls rotate each round. Cozy has no timer; Rush gives two minutes per parcel.</p></div></li></ol><div className="soft-note"><Icon name="heart"/><p>Colour names are written on every option. No trivia, reflex tests, microphone or extra screen required.</p></div><button className="button button-green full-width" onClick={closeModal}>Got it. Let’s make merry.</button></Modal>}
    {modal==='privacy'&&<Modal title="Just enough to make merry." onClose={closeModal}><div className="privacy-copy"><p>Tangle stores your nickname, room settings, chat messages, clues and game progress so your crew can play and reconnect.</p><p>Room codes can be shared. Your private seat token stays in this browser tab and is never included in the invitation link. Anyone with your room code can join while the lobby is open.</p><p>Classic rooms and fictional demos expire after 24 hours; personal gift rooms expire after 30 days. Expired rooms cannot be reopened; stored room data is removed during server cleanup. Download a keepsake if you want to keep it. Please use a nickname and keep personal or sensitive information out of party chat.</p><p>No advertising, analytics, email, camera, microphone or location access is required. Optional photos are resized locally and stored with your gift. Sealed contributions are visible to your crew when their chapter opens and to anyone with the private recipient link after opening. The recipient can remove the hosted contributions. The host can delete the entire workshop. Offline copies cannot be recalled. Netlify may process operational hosting logs under its own privacy policy.</p><p>Active private clues are sent only to their owner. At the end of a parcel, its clues and answer can appear in the game proof.</p></div><button className="button button-green full-width" onClick={closeModal}>Back to the good stuff</button></Modal>}
    {modal==='leave'&&room&&<Modal title="Close this workshop?" onClose={closeModal}><p className="modal-intro">This ends the party for everyone and deletes the room’s game data and chat. This also deletes any hosted personal gift and recipient link. Download your game proof and keepsake first if you want to keep them.</p>{error&&<p className="form-error" role="alert">{error}</p>}<div className="hero-actions"><button className="button button-outline" onClick={closeModal}>Keep playing</button><button className="button button-red" disabled={busy} onClick={()=>void closeWorkshop()}>{busy?'Closing…':'Close & delete'}</button></div></Modal>}
    {modal==='proof'&&room&&<Modal title="Every clue had a part to play." onClose={closeModal} wide><p className="modal-intro">Each present has 256 possible combinations. We check every one. These are the receipts from your game.</p><div className="proof-grid">{room.recap.map(recap=><div className="proof-card" key={recap.roundIndex}><h3>Parcel {recap.roundIndex}</h3><div className="proof-number">{recap.certificate.solutionCount}<span>solution with every clue</span></div><p>Without each hand:</p><div className="proof-counts">{recap.certificate.withoutHand.map((n,i)=><span key={i}>Hand {i+1}<strong>{n}</strong>possibilities</span>)}</div><p className="proof-pass"><Icon name="check" size={17}/>{recap.certificate.verified?'The original clues required every hand.':'Verification needs a closer look.'}</p></div>)}</div><p className="proof-caveat">This checks the original clue set, before hints or shared messages. It does not make guessing impossible. The solo demo opens extra hands on request.</p><button className="button button-green" onClick={()=>void downloadAudit()}><Icon name="download"/>Download the full proof</button></Modal>}
  </div>;
}
