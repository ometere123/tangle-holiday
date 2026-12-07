import type { CSSProperties, ReactNode } from 'react';
import type { Parcel } from '../game/puzzle.ts';

export const COLOURS: Record<string, string> = { cranberry: '#e85b52', mint: '#8dd0aa', gold: '#efc75d', ice: '#a5d6e9' };
export const LABELS: Record<string, string> = { shape: 'Box', paper: 'Paper', ribbon: 'Ribbon', tag: 'Tag', square: 'Square', tall: 'Tall', round: 'Round', wide: 'Wide', cranberry: 'Cranberry', mint: 'Mint', gold: 'Gold', ice: 'Ice', star: 'Star', heart: 'Heart', tree: 'Tree', bell: 'Bell' };
export const DEFAULT_PARCEL: Parcel = { shape: 'square', paper: 'cranberry', ribbon: 'gold', tag: 'star' };

const paths: Record<string, ReactNode> = {
  gift: <><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M3 7h18v4H3zM12 7v14M12 7C3 7 4 1 7 2c3 0 5 5 5 5Zm0 0c9 0 8-6 5-5-3 0-5 5-5 5Z"/></>,
  bow: <><path d="M12 12C-1 10 3 0 8 4c3 2 4 8 4 8Zm0 0C25 10 21 0 16 4c-3 2-4 8-4 8ZM10 12l-5 9 5-2 2 3 2-10M14 12l5 9"/><circle cx="12" cy="12" r="2"/></>,
  people: <><circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6M18 13a5 5 0 0 1 3 5v3"/></>,
  star: <path d="m12 2 3.1 6.4L22 9.5l-5 4.8 1.2 6.9-6.2-3.3-6.2 3.3 1.2-6.9-5-4.8 6.9-1.1Z"/>,
  spark: <><path d="M12 2c0 7-3 10-10 10 7 0 10 3 10 10 0-7 3-10 10-10-7 0-10-3-10-10ZM4 2v4M2 4h4M20 18v4M18 20h4"/></>,
  heart: <path d="M20 4c-4-3-8 1-8 3-1-3-5-6-9-2-5 5 3 12 9 16 6-4 14-12 8-17Z"/>,
  tree: <><path d="m12 2-6 7h3l-5 7h6v6h4v-6h6l-5-7h3Z"/></>,
  bell: <><path d="M5 17h14l-2-4V8a5 5 0 0 0-10 0v5ZM9 21h6M12 1v2"/></>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></>,
  link: <><path d="m10 14 4-4M8 16l-2 2a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0M16 8l2-2a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0" transform="translate(1 0) scale(.9)"/></>,
  copy: <><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V3H3v13h5"/></>,
  close: <path d="m6 6 12 12M6 18 18 6"/>,
  check: <path d="m4 12 5 5L20 6"/>,
  play: <path d="m8 4 13 8-13 8Z"/>,
  sound: <><path d="m3 9 5 0 5-5v16l-5-5H3ZM17 8c3 2 3 6 0 8M20 4c6 4 6 12 0 16"/></>,
  mute: <><path d="m3 9 5 0 5-5v16l-5-5H3ZM17 9l5 6M17 15l5-6"/></>,
  help: <><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 3-3 2-3 5M12 17h.01"/></>,
  lock: <><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4M12 14v3"/></>,
  unlock: <><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0M12 14v3"/></>,
  leaf: <><path d="M21 3C2 1 0 14 7 18S22 17 21 3ZM4 21 17 8"/></>,
  bolt: <path d="m13 2-9 12h7l-1 8 10-13h-7Z"/>,
  home: <><path d="m3 10 9-8 9 8v11h-6v-7H9v7H3Z"/></>,
  chat: <path d="M21 11a9 9 0 0 1-9 9H3l1-5A9 9 0 1 1 21 11Z"/>,
  download: <><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></>,
  reset: <><path d="M3 10a9 9 0 1 1 1 7M3 3v7h7"/></>,
  eye: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></>,
  box: <><path d="m3 7 9-5 9 5v10l-9 5-9-5Zm0 0 9 5 9-5M12 12v10M8 4l9 5"/></>,
  paper: <><rect x="4" y="3" width="16" height="18" rx="2"/><path d="m4 10 8-7M4 18 16-15M9 21 20 10M17 21l3-3"/></>,
  tag: <><path d="M3 3h9l10 10-9 9L3 12Z"/><circle cx="8" cy="8" r="1"/></>,
  netlify: <><path d="M12 1v5M12 18v5M1 12h5M18 12h5M4 4l4 4M16 16l4 4M4 20l4-4M16 8l4-4"/><path d="m8 12 4-4 4 4-4 4Z"/></>,
};

