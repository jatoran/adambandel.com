// Original pixel silhouettes and set dressing. All positions stay on the world pixel grid.
const TAU = Math.PI * 2;
export function px(c, x, y, w, h, color) { c.fillStyle = color; c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
export function shape(c, points, color) { c.fillStyle = color; c.beginPath(); points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); c.fill(); }
export function stroke(c, points, color, width = 1) { c.strokeStyle = color; c.lineWidth = width; c.beginPath(); points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke(); }
export function text(c, value, x, y, color, size = 7, align = 'center') { c.font = `bold ${size}px Consolas,monospace`; c.textAlign = align; c.fillStyle = color; c.fillText(value, Math.round(x), Math.round(y)); }
function box(c, x, y, w, h, face, top = '#adc6c5') { px(c, x + 2, y + 5, w, h, '#03101b70'); px(c, x, y, w, h, '#223945'); px(c, x, y, w, h - 4, face); px(c, x + 2, y, w - 4, 2, top); px(c, x + 2, y + h - 4, w - 4, 1, '#060f2040'); }
export function glow(c, x, y, radius, color, alpha = .2) {
  c.save(); c.globalCompositeOperation = 'screen'; c.globalAlpha = alpha; const g = c.createRadialGradient(x, y, 1, x, y, radius); g.addColorStop(0, color); g.addColorStop(1, '#00000000'); c.fillStyle = g; c.fillRect(x - radius, y - radius, radius * 2, radius * 2); c.restore();
}
export function neon(c, value, x, y, color, size = 8) {
  const width = value.length * size * .62;
  box(c, x - width / 2 - 7, y - size - 3, width + 14, size + 10, '#182b3a', '#557185');
  px(c, x - width / 2 - 4, y + 3, width + 8, 1, color); text(c, value, x, y, color, size);
}

