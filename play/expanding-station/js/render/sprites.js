/*
 * Character and creature sprites: crew (cached per look / pose / frame / facing), sleeping and
 * downed poses, moths, freighters and passenger shuttles (either facing), small craft for the
 * zoomed-out views, outpost pods in flight, and crew portraits for the HUD.
 *
 * Crew sprites are 5 x 10 px pixel maps (feet at the anchor). Every sprite also yields a black
 * mask for the emissive layer, so glow behind a character is occluded (layer contract).
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const { rgba, shade, mix } = SS.util;

  const PANTS = '#2a2838';
  const BOOTS = '#16141e';
  const EYE = '#1a1420';

  /* Pixel maps for a right-facing crew member. Letters: h hair, s skin, e eye, u uniform, d dark
   * uniform, t trim (glows), p pants, b boots, '.' empty. */
  const HEADS = [
    ['.hhh.', '.hse.', '.sss.'],
    ['.hhh.', 'hhse.', 'h.ss.'],
    ['..h..', '.hhh.', '.hse.', '.sss.'],
    ['.hss.', '.sse.', '.sss.'],
    ['..h..', '.shs.', '.sse.', '.sss.'],
  ];
  const BODY = ['uuuuu', 'uuutu', 'suuus', '.ddd.'];
  const BODY_WORK = [['uuuuu', 'uuutu', 'suuu.', '.ddd.'], ['uuuus', 'uuutu', 'suuu.', '.ddd.']];
  const LEGS = {
    stand: ['.p.p.', '.p.p.', '.b.b.'],
    walkB: ['.pp..', '..p..', '.b.b.'],
    sit: ['.ppp.', '.b.b.'],
  };

  const cache = new Map();

  function colorOf(ch, c) {
    const role = D.ROLE[c.role] || D.ROLES[0];
    switch (ch) {
      case 'h':
        return c.look.hair;
      case 's':
        return c.look.skin;
      case 'e':
        return EYE;
      case 'u':
        return role.uniform;
      case 'd':
        return role.dark;
      case 't':
        return role.trim;
      case 'p':
        return PANTS;
      case 'b':
        return BOOTS;
      default:
        return null;
    }
  }

  /* Returns { alb, mask, emit, w, h } for a pose: stand | walkB | sit | work0 | work1. */
  function crewSprite(c, pose, facing) {
    const key = `${c.id}|${c.role}|${c.look.hair}|${c.look.skin}|${c.look.hairStyle}|${pose}|${facing}`;
    let s = cache.get(key);
    if (s) return s;
    const head = HEADS[c.look.hairStyle % HEADS.length];
    let body = BODY;
    if (pose === 'work0') body = BODY_WORK[0];
    if (pose === 'work1') body = BODY_WORK[1];
    const legs = pose === 'walkB' ? LEGS.walkB : pose === 'sit' ? LEGS.sit : LEGS.stand;
    const rows = head.concat(body, legs);
    // One pixel of dark outline on every side keeps characters readable on busy, tinted floors.
    const h = rows.length + 2;
    const w = 7;
    const at = (x, y) => (y >= 0 && y < rows.length && x >= 0 && x < 5 ? rows[y][facing > 0 ? x : 4 - x] : '.');
    const alb = SS.makeCanvas(w, h);
    const mask = SS.makeCanvas(w, h);
    const emit = SS.makeCanvas(w, h);
    for (let y = -1; y <= rows.length; y++) {
      for (let x = -1; x <= 5; x++) {
        const ch = at(x, y);
        const col = colorOf(ch, c);
        if (!col) {
          const edge = colorOf(at(x - 1, y), c) || colorOf(at(x + 1, y), c) || colorOf(at(x, y - 1), c) || colorOf(at(x, y + 1), c);
          if (edge) {
            alb.ctx.fillStyle = 'rgba(8,6,20,0.85)';
            alb.ctx.fillRect(x + 1, y + 1, 1, 1);
            mask.ctx.fillStyle = '#000';
            mask.ctx.fillRect(x + 1, y + 1, 1, 1);
          }
          continue;
        }
        alb.ctx.fillStyle = col;
        alb.ctx.fillRect(x + 1, y + 1, 1, 1);
        mask.ctx.fillStyle = '#000';
        mask.ctx.fillRect(x + 1, y + 1, 1, 1);
        // Faint self-glow so crew stay legible in dim or tinted rooms; trim glows brighter.
        emit.ctx.fillStyle = ch === 't' ? shade(col, 0.75) : shade(col, 0.16);
        emit.ctx.fillRect(x + 1, y + 1, 1, 1);
      }
    }
    s = { alb: alb.canvas, mask: mask.canvas, emit: emit.canvas, w, h };
    if (cache.size > 600) cache.clear();
    cache.set(key, s);
    return s;
  }

  /* Draws a standing / walking / sitting / working crew member with feet at (x, y). */
  function drawCrew(Actx, Ectx, c, x, y, pose, facing) {
    const s = crewSprite(c, pose, facing);
    const px = Math.round(x) - 3;
    const py = Math.round(y) - s.h + 1;
    Actx.fillStyle = 'rgba(0,0,0,0.3)';
    Actx.fillRect(px + 1, Math.round(y) - 1, 5, 1);
    Actx.drawImage(s.alb, px, py);
    Ectx.drawImage(s.mask, px, py);
    Ectx.globalCompositeOperation = 'lighter';
    Ectx.drawImage(s.emit, px, py);
    Ectx.globalCompositeOperation = 'source-over';
  }

  /* Head peeking out of a bed (sleeping). (x, y) is the pillow point. */
  function drawSleeper(A, E, c, x, y, t) {
    x = Math.round(x);
    y = Math.round(y);
    E.rect(x - 2, y - 2, 4, 3, '#000');
    A.rect(x - 2, y - 2, 3, 1, c.look.hair);
    A.rect(x - 1, y - 1, 3, 2, c.look.skin);
    A.px(x - 2, y - 1, c.look.hair);
    // Floating "z" every few seconds.
    const ph = (t * 0.6 + c.id * 0.37) % 1;
    if (ph < 0.7) E.px(x + 3 + Math.round(ph * 3), y - 4 - Math.round(ph * 7), rgba('#9ab8ff', 0.8 * (1 - ph)));
  }

  /* Crew lying on the floor (downed), with a pulsing distress marker. */
  function drawDowned(A, E, c, x, y, t) {
    x = Math.round(x);
    y = Math.round(y);
    const role = D.ROLE[c.role];
    E.rect(x - 4, y - 3, 9, 3, '#000');
    A.rect(x - 4, y - 3, 2, 1, c.look.hair);
    A.rect(x - 4, y - 2, 2, 1, c.look.skin);
    A.rect(x - 2, y - 3, 4, 2, role.uniform);
    A.rect(x + 2, y - 2, 2, 1, PANTS);
    A.px(x + 4, y - 2, BOOTS);
    A.rect(x - 3, y - 1, 6, 1, 'rgba(120,10,20,0.6)');
    if (Math.sin(t * 6) > 0) {
      E.rect(x, y - 9, 1, 3, '#ff3a4a');
      E.px(x, y - 5, '#ff3a4a');
    }
  }

  /* Moths: luminous wings in the emissive layer, dark bodies in albedo. */
  function drawMoth(A, E, m, x, y, t) {
    x = Math.round(x);
    y = Math.round(y);
    const def = D.CREATURES[m.kind];
    const flap = Math.sin(m.phase * (m.kind === 'lantern' ? 9 : 22)) > 0;
    if (m.kind === 'lantern') {
      const wy = flap ? -3 : 1;
      E.poly([x - 1, y - 1, x - 9, y - 4 + wy, x - 10, y + wy + 1, x - 2, y + 2], '#1c6a7a');
      E.poly([x + 1, y - 1, x + 9, y - 4 + wy, x + 10, y + wy + 1, x + 2, y + 2], '#1c6a7a');
      E.line(x - 2, y - 1, x - 9, y - 4 + wy, '#8ff6ff');
      E.line(x + 2, y - 1, x + 9, y - 4 + wy, '#8ff6ff');
      E.px(x - 6, y - 1 + Math.round(wy / 2), '#e8ffff');
      E.px(x + 6, y - 1 + Math.round(wy / 2), '#e8ffff');
      A.rect(x - 1, y - 3, 2, 7, '#1a1828');
      E.rect(x - 1, y - 3, 2, 3, '#000');
      E.rect(x - 1, y, 2, 4, Math.sin(t * 5 + m.id) > 0 ? '#ffd27a' : '#ffb040');
      A.px(x - 2, y - 5, '#3a3858');
      A.px(x + 2, y - 5, '#3a3858');
      E.px(x - 2, y - 6, '#ffe08a');
      E.px(x + 2, y - 6, '#ffe08a');
    } else {
      // Glimmer moth: two luminous wing pairs around a dark body, flapping.
      const up = flap;
      const tip = up ? -5 : 2;
      for (const s of [-1, 1]) {
        E.poly([x + s, y - 1, x + s * 7, y + tip - 1, x + s * 6, y + tip + 2, x + s, y + 2], '#1f6f80');
        E.line(x + s, y - 1, x + s * 7, y + tip - 1, def.color);
        E.px(x + s * 7, y + tip - 1, '#ffffff');
        E.px(x + s * 4, y + Math.round(tip / 2), '#e8ffff');
        E.poly([x + s, y + 1, x + s * 4, y + 4, x + s * 2, y + 4], '#2a8a9a');
      }
      A.rect(x, y - 2, 1, 5, '#1a1828');
      E.rect(x, y - 2, 1, 2, '#000');
      E.rect(x, y, 1, 3, '#bff8ff');
      E.px(x - 1, y - 3, '#9ff6ff');
      E.px(x + 1, y - 3, '#9ff6ff');
    }
  }

  /* Hull colors: ship freighters (grey with an orange stripe) and visiting passenger shuttles (warm white, teal stripe, lit windows). */
  const SHUTTLE = {
    freighter: { hull: '#c9ccd8', belly: '#8a8ea4', top: '#f2f4fa', stripe: '#e07b2a', windows: false },
    passenger: { hull: '#e6dcc4', belly: '#a89c84', top: '#fff8e8', stripe: '#3fc0a0', windows: true },
  };

  /* Shuttle hull, nose toward screen-right (facing 1) or screen-left (facing -1). */
  function drawShuttle(A, E, sx, sy, thrust, t, plume, kind = 'freighter', facing = 1) {
    sx = Math.round(sx);
    sy = Math.round(sy);
    const f = facing < 0 ? -1 : 1;
    const X = (dx) => sx + dx * f;
    const pal = SHUTTLE[kind] || SHUTTLE.freighter;
    const hull = [X(-18), sy - 2, X(-6), sy - 9, X(14), sy + 1, X(18), sy + 6, X(4), sy + 10, X(-14), sy + 4];
    A.poly(hull, pal.hull);
    E.poly(hull, '#000');
    A.poly([X(-18), sy - 2, X(4), sy + 10, X(-14), sy + 4], pal.belly);
    A.line(X(-6), sy - 9, X(14), sy + 1, pal.top);
    A.line(X(-10), sy - 2, X(8), sy + 5, pal.stripe);
    A.rect(Math.min(X(9), X(13)), sy, 4, 3, '#1a2a3a');
    E.rect(Math.min(X(10), X(13)), sy, 3, 2, '#2a8aa8');
    if (pal.windows) for (let i = 0; i < 4; i++) E.px(X(-8 + i * 4), sy - 3 + i * 2, '#ffe6a0');
    if (thrust > 0) {
      for (let i = 0; i < 16; i++) {
        const k = 1 - i / 16;
        E.ellipse(X(-16 - i * 2), sy - 1 - i, 2.5 * k + 1, 2 * k + 1, plume(0.9 * k));
      }
    } else if (thrust < 0) {
      E.rect(Math.min(X(18), X(21)), sy + 5, 3, 2, plume(0.8));
    }
    E.px(X(-2), sy - 6, Math.sin(t * 4) > 0.5 ? '#ff4a3a' : '#2a0808');
  }

  /* Small craft for zoomed-out views: a lit hull a few pixels long with an engine glow. */
  function drawCraft(A, E, sx, sy, dx, dy, col, t, size = 1) {
    const l = Math.hypot(dx, dy) || 1;
    const ux = dx / l;
    const uy = dy / l;
    const s = size;
    for (let i = -1; i <= 1; i++) A.px(sx + ux * i * s, sy + uy * i * s, '#c9ccd8');
    E.px(sx + ux * 2 * s, sy + uy * 2 * s, '#ffffff');
    E.px(sx - ux * 2 * s, sy - uy * 2 * s, Math.sin(t * 20) > 0 ? col : '#4a8aff');
  }

  /* Outpost pod in flight: a white capsule with a green band and a thruster underneath. */
  function drawPodCraft(A, E, sx, sy, t, plume, burn) {
    sx = Math.round(sx);
    sy = Math.round(sy);
    A.rect(sx - 5, sy - 8, 10, 10, '#d8dcec');
    A.rect(sx - 5, sy - 8, 10, 1, '#ffffff');
    A.rect(sx + 2, sy - 7, 3, 9, '#9aa0bc');
    E.rect(sx - 5, sy - 8, 10, 10, '#000');
    E.rect(sx - 5, sy - 3, 10, 1, '#7cff9b');
    A.rect(sx - 1, sy - 12, 3, 4, '#c8752d');
    for (const ox of [-5, 4]) A.line(sx + ox, sy + 2, sx + ox + (ox < 0 ? -2 : 2), sy + 5, '#8a8eb0');
    if (burn) for (let i = 0; i < 8; i++) E.ellipse(sx, sy + 4 + i * 2, 2.6 * (1 - i / 8) + 0.6, 1.4, plume(0.9 * (1 - i / 8)));
    if (Math.sin(t * 6) > 0) E.px(sx, sy - 13, '#7cff9b');
  }

  /* 20 x 20 portrait for HUD panels. */
  function drawPortrait(canvas, c) {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 20, 20);
    const P = new SS.Painter(ctx);
    const role = D.ROLE[c.role];
    const dead = c.status === 'dead';
    const skin = dead ? mix(c.look.skin, '#6a6a7a', 0.6) : c.look.skin;
    const hair = dead ? mix(c.look.hair, '#4a4a5a', 0.5) : c.look.hair;
    P.rect(0, 0, 20, 20, shade(role.uniform, 0.22));
    P.rect(0, 0, 20, 7, shade(role.uniform, 0.3));
    P.dither(0, 7, 20, 2, shade(role.uniform, 0.3), 0);
    // Shoulders and collar.
    P.poly([1, 20, 2, 16, 6, 14, 14, 14, 18, 16, 19, 20], role.uniform);
    P.poly([6, 14, 14, 14, 12, 17, 8, 17], role.dark);
    P.rect(8, 15, 4, 1, role.trim);
    P.px(5, 17, role.trim);
    // Neck and head.
    P.rect(8, 12, 4, 3, shade(skin, 0.85));
    P.ellipse(10, 8.5, 4.6, 5.2, skin);
    P.rect(6, 9, 1, 2, shade(skin, 0.85));
    // Hair by style.
    switch (c.look.hairStyle % 5) {
      case 0:
        P.ellipse(10, 5.2, 4.8, 2.6, hair);
        P.rect(5, 5, 2, 3, hair);
        break;
      case 1:
        P.ellipse(10, 5.2, 5, 2.8, hair);
        P.rect(5, 5, 2, 9, hair);
        P.rect(13, 5, 2, 9, hair);
        break;
      case 2:
        P.ellipse(10, 5.4, 4.8, 2.4, hair);
        P.ellipse(10, 2.2, 2.2, 1.8, hair);
        break;
      case 3:
        P.ellipse(10, 4.6, 4.4, 1.8, shade(hair, 0.85));
        break;
      default:
        P.rect(9, 1, 2, 6, hair);
        P.rect(8, 3, 4, 2, hair);
        break;
    }
    // Face.
    if (dead) {
      P.px(8, 9, EYE);
      P.px(12, 9, EYE);
      P.px(7, 8, EYE);
      P.px(13, 8, EYE);
    } else {
      P.rect(8, 9, 1, 1, EYE);
      P.rect(12, 9, 1, 1, EYE);
      P.px(8, 8, shade(hair, 0.8));
      P.px(12, 8, shade(hair, 0.8));
    }
    P.rect(9, 11, 2, 1, shade(skin, 0.7));
    P.px(10, 10, shade(skin, 0.88));
  }

  SS.Sprites = { crewSprite, drawCrew, drawSleeper, drawDowned, drawMoth, drawShuttle, drawCraft, drawPodCraft, drawPortrait };
})();