export function Icon({ name, size = 20, className = '' }: { name: string; size?: number; className?: string }) {
  return <svg className={`icon ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] || paths.spark}</svg>;
}

export function Gift({ parcel = DEFAULT_PARCEL, className = '', label = true }: { parcel?: Parcel; className?: string; label?: boolean }) {
  const p = COLOURS[parcel.paper], r = COLOURS[parcel.ribbon];
  const box = parcel.shape === 'tall' ? { x: 116, y: 108, w: 148, h: 220 } : parcel.shape === 'wide' ? { x: 62, y: 195, w: 256, h: 133 } : { x: 90, y: 154, w: 200, h: 174 };
  const { x, y, w, h } = box, cx = x + w / 2;
  const tagPaths: Record<string, ReactNode> = {
    star: <path d="m0-15 4.5 9 10 1.4-7.2 7 1.7 10-9-4.7-9 4.7 1.7-10-7.2-7 10-1.4Z"/>,
    heart: <path d="M0 12C-30-5-10-26 0-11 10-26 30-5 0 12Z"/>,
    tree: <path d="m0-17-10 11h5L-14 6h10v8h8V6h10L5-6h5Z"/>,
    bell: <><path d="M-11 6h22L7-1v-7a7 7 0 0 0-14 0v7Z"/><circle cy="11" r="3"/></>,
  };
  return <svg className={`parcel-art ${className}`} viewBox="0 0 400 400" role={label ? 'img' : undefined} aria-hidden={!label} aria-label={label ? `${LABELS[parcel.shape]} box, ${parcel.paper} paper, ${parcel.ribbon} ribbon, ${parcel.tag} tag` : undefined}>
    <ellipse className="gift-shadow" cx="202" cy="347" rx="130" ry="18" fill="#194735" opacity=".10"/>
    {parcel.shape === 'round' ? <g>
      <path d="M82 181v117c0 46 236 46 236 0V181Z" fill={p}/>
      <path d="M235 191v139c52-4 83-16 83-32V181Z" fill="#153b35" opacity=".13"/>
      <ellipse cx="200" cy="181" rx="118" ry="37" fill={p}/>
      <ellipse cx="200" cy="181" rx="118" ry="37" fill="white" opacity=".12"/>
      <path d="M182 146v187h36V146Z" fill={r}/>
      <path d="M82 234c65 20 171 20 236 0v32c-67 19-171 19-236 0Z" fill={r}/>
      <ellipse cx="200" cy="181" rx="118" ry="37" fill="none" stroke="#173b30" strokeOpacity=".12" strokeWidth="2"/>
    </g> : <g>
      <path d={`M${x} ${y}l25-27h${w}l-25 27Z`} fill={p}/>
      <path d={`M${x} ${y}l25-27h${w}l-25 27Z`} fill="white" opacity=".22"/>
      <path d={`M${x + w} ${y}l25-27v${h}l-25 27Z`} fill={p}/>
      <path d={`M${x + w} ${y}l25-27v${h}l-25 27Z`} fill="#173b30" opacity=".18"/>
      <rect x={x} y={y} width={w} height={h} rx="3" fill={p}/>
      <g opacity=".2" fill="#fff">{Array.from({ length: 6 }, (_, i) => <g key={i}>{Array.from({ length: 5 }, (_, j) => <circle key={j} cx={x + 16 + j * (w - 32) / 4} cy={y + 18 + i * (h - 36) / 5} r="2.8"/>)}</g>)}</g>
      <path d={`M${cx - 17} ${y}l25-27h34l-25 27Z`} fill={r}/>
      <rect x={cx - 17} y={y} width="34" height={h} fill={r}/>
      <rect x={x} y={y + h * .47} width={w} height="26" fill={r}/>
      <path d={`M${x+w} ${y+h*.47}l25-27v26l-25 27Z`} fill={r}/>
      <path d={`M${cx+17} ${y}v${h}`} stroke="#153b35" strokeOpacity=".13" strokeWidth="2"/>
    </g>}
    <g className="parcel-bow" style={{ transformOrigin: `${cx + 11}px ${parcel.shape === 'round' ? 158 : y - 14}px` }} transform={`translate(${cx+11} ${parcel.shape === 'round' ? 158 : y-14})`}>
      <path d="M0 0C-117-12-65-91-19-38-6-23 0 0 0 0Z" fill={r}/>
      <path d="M0 0C117-12 65-91 19-38 6-23 0 0 0 0Z" fill={r}/>
      <path d="M-9-6C-74-24-62-52-41-36M9-6C74-24 62-52 41-36" stroke="#174638" strokeWidth="3" strokeOpacity=".17" fill="none"/>
      <path d="M-7-2-40 38l20-1 8 16L9 0M7-2 40 38l-20-1-8 16L-9 0" fill={r}/>
      <rect x="-14" y="-12" width="28" height="22" rx="8" fill={r} stroke="#174638" strokeOpacity=".12" strokeWidth="2"/>
    </g>
    <g className="parcel-tag" transform={`translate(${cx+57} ${parcel.shape === 'round' ? 230 : y+58}) rotate(13)`}>
      <path d="M-39-48Q-40-2-8 4" stroke="#f8f2dc" fill="none" strokeWidth="3"/>
      <path d="M-23 0h46v62h-46Z" fill="#173b30" opacity=".09" transform="translate(4 5)"/>
      <path d="M-23-2h46v62h-46Z" fill="#fff6df"/>
      <circle cy="5" r="3" fill="#d4c7a7"/>
      <g transform="translate(0 33)" fill="#174638">{tagPaths[parcel.tag]}</g>
    </g>
  </svg>;
}

export function Confetti() {
  return <div className="confetti" aria-hidden="true">{Array.from({ length: 28 }, (_, i) => <i key={i} style={{ '--x': `${(i * 37) % 100}%`, '--delay': `${(i % 9) * .08}s`, '--rotation': `${i * 39}deg`, '--colour': ['#e85b52', '#8dd0aa', '#efc75d', '#d4b9ed'][i % 4] } as CSSProperties}/>)}</div>;
}