export function crew(c, n, time, scale = 1) {
  const walking = n.moving, step = walking ? Math.sin(n.step) : 0, bob = walking ? Math.round(Math.sin(n.step * 2)) : 0;
  const asleep = !walking && n.phase === 'activity' && n.poi?.kind === 'sleep';
  const serial = Number(n.id?.replace(/\D/g, '')) || 0, species = n.species || 'human';
  c.save(); c.translate(Math.round(n.x), Math.round(n.y)); c.scale(scale, scale);
  px(c, -7, -1, 14, 4, '#06111ba0'); px(c, -4, 2, 8, 1, '#050b1333');
  if (n.isPlayer) { c.strokeStyle = '#e3ebbba8'; c.beginPath(); c.ellipse(0, 1, 10, 4, 0, 0, TAU); c.stroke(); }
  px(c, -4, -6 + step * 2, 3, 6, '#1e293b'); px(c, 2, -6 - step * 2, 3, 6, '#1e293b');
  px(c, -5, -1 + step * 2, 4, 2, '#91a5ae'); px(c, 2, -1 - step * 2, 4, 2, '#91a5ae');
  const coat = ['Medic', 'Researcher', 'Medical courier'].includes(n.role) ? '#d7e1d5' : n.color;
  px(c, -6, -15 + bob, 12, 11, '#152b3b'); px(c, -5, -15 + bob, 10, 9, coat); px(c, -3, -15 + bob, 6, 1, '#f3e7cf77');
  px(c, 3, -12 + bob, 2, 6, '#15243444'); px(c, -5, -7 + bob, 10, 2, '#111d3044'); px(c, 0, -7 + bob, 2, 1, '#d9c48e');
  for (const side of [-1, 1]) { px(c, side < 0 ? -7 : 5, -14 + bob + step * side, 2, 7, coat); px(c, side < 0 ? -7 : 5, -8 + bob + step * side, 2, 2, n.skin); }
  if (species === 'synth') {
    box(c, -5, -23 + bob, 10, 9, '#a4bfc0', '#dae3ce'); px(c, -4, -21 + bob, 8, 4, '#1e4154'); px(c, -2, -20 + bob, 5, 2, '#93e8d0');
    px(c, -7, -21 + bob, 2, 4, '#789395'); px(c, 5, -21 + bob, 2, 4, '#789395'); px(c, 0, -26 + bob, 1, 3, '#b9c8b6'); px(c, -1, -27 + bob, 3, 2, '#eec78d'); px(c, -2, -12 + bob, 4, 3, '#89d6c2');
  } else if (species === 'luman') {
    px(c, -5, -24 + bob, 10, 9, n.skin); px(c, -7, -21 + bob, 14, 5, n.skin); px(c, -3, -26 + bob, 6, 2, '#acdccc');
    if (n.direction !== 0) { for (const xx of [-3, 2]) for (const yy of [-22, -18]) { px(c, xx, yy + bob, 2, 2, '#153b43'); px(c, xx, yy + bob, 1, 1, '#e1f7ba'); } }
    px(c, -5, -16 + bob, 10, 1, '#588b8b');
  } else if (species === 'cephalid') {
    px(c, -4, -25 + bob, 8, 2, n.skin); px(c, -6, -23 + bob, 12, 8, n.skin);
    for (let i = 0; i < 4; i++) px(c, -6 + i * 3, -16 + bob, 2, 5 + Math.sin(time * 3 + i) * 2, i % 2 ? n.skin : '#b483a9');
    if (n.direction !== 0) { px(c, -3, -20 + bob, 2, 3, '#334560'); px(c, 2, -20 + bob, 2, 3, '#334560'); px(c, -3, -20 + bob, 1, 1, '#f2e2d0'); }
  } else {
    px(c, -4, -23 + bob, 8, 8, n.skin); px(c, -5, -24 + bob, 10, 4, n.hair); px(c, -5, -21 + bob, 2, 5, n.hair);
    if (serial % 3 === 0) px(c, 3, -22 + bob, 2, 8, n.hair);
    if (n.direction === 0) px(c, -4, -21 + bob, 8, 5, n.hair);
    else { px(c, n.direction === 3 ? -3 : 2, -18 + bob, 1, 2, '#2c3443'); if (n.direction === 1) px(c, -2, -18 + bob, 1, 2, '#2c3443'); px(c, 0, -15 + bob, 2, 1, '#986b69'); }
    if (species === 'sylvan') { stroke(c, [[-3, -23 + bob], [-6, -29 + bob], [-9, -30 + bob]], '#d5c79b', 2); stroke(c, [[3, -23 + bob], [6, -29 + bob], [9, -30 + bob]], '#d5c79b', 2); px(c, -8, -28 + bob, 2, 3, '#92dbb1'); px(c, 7, -28 + bob, 2, 3, '#92dbb1'); }
    else if (n.hat) { px(c, -5, -25 + bob, 10, 3, coat); px(c, -6, -23 + bob, 13, 2, coat); px(c, -1, -24 + bob, 3, 1, '#eddaa8'); }
  }
  if (n.isPlayer) { px(c, -4, -14 + bob, 8, 3, '#addecf'); px(c, -2, -11 + bob, 2, 7, '#70b9b6'); px(c, 4, -12 + bob, 3, 8, '#64657a'); }
  if (n.carrying) { box(c, -7, -12 + bob, 14, 10, { food: '#8db394', parts: '#bd9d73', medicine: '#bda2c6' }[n.carrying]); px(c, -1, -11 + bob, 2, 8, '#ecdcb4'); }
  if (['Engineer', 'Mechanic', 'Technician'].includes(n.role)) { px(c, -4, -14 + bob, 2, 7, '#ebc280'); px(c, 2, -14 + bob, 2, 7, '#ebc280'); px(c, -4, -9 + bob, 8, 1, '#e9debd'); }
  if (n.role === 'Courier' || n.role === 'Medical courier' || n.shipId && serial % 2) { box(c, 4, -12 + bob, 5, 7, n.role === 'Medical courier' ? '#a3cab6' : '#a69077'); px(c, 5, -14 + bob, 3, 2, '#c4b18e'); }
  if (!walking && n.poi?.kind === 'eat') { px(c, 5, -10 + bob, 4, 4, '#e5d4af'); px(c, 6, -11 + bob, 3, 1, '#ad8469'); px(c, 9, -9 + bob, 1, 2, '#e5d4af'); }
  if (n.phase === 'working') {
    px(c, 6, -9, 8, 2, '#a8c9ca'); px(c, 12, -11, 2, 5, '#71868f');
    if (Math.sin(time * 19) > .25) for (let i = 0; i < 4; i++) px(c, 16 + Math.sin(time * 18 + i) * 6, -7 + Math.cos(time * 19 + i) * 8, 1, 2, '#f3d890');
  }
  if (asleep) { text(c, 'z', 9, -22 - Math.sin(time) * 2, '#d4c4e2', 9); }
  if (n.speechUntil > time) {
    px(c, -6, -36, 14, 8, '#061c30'); px(c, -5, -35, 12, 6, '#dfebd7'); px(c, -3, -29, 3, 3, '#dfebd7');
    for (let i = 0; i < 3; i++) px(c, -3 + i * 3, -33, 1, 1, '#426269');
  }
  c.restore();
}

