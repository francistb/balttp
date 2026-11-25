// Original item icons (24x24, drawn here rather than taken from the game). Each takes an optional tier.
const wood = '#b9803a', steel = '#cfd4da', gold = '#e8c547', red = '#d8453a', blue = '#4a8bf0', green = '#58b368';
const cyan = '#6fd6e8', brown = '#8a5a2b', white = '#f3f1ea', ink = '#0006';

const rod = (c = wood) => `<path d="M4 20L16 8" stroke="${c}" stroke-width="3" stroke-linecap="round"/>`;
const medallion = (fill, glyph) => `<circle cx="12" cy="12" r="9.5" fill="${fill}" stroke="${ink}"/><circle cx="12" cy="12" r="6.8" fill="none" stroke="#fff6"/>${glyph}`;

const SWORD = { fighter: '#b8c2d0', master: '#6aa8ff', tempered: '#ff7a5a', golden: '#f5c93a' };
const SHIELD = { fighter: '#6a83b0', fire: '#d8453a', mirror: '#dfe5ec' };
const MAIL = { green: green, blue, red };

export const ICONS = {
  dmap: () => `<path d="M3 6l6-2.500 6 2.500 6-2.500v14l-6 2.500-6-2.500-6 2.500z" fill="#d9c28f" stroke="${ink}"/><path d="M9 3.500v14M15 6v14" stroke="${brown}" stroke-width="1" opacity=".6"/><path d="M6 12l2.500 2.500M8.500 12L6 14.500" stroke="${red}" stroke-width="1.600" stroke-linecap="round"/>`,
  compass: () => `<circle cx="12" cy="12" r="9.500" fill="${gold}" stroke="${ink}"/><circle cx="12" cy="12" r="7" fill="#1b2130"/><path d="M12 5l2.500 7h-5z" fill="${red}"/><path d="M12 19l-2.500-7h5z" fill="${white}"/><circle cx="12" cy="12" r="1.200" fill="${gold}"/>`,
  bigkey: () => `<circle cx="8" cy="8" r="5" fill="none" stroke="${gold}" stroke-width="3"/><path d="M11.500 11.500L21 21M17 17l3-3M14.500 14.500l2.500-2.500" stroke="${gold}" stroke-width="3" stroke-linecap="round" fill="none"/><circle cx="8" cy="8" r="1.500" fill="${red}"/>`,
  boss: d => `<path d="M12 2.500c-5 0-8 3.500-8 8 0 2.800 1.300 4.700 3 5.800V20h10v-3.700c1.700-1.100 3-3 3-5.800 0-4.500-3-8-8-8z" fill="${d ? white : '#9aa3b2'}" stroke="${ink}"/><circle cx="8.700" cy="11" r="2.200" fill="#141824"/><circle cx="15.300" cy="11" r="2.200" fill="#141824"/><path d="M12 13.500l-1.200 2.500h2.400zM9.500 20v-2.500M12 20v-2.500M14.500 20v-2.500" stroke="#141824" stroke-width="1.200" fill="#141824"/>`,
  pendant: c => `<circle cx="12" cy="13" r="7.500" fill="${c}" stroke="${ink}"/><path d="M8 5.500c0-2 8-2 8 0" fill="none" stroke="${gold}" stroke-width="2"/><circle cx="9.500" cy="10.500" r="2" fill="#fff6"/>`,
  crystal: () => `<path d="M12 2l6.500 7L12 22 5.500 9z" fill="${cyan}" stroke="${ink}"/><path d="M5.500 9h13M12 2v20M12 2L9 9l3 13 3-13z" stroke="#fff8" stroke-width=".8" fill="none"/>`,
  bow: t => `<path d="M6 3c9 2.5 9 15.5 0 18" fill="none" stroke="${wood}" stroke-width="2.4" stroke-linecap="round"/><path d="M6 3v18" stroke="#ddd" stroke-width=".8"/><path d="M6 12h14m-3.500-3.500L20 12l-3.500 3.500" fill="none" stroke="${t === 'silver' ? cyan : steel}" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"/>`,
  boomerang: t => `<path d="M3 6c10-3.500 17 3 17 14-3-6.500-9-9.500-17-10z" fill="${t === 'red' ? red : wood}" stroke="${ink}"/>`,
  hookshot: () => `<path d="M4 20l8-8" stroke="${steel}" stroke-width="2.600" stroke-linecap="round"/><path d="M12 12l4-4m0 0l4 1m-4-1l1 4.500" fill="none" stroke="${steel}" stroke-width="2.200" stroke-linecap="round"/><circle cx="5" cy="19" r="2.200" fill="${wood}"/>`,
  bombs: () => `<circle cx="11" cy="14" r="7.500" fill="#3a4156" stroke="${ink}"/><path d="M15.500 8.500L19 5" stroke="${wood}" stroke-width="2"/><path d="M19 2.500v3M17.500 4h3" stroke="${gold}" stroke-width="1.500"/><circle cx="8.500" cy="11.500" r="1.700" fill="#fff6"/>`,
  powder: t => t === 'powder'
    ? `<path d="M8 4h8l-1.500 4c4 2 5 6 4.500 9-.5 3-3 4-7 4s-6.500-1-7-4c-.5-3 .5-7 4.500-9z" fill="${green}" stroke="${ink}"/><path d="M8 4h8" stroke="${gold}" stroke-width="2"/>`
    : `<path d="M3 13c0-6 4-9 9-9s9 3 9 9z" fill="${red}" stroke="${ink}"/><circle cx="9" cy="9" r="1.600" fill="#fff"/><circle cx="15" cy="10" r="1.300" fill="#fff"/><rect x="9" y="13" width="6" height="7" rx="2" fill="${white}"/>`,
  firerod: () => `${rod()}<path d="M17 2.500c3.500 3 4.500 6 2.500 9-1 1.500-3.500 1.500-4.500 0-1.500-2 0-3.500.5-5 .5-1.500 1-3 1.500-4z" fill="${red}"/><path d="M17.500 8c1 1.500.8 3-.5 3.500" fill="none" stroke="${gold}" stroke-width="1.200"/>`,
  icerod: () => `${rod()}<path d="M18 1.500l3.500 4.500-3.500 5.500-3.500-5.500z" fill="${cyan}" stroke="${ink}"/><path d="M18 1.500v10" stroke="#fff9" stroke-width=".8"/>`,
  bombos: () => medallion('#c9522f', `<path d="M12 5.500c3.500 3 4.500 5.500 2.500 8.500-1 1.200-3 1.200-4 0-1.800-2.800-.2-5 1.500-8.500z" fill="#fff"/>`),
  ether: () => medallion('#3f7fd0', `<path d="M13.500 4.500l-5 8h3.500l-1 7 6-9.500h-3.500z" fill="#fff"/>`),
  quake: () => medallion('#a8812a', `<path d="M6 15c3-4.500 9-4.500 12 0M8 18c2.500-2.500 5.500-2.500 8 0M12 6v6" stroke="#fff" fill="none" stroke-width="1.700" stroke-linecap="round"/>`),
  lamp: () => `<path d="M9 3.500h6V6H9z" fill="${steel}"/><path d="M8 7h8l1.200 10c0 2-2.200 3.500-5.200 3.500S6.800 19 6.800 17z" fill="${gold}" stroke="${ink}"/><path d="M12 10c2.200 2.200 2.200 4.500 0 6.500-2.200-2-2.200-4.300 0-6.500z" fill="${red}"/>`,
  hammer: () => `<path d="M5 21l9-9" stroke="${wood}" stroke-width="3" stroke-linecap="round"/><rect x="11" y="2.500" width="11" height="7" rx="1.500" transform="rotate(45 16.500 6)" fill="${steel}" stroke="${ink}"/>`,
  flute: t => t === 'flute'
    ? `<rect x="2.500" y="9.500" width="19" height="5.500" rx="2.700" transform="rotate(-28 12 12)" fill="${gold}" stroke="${ink}"/><circle cx="9" cy="13.500" r="1" fill="${ink}"/><circle cx="12.500" cy="11.800" r="1" fill="${ink}"/><circle cx="16" cy="10" r="1" fill="${ink}"/>`
    : `<path d="M12 2.500v11" stroke="${wood}" stroke-width="2.600" stroke-linecap="round"/><path d="M6.500 13l5.500 8 5.500-8z" fill="${steel}" stroke="${ink}"/>`,
  net: () => `<circle cx="9" cy="9" r="6.500" fill="${cyan}33" stroke="${steel}" stroke-width="1.800"/><path d="M4.500 9h9M9 4.500v9" stroke="${steel}" stroke-width=".8"/><path d="M13.500 13.500L21 21" stroke="${wood}" stroke-width="2.600" stroke-linecap="round"/>`,
  book: () => `<rect x="5" y="3" width="14" height="18" rx="1.500" fill="${blue}" stroke="${ink}"/><rect x="5" y="3" width="3" height="18" fill="#1d4a99"/><path d="M13.500 8l2 3-2 3-2-3z" fill="${gold}"/>`,
  bottle: () => `<path d="M10 3.500h4v4l3 4v8c0 1.500-1 2-2 2H9c-1 0-2-.5-2-2v-8l3-4z" fill="${cyan}44" stroke="${steel}" stroke-width="1.400"/><rect x="9.800" y="2" width="4.400" height="2.800" fill="${wood}"/><path d="M7.600 14h8.800v5c0 1-.5 1.500-1.500 1.500H9c-1 0-1.400-.5-1.400-1.500z" fill="${red}"/>`,
  somaria: () => `${rod(steel)}<rect x="14" y="2.500" width="7" height="7" rx="1" transform="rotate(45 17.500 6)" fill="${red}" stroke="${ink}"/>`,
  byrna: () => `${rod(steel)}<circle cx="17.500" cy="6.500" r="4.700" fill="none" stroke="${blue}" stroke-width="1.800"/><circle cx="17.500" cy="6.500" r="1.600" fill="${cyan}"/>`,
  cape: () => `<path d="M7 3h10l3.500 17c-3.200 1.500-5.500 1-8.500-1-3 2-5.300 2.500-8.500 1z" fill="${red}" stroke="${ink}"/><path d="M7 3c2.500 2.200 7.500 2.200 10 0" fill="none" stroke="${gold}" stroke-width="1.600"/>`,
  mirror: () => `<ellipse cx="12" cy="9" rx="6.500" ry="7" fill="${cyan}55" stroke="${gold}" stroke-width="2"/><path d="M8.800 6c1-1 3-1.500 4.200-1" stroke="#fff" stroke-width="1.200" fill="none"/><path d="M12 16v6" stroke="${gold}" stroke-width="3"/>`,
  sword: t => `<path d="M12 1.500l2.600 3.500v9.500H9.400V5z" fill="${SWORD[t] || SWORD.fighter}" stroke="${ink}"/><rect x="6.500" y="14.500" width="11" height="2.600" rx="1" fill="${gold}"/><rect x="10.800" y="17" width="2.400" height="4.200" fill="${wood}"/><circle cx="12" cy="22" r="1.200" fill="${gold}"/>`,
  shield: t => `<path d="M12 2l8 3v6c0 5-3.500 9-8 11-4.500-2-8-6-8-11V5z" fill="${SHIELD[t] || SHIELD.fighter}" stroke="${ink}"/><path d="M12 5v15" stroke="#fff5" stroke-width="1.200"/>`,
  mail: t => `<path d="M8 3l4 2 4-2 5 4-3 4-2-1v11H8V10l-2 1-3-4z" fill="${MAIL[t] || green}" stroke="${ink}"/>`,
  gloves: t => `<path d="M7 20v-7L5 8l2-1 2 4V5h2v6V4h2v7V5h2v7V8h2v8c0 3-2 4-5 4z" fill="${t === 'mitts' ? gold : '#c9b08a'}" stroke="${ink}"/>`,
  boots: () => `<path d="M8 3h7v9l6 3v5H7z" fill="${brown}" stroke="${ink}"/><path d="M7 17h14" stroke="${gold}" stroke-width="1.500"/><path d="M1.500 7.500l4.500 1M1.500 11.500l4.500-1M1.500 15.500l4.500-1" stroke="${white}" stroke-width="1.700" stroke-linecap="round"/>`,
  flippers: () => `<path d="M12 2c4 0 7 3 7 7 0 5-3 10-7 13-4-3-7-8-7-13 0-4 3-7 7-7z" fill="${cyan}" stroke="${ink}"/><path d="M12 5v15M8.500 8l-2 8m9-8l2 8" stroke="#fff7" stroke-width="1"/>`,
  pearl: () => `<circle cx="12" cy="12" r="8.500" fill="#f3b6d8" stroke="${ink}"/><circle cx="9" cy="9" r="2.600" fill="#fff9"/>`,
};

export const icon = (id, tier) => `<svg viewBox="0 0 24 24" aria-hidden="true">${(ICONS[id] || (() => ''))(tier)}</svg>`;