export function furnishing(c, d) {
  const { x, y, w, h, type } = d;
  if (type === 'cherry') {
    box(c, x - 4, y + h - 11, w + 8, 14, '#677b83'); px(c, x + 12, y + 3, 5, h - 12, '#967d8a');
    stroke(c, [[x + 14, y + 24], [x + 4, y + 10]], '#9e8797', 3); stroke(c, [[x + 14, y + 19], [x + 29, y + 5]], '#9e8797', 3);
    for (let i = 0; i < 39; i++) { const xx = Math.sin(i * 7.1) * 21, yy = Math.cos(i * 2.9) * 13; px(c, x + 12 + xx, y + 6 + yy, 7, 5, ['#72577c', '#b575ab', '#d799c4', '#edc2d2', '#9f739e'][i % 5]); }
    return true;
  }
  if (type === 'stage') {
    box(c, x - 4, y + 2, w + 8, h, '#786a88', '#be9fb7'); px(c, x, y + 8, w, h - 14, '#393d59');
    for (let i = 0; i < 6; i++) px(c, x + 5 + i * 17, y + h - 5, 5, 2, '#e9b6ce');
    box(c, x + 24, y + 10, 44, 9, '#4f5b6d'); for (let i = 0; i < 13; i++) px(c, x + 26 + i * 3, y + 11, 2, 4, i % 3 ? '#b6d0cb' : '#303f55');
    for (const xx of [x + 3, x + w - 15]) { box(c, xx, y + 3, 12, 21, '#414f62'); px(c, xx + 3, y + 6, 6, 6, '#172c42'); px(c, xx + 3, y + 15, 6, 5, '#172c42'); }
    neon(c, 'THE CELESTIAL SESSIONS', x + w / 2, y - 9, '#e4b2e5', 7); return true;
  }
  if (type === 'arcade') {
    box(c, x + 2, y - 4, w - 4, h + 4, '#4c4e72', d.color); px(c, x + 4, y - 1, w - 8, 18, '#152b46'); px(c, x + 6, y + 2, w - 12, 12, '#364564');
    for (let i = 0; i < 10; i++) px(c, x + 8 + i * 7 % 15, y + 4 + i * 3 % 9, 2, 1, i % 3 ? d.color : '#e4d7a0');
    px(c, x + 12, y + 11, 4, 2, '#d6dcb0'); px(c, x + 5, y + 19, w - 10, 4, '#8990a2'); px(c, x + 8, y + 19, 2, 3, '#293950'); px(c, x + 20, y + 19, 2, 2, '#f2b894');
    px(c, x + 3, y - 3, w - 6, 2, d.color); px(c, x + 2, y + 6, 1, 19, d.color); return true;
  }
  if (type === 'medpod') {
    box(c, x, y, w, h, '#829aab', '#cde4d9'); px(c, x + 5, y + 4, w - 10, h - 11, '#d4ded4'); px(c, x + 8, y + 6, w - 16, 9, '#f0e9d8');
    px(c, x + 6, y + 20, w - 12, h - 27, '#71aea8'); px(c, x + 8, y + 21, w - 16, 3, '#abddcd');
    px(c, x + w - 4, y + 6, 8, 12, '#36586b'); px(c, x + w - 2, y + 9, 4, 1, '#a0e5d0'); px(c, x + w, y + 7, 1, 5, '#a0e5d0');
    return true;
  }
  if (type === 'departureboard') {
    box(c, x, y - 8, w, h + 8, '#536975', '#e1cfa3'); px(c, x + 3, y - 5, w - 6, h, '#142d40');
    return true;
  }
  if (type === 'baggage' || type === 'conveyor') {
    box(c, x, y, w, h, '#6a8591'); px(c, x + 3, y + 4, w - 6, h - 10, '#273e50');
    for (let xx = 5; xx < w - 4; xx += 5) px(c, x + xx, y + 5, 2, h - 13, '#668188');
    for (let i = 0; i < 3; i++) { const xx = x + 7 + i * (w - 15) / 3; box(c, xx, y + 7, 10, 11, ['#a9957f', '#ae8baf', '#88ac9c'][i]); px(c, xx + 2, y + 5, 6, 2, '#b4c0ad'); }
    return true;
  }
  if (type === 'reactor') {
    box(c, x, y, w, h, '#57798b', '#a9c4ce'); px(c, x + 6, y + 5, w - 12, h - 13, '#162e46');
    for (let i = 0; i < 5; i++) { px(c, x + 10, y + 8 + i * 10, w - 20, 6, '#69b3bd'); px(c, x + 16, y + 9 + i * 10, w - 32, 4, '#bbede1'); }
    px(c, x + 1, y + 11, 3, h - 24, '#ddb875'); px(c, x + w - 4, y + 11, 3, h - 24, '#ddb875'); return true;
  }
  if (type === 'scanner') {
    box(c, x, y, w, h, '#7fa1a6', '#b9ddd2'); px(c, x + 4, y + 3, w - 8, h - 10, '#203f56');
    stroke(c, [[x + 5, y + 14], [x + 11, y + 14], [x + 14, y + 6], [x + 18, y + 20], [x + 22, y + 12], [x + 28, y + 12]], '#8ad8bd'); return true;
  }
  return false;
}

export function districtDetails(c) {
  const pads = [[196, 327, 203, 48, '#a1707750'], [774, 281, 226, 83, '#638fbc30'], [207, 612, 185, 108, '#c2886a40'], [475, 650, 236, 73, '#9274a63a'], [37, 439, 103, 177, '#75486b40'], [483, 866, 223, 108, '#9f8f6c26']];
  for (const [x, y, w, h, color] of pads) { px(c, x, y, w, h, color); stroke(c, [[x + 3, y + 3], [x + w - 3, y + 3], [x + w - 3, y + h - 3], [x + 3, y + h - 3], [x + 3, y + 3]], '#dbc8b330'); }
  for (const [x, y, value, color] of [[303, 215, 'OFFWORLD EXCHANGE', '#efbf89'], [591, 211, 'BOTANICAL CONSERVATORY', '#a9dfb4'], [891, 215, 'PELAGO / OBSERVATION', '#9cd9e8'], [295, 557, 'THE BLUE HOUR', '#f2b88f'], [588, 555, 'SLEEP WELL, TRAVELER', '#d9b2dd'], [890, 555, 'REPAIR · REFIT · REPEAT', '#e9c784'], [87, 429, 'LUCKY STAR', '#f0a4d1'], [301, 806, 'WAYFARER +', '#aae6cf'], [886, 812, 'FREIGHT / AUTHORIZED CREW', '#e7b886']]) neon(c, value, x, y, color, value.length > 20 ? 6 : 8);
  // Organic stone paths, moss, ferns, and beds of luminous flowers.
  for (const [baseX, baseY] of [[478, 268], [689, 269], [476, 348], [690, 353]]) {
    for (let i = 0; i < 22; i++) { const x = baseX + Math.sin(i * 2.31) * 14, y = baseY + Math.cos(i * 3.41) * 18; px(c, x, y, 3, 4, ['#3e746a', '#76ad8d', '#a3c68e'][i % 3]); if (i % 4 === 0) { px(c, x, y - 2, 3, 2, '#efb9ce'); px(c, x + 1, y - 1, 1, 1, '#ebdeb2'); } }
  }
  for (let i = 0; i < 14; i++) { const x = 516 + (i % 7) * 23, y = 349 + Math.floor(i / 7) * 13; px(c, x, y, 12, 7, '#b3b6a21e'); }
  // Blue-green glass over the rotunda, with a stepped crown and fine structural ribs.
  stroke(c, [[465, 28], [480, 11], [704, 11], [723, 28]], '#84adbf', 3);
  for (let x = 486; x < 707; x += 28) stroke(c, [[x, 12], [x - 7, 30]], '#517b9c', 2);
  px(c, 487, 16, 207, 6, '#91b8cb2b');
  // Warm string lights and shop curtains around the market.
  stroke(c, [[191, 250], [229, 260], [279, 253], [330, 264], [411, 250]], '#6e8c96');
  for (let i = 0; i < 14; i++) { const x = 195 + i * 16, y = 255 + Math.sin(i * .5) * 5; px(c, x, y, 2, 3, i % 3 ? '#efcf95' : '#e9a5b6'); }
  for (let i = 0; i < 6; i++) { px(c, 765 + i * 40, 907, 24, 2, '#d9b27555'); px(c, 765 + i * 40, 940, 24, 2, '#d9b27555'); }
}

export function vessel(c, ship, time) {
  const { x, y, color, accent, style, stage } = ship;
  const wide = style === 1 ? 42 : style === 4 ? 49 : 35, length = style === 1 ? 116 : style === 3 ? 115 : style === 4 ? 78 : 75;
  c.save(); c.translate(Math.round(x), Math.round(y)); c.rotate(ship.angle || 0);
  if (stage === 'holding') c.globalAlpha = .72;
  const thrust = ['approach', 'departing', 'holding'].includes(stage), docking = stage === 'docking';
  if (thrust || docking) {
    for (const yy of [-wide + 13, wide - 13]) {
      const tail = (thrust ? 30 : 9) + (Math.sin(time * 27 + yy) + 1) * 6;
      shape(c, [[length - 3, yy - 5], [length + tail + 14, yy], [length - 3, yy + 5]], '#689ed532');
      shape(c, [[length, yy - 3], [length + tail, yy], [length, yy + 3]], '#8bd7e8'); px(c, length, yy - 1, tail * .48, 2, '#e4f5e3');
    }
  }
  if (stage === 'undocking' || stage === 'turning') { const pulse = 5 + Math.sin(time * 24) * 3; px(c, -62 - pulse, -10, pulse, 2, '#bfe8eeaa'); if (stage === 'turning') px(c, 30, wide, 2, pulse, '#bfe8eeaa'); else px(c, -62 - pulse, 10, pulse, 2, '#bfe8eeaa'); }
  if (style === 0) {
    shape(c, [[-59, -7], [-22, -20], [5, -19], [24, -31], [66, -29], [76, -18], [73, 20], [25, 31], [4, 18], [-22, 17], [-59, 7]], '#223e52');
    shape(c, [[-59, -7], [-21, -18], [5, -17], [25, -30], [62, -27], [70, -14], [64, 14], [25, 26], [2, 13], [-22, 12], [-59, 5]], color);
    shape(c, [[-46, -6], [-24, -13], [-10, -10], [-8, 6], [-27, 7]], '#356c84'); px(c, -29, -10, 13, 3, '#a8d5d9'); px(c, -3, -15, 6, 29, accent);
    for (const yy of [-23, 17]) { box(c, 27, yy, 48, 9, '#526d80'); px(c, 32, yy + 1, 33, 2, accent); }
    box(c, 14, -8, 42, 15, '#718592'); for (let xx = 19; xx < 53; xx += 5) px(c, xx, -5, 2, 7, '#355168');
  } else if (style === 1) {
    box(c, -24, -35, 127, 72, '#475b68', '#acb7a6'); box(c, -43, -17, 39, 36, color); shape(c, [[-59, -7], [-43, -15], [-43, 13], [-59, 7]], color);
    px(c, -49, -8, 24, 13, '#2b536b'); px(c, -44, -7, 17, 3, '#aed8d7');
    for (const yy of [-42, 29]) { box(c, -9, yy, 124, 13, '#596f7b', '#a1b8b1'); px(c, 1, yy + 3, 83, 3, accent); px(c, 110, yy + 2, 8, 8, '#7bbfce'); }
    for (let i = 0; i < (ship.kind === 'salvage' ? 3 : 5); i++) {
      box(c, -13 + i * 22, -27, 19, 55, i % 2 ? color : '#a89780', '#ced0b1');
      for (let k = 0; k < 5; k++) px(c, -10 + i * 22, -22 + k * 9, 13, 1, '#293e5055'); px(c, -7 + i * 22, -5, 7, 7, '#d7c690'); px(c, -6 + i * 22, -3, 5, 2, '#5a6570');
    }
    if (ship.kind === 'salvage') for (const side of [-1, 1]) stroke(c, [[-16, side * 29], [-49, side * 28], [-66, side * 17]], '#b9c5b5', 4);
  } else if (style === 2) {
    shape(c, [[-59, -8], [-37, -20], [27, -21], [62, -13], [75, -5], [75, 12], [32, 20], [-36, 18], [-59, 7]], '#3b586d');
    shape(c, [[-59, -7], [-32, -19], [31, -17], [67, -8], [65, 9], [28, 14], [-35, 12], [-59, 5]], color);
    px(c, -46, -8, 24, 14, '#35667f'); px(c, -42, -7, 17, 4, '#b7d9dd');
    for (const yy of [-36, 25]) { box(c, -13, yy, 65, 12, '#3b556d', '#83aec2'); for (let i = 0; i < 6; i++) { px(c, -10 + i * 10, yy + 2, 8, 7, '#416d8a'); px(c, -9 + i * 10, yy + 2, 6, 1, '#80afbf'); } }
    box(c, 7, -13, 36, 27, '#748ea2'); c.fillStyle = '#bfc5d0'; c.beginPath(); c.ellipse(25, -2, 15, 12, -.3, 0, TAU); c.fill(); c.fillStyle = '#829aad'; c.beginPath(); c.ellipse(25, -4, 12, 8, -.3, 0, TAU); c.fill(); stroke(c, [[25, -4], [32, -24]], '#e1d6cd', 2); px(c, 31, -26, 3, 4, accent);
  } else if (style === 3 || style === 5) {
    shape(c, [[-59, -8], [-40, -20], [-10, -28], [83, -28], [111, -17], [116, -5], [111, 17], [80, 29], [-13, 25], [-41, 18], [-59, 7]], '#355065');
    shape(c, [[-59, -7], [-38, -18], [-8, -27], [82, -25], [106, -15], [110, 10], [79, 23], [-10, 20], [-38, 13], [-59, 5]], color);
    px(c, -50, -8, 21, 12, '#376a81'); px(c, -46, -7, 15, 3, '#b9e0d9');
    px(c, -20, -13, 110, 3, accent); px(c, -20, 12, 110, 3, accent);
    for (let i = 0; i < 9; i++) { px(c, -15 + i * 11, -23, 6, 6, '#558a9f'); px(c, -15 + i * 11, -22, 6, 2, '#b0d9d3'); px(c, -15 + i * 11, 17, 6, 3, '#50778a'); }
    for (const yy of [-35, 24]) { box(c, 45, yy, 68, 11, '#778c9a'); px(c, 53, yy + 1, 46, 2, accent); px(c, 109, yy + 2, 7, 6, '#b8ddd7'); }
    if (style === 5) { px(c, 24, -10, 8, 21, '#c77c85'); px(c, 17, -3, 22, 7, '#c77c85'); }
    else { box(c, 0, -6, 83, 14, '#879eac', '#c2d6d6'); px(c, 8, -3, 66, 5, '#abc4c7'); }
  } else {
    // A living solar sail: ribbed, translucent fins around a luminous seed hull.
    for (const side of [-1, 1]) {
      shape(c, [[-27, 0], [8, side * 48], [69, side * 43], [48, side * 11]], accent + '69');
      stroke(c, [[-27, 0], [8, side * 48], [69, side * 43], [48, side * 11]], accent, 2);
      for (let i = 0; i < 5; i++) stroke(c, [[-17 + i * 12, side * 6], [10 + i * 12, side * 44]], color + 'aa');
    }
    shape(c, [[-59, 0], [-24, -14], [33, -17], [77, 0], [33, 18], [-24, 14]], '#3b666c');
    shape(c, [[-59, 0], [-20, -12], [36, -12], [68, -1], [29, 10], [-22, 9]], color);
    shape(c, [[-40, 0], [-14, -7], [20, -6], [39, 0], [14, 6], [-17, 5]], '#679fa2');
    for (let i = 0; i < 6; i++) px(c, -20 + i * 10, -2, 4, 3, '#d5efd6');
  }
  px(c, -61, -5, 4, 10, '#adcbc3'); px(c, -61, -3, 2, 6, '#f2d996');
  px(c, length - 9, -wide + 4, 3, 2, Math.sin(time * 3 + ship.berthId) > 0 ? '#f2b8a3' : '#724f62'); px(c, length - 9, wide - 5, 3, 2, '#abebd2');
  c.restore();
  text(c, ship.name.toUpperCase(), x + 19, y + wide + 19, '#b6d3dcb0', 7);
  if (stage === 'holding') text(c, 'HOLDING PATTERN', x + 19, y + wide + 29, '#c5ac84a0', 5);
}

export function cargoDrone(c, d, time) {
  c.save(); c.translate(Math.round(d.x), Math.round(d.y));
  px(c, -10, -2, 21, 8, '#08162866');
  box(c, -9, -10, 18, 13, '#7d999e', '#c6d5bb'); px(c, -12, -7, 3, 8, '#3d5264'); px(c, 9, -7, 3, 8, '#3d5264');
  px(c, -5, -8, 10, 4, '#213e52'); px(c, -3, -7, 6, 1, '#aeeecb'); px(c, -6, 1, 12, 1, '#eed399');
  if (d.carrying) { box(c, -7, -20, 14, 11, { food: '#8db394', parts: '#bd9d73', medicine: '#bda2c6' }[d.carrying]); px(c, -1, -18, 2, 7, '#ebd9a8'); }
  if (d.moving && Math.sin(time * 12) > 0) { px(c, -12, 1, 3, 1, '#90c5bc'); px(c, 9, 1, 3, 1, '#90c5bc'); }
  c.restore();
}
