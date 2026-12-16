import { IndustrialRenderer } from './industrial-renderer.js';
import { freighter, smallCraft, hash, text, panel, px, glow } from './industrial-art.js';
import { HOME, TEMPLATE, RESOURCES } from './company-catalog.js';
import { COMPANY_FACILITIES, facilityAt, assignmentFor } from './company-hud.js';

export function drawTemplate(canvas, id) {
  const t = TEMPLATE[id],
    c = canvas.getContext('2d');
  const w = (canvas.width = 360),
    h = (canvas.height = 130);
  c.imageSmoothingEnabled = false;
  c.fillStyle = '#0b1c27';
  c.fillRect(0, 0, w, h);
  c.strokeStyle = '#18323d';
  c.lineWidth = 1;
  for (let x = 0; x < w; x += 24) {
    c.beginPath();
    c.moveTo(x, 0);
    c.lineTo(x, h);
    c.stroke();
  }
  for (let y = 0; y < h; y += 24) {
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(w, y);
    c.stroke();
  }
  const civilian = !!t.income,
    naval = ['escort', 'frigate', 'destroyer'].includes(id),
    rig = !!t.environments;
  const color = naval ? '#8c9daa' : civilian ? '#d7ceb0' : rig ? '#c5a779' : '#8ac0b7';
  c.save();
  c.translate(w / 2, h / 2);
  c.scale(0.48, 0.48);
  const length = t.tier * 70 + (rig ? 300 : civilian ? 360 : 250),
    width = rig ? 130 : civilian ? 118 : naval ? 94 : 108;
  freighter(c, { x: -length / 2, y: 0, length, width, color, name: t.name }, 0);
  if (rig)
    for (const side of [-1, 1]) {
      panel(c, -50, side * 96 - 12, 180, 24, '#796d52', '#c3a975');
      px(c, 0, side * 62, 6, side * 28, '#dbbb7e');
    }
  if (naval)
    for (const side of [-1, 1])
      for (let i = 0; i < t.tier; i++) panel(c, -70 + i * 62, side * 55 - 7, 42, 14, '#596d7a', '#a4b7bd');
  c.restore();
  text(c, `CLASS ${String(t.tier).padStart(2, '0')}`, 42, 117, '#668891', 8);
  text(c, 'STANDARD PATTERN', 282, 117, '#668891', 8);
}

export function drawOutpost(canvas, site, time) {
  const c = canvas.getContext('2d');
  canvas.width = 600;
  canvas.height = 220;
  c.scale(2, 2);
  c.imageSmoothingEnabled = false;
  c.fillStyle = '#071825';
  c.fillRect(0, 0, 300, 110);
  for (let i = 0; i < 70; i++) px(c, hash(i, 4) * 300, hash(i, 5) * 110, 1, 1, '#8199a5');
  const gas = site.kind === 'gas',
    stellar = ['star', 'neutron', 'blackhole'].includes(site.kind);
  if (gas) {
    for (let y = 0; y < 110; y += 3)
      px(c, 0, y, 300, 3, ['#786b67', '#9b826e', '#b9a085', '#84726a'][Math.floor(y / 9) % 4]);
    for (let i = 0; i < 18; i++)
      px(c, hash(i, 10) * 300, 65 + hash(i, 12) * 30, 26 + hash(i, 9) * 60, 3, '#c9b29770');
  } else if (stellar) {
    glow(c, 265, 130, 150, site.kind === 'blackhole' ? '#d5996c' : '#99d9e8', 0.4);
    c.strokeStyle = site.kind === 'blackhole' ? '#dd9f66' : '#aac8cd';
    c.lineWidth = 12;
    c.beginPath();
    c.ellipse(255, 120, 83, 36, -0.4, 0, Math.PI * 2);
    c.stroke();
  } else {
    for (let i = 0; i < 35; i++) {
      const x = hash(i, 16) * 300,
        y = 76 + hash(i, 21) * 34,
        w = 8 + hash(i, 6) * 28;
      panel(
        c,
        x,
        y,
        w,
        w * 0.55,
        site.kind === 'ice' ? '#6f8c9c' : '#746b61',
        site.kind === 'crystal' ? '#c1aed1' : '#ac9a81'
      );
    }
  }
  for (const x of [58, 115, 178, 237]) {
    px(c, x, 61, 4, 23, '#788f94');
    px(c, x - 4, 82, 12, 3, '#a4b2a1');
    if (gas) glow(c, x + 2, 85, 10, '#9dcad5', 0.3);
    else if (!stellar) px(c, x, 85, 3, 12, Math.floor(time * 2) % 2 ? '#dbb46f' : '#8a9c8b');
  }
  panel(c, 35, 49, 230, 18, '#3f5967', '#b3bca5');
  px(c, 41, 52, 218, 3, '#d6b478');
  for (let i = 0; i < 7; i++) px(c, 43 + i * 32, 64, 14, 2, '#899e9c');
  panel(c, 111, 24, 73, 28, '#506f7a', '#b9c8bd');
  panel(c, 118, 29, 59, 12, '#142c3c', '#78949e');
  for (let i = 0; i < 5; i++) px(c, 123 + i * 10, 32, 6, 4, '#afccbe');
  px(c, 142, 12, 4, 13, '#abb9b0');
  px(c, 135, 11, 18, 3, '#cebd97');
  px(c, 143, 8, 3, 3, Math.floor(time) % 2 ? '#dcb17b' : '#68746e');
  for (const x of [47, 218]) {
    panel(c, x, 30, 32, 18, '#8a8067', '#c9b685');
    for (let j = 0; j < 3; j++) px(c, x + 5 + j * 9, 33, 2, 13, '#445568');
  }
  if (site.outpost?.refinery) {
    panel(c, 191, 18, 14, 32, '#688b8e', '#bdd5c1');
    px(c, 196, 23, 4, 18, '#9dcab9');
  }
  for (let i = 0; i < (site.outpost?.level || 1) * 2; i++)
    panel(c, 74 + i * 19, 43, 14, 7, '#bb9d6a', '#e0c18a');
  smallCraft(c, 30 + ((time * 4) % 240), 15, 0, time, 'tug', 0.2);
  text(
    c,
    gas ? 'ATMOSPHERIC PLATFORM' : stellar ? 'ORBITAL COLLECTOR' : 'REMOTE EXTRACTION',
    73,
    104,
    '#d7c8a6',
    6
  );
}

export class CompanyRenderer extends IndustrialRenderer {
  constructor(canvas, sim) {
    super(canvas, sim);
    this.mode = 'station';
    this.selectedSite = 'cinder';
    this.camera = { x: 7150, y: 3480, zoom: 0.29, targetZoom: 0.29 };
  }
  resize() {
    super.resize();
    const hud = document.getElementById('management-hud').getBoundingClientRect();
    const stacked = this.width <= 760;
    this.viewBounds = {
      left: 16,
      right: stacked ? this.width - 16 : hud.left - 18,
      top: 196,
      bottom: stacked ? hud.top - 14 : this.height - 102,
    };
    this.viewBounds.width = this.viewBounds.right - this.viewBounds.left;
    this.viewBounds.height = this.viewBounds.bottom - this.viewBounds.top;
    this.centerX = (this.viewBounds.left + this.viewBounds.right) / 2;
    this.centerY = (84 + this.viewBounds.bottom) / 2;
    this.fitZoom = Math.min(this.viewBounds.width / 11700, (this.viewBounds.bottom - 115) / 8500);
    if (this.overview) this.camera.targetZoom = Math.max(0.04, this.fitZoom);
  }
  cargo(time) {
    super.cargo(time);
    this.ctx.save();
    this.ctx.translate(0, -22);
    super.cargo(time, this.sim.companyFreight);
    this.ctx.restore();
  }
  sitePoint(site) {
    const bounds = this.viewBounds;
    if (this.compactGalaxy() && (site.id || site.name === 'Perihelion')) {
      const positions = {
        vesper: [0, 0],
        helix: [1, 0],
        pulsar: [2, 0],
        cinder: [0, 1],
        anvil: [2, 1],
        brine: [0, 2],
        choir: [1, 2],
        umbra: [2, 2],
      };
      const [col, row] = positions[site.id] || [1, 1];
      return {
        x: bounds.left + 43 + (col * (bounds.width - 86)) / 2,
        y: bounds.top + 22 + row * Math.max(42, (bounds.height - 58) / 2),
      };
    }
    return {
      x: bounds.left + (site.x / 1000) * bounds.width,
      y: bounds.top + (site.y / 680) * bounds.height,
    };
  }
  compactGalaxy() {
    return this.viewBounds.width < 650 || this.viewBounds.height < 360;
  }
  siteAt(x, y) {
    return this.sim.company.galaxy.state.sites.find((s) => {
      const p = this.sitePoint(s);
      return Math.hypot(x - p.x, y - p.y) < 33;
    });
  }
  facilityAtScreen(x, y, markersOnly = false) {
    const marker = this.facilityLabels?.find(
      (label) => x >= label.x && x <= label.x + label.w && y >= label.y && y <= label.y + label.h
    );
    if (marker) return marker.facility;
    if (markersOnly) return null;
    const p = this.screenToWorld(x, y);
    return facilityAt(p.x, p.y);
  }
  drawFacilities() {
    const c = this.ctx,
      z = this.camera.zoom,
      bounds = this.viewBounds;
    this.facilityLabels = [];
    c.save();
    c.beginPath();
    c.rect(bounds.left, 88, bounds.width, bounds.bottom - 66);
    c.clip();
    for (const f of COMPANY_FACILITIES) {
      const p = this.worldToScreen(f.x, f.y),
        w = f.w * z,
        h = f.h * z;
      if (p.x + w < bounds.left || p.x > bounds.right || p.y + h < 90 || p.y > bounds.bottom) continue;
      const hot = this.hoverFacility === f.id,
        active = this.activeDepartment === f.panel;
      c.strokeStyle = hot ? '#dcf4cf' : active ? '#a3dcb7' : '#83cdb299';
      c.lineWidth = hot ? 2 : 1;
      if (hot || active) {
        c.fillStyle = hot ? '#b0e2bf1b' : '#99cdbb0c';
        c.fillRect(p.x, p.y, w, h);
      }
      const k = Math.min(16, w * 0.14, h * 0.14);
      for (const [x, y, dx, dy] of [
        [p.x, p.y, 1, 1],
        [p.x + w, p.y, -1, 1],
        [p.x, p.y + h, 1, -1],
        [p.x + w, p.y + h, -1, -1],
      ]) {
        c.beginPath();
        c.moveTo(x, y + dy * k);
        c.lineTo(x, y);
        c.lineTo(x + dx * k, y);
        c.stroke();
      }
      if (z < 0.17 && f.priority === 2) continue;
      const title = `${z < 0.17 ? f.badge : f.label}  ↗`,
        width = Math.min(184, title.length * 6 + 24);
      const x = Math.max(bounds.left, Math.min(bounds.right - width, p.x + w / 2 - width / 2));
      const y = p.y + Math.min(24, h * 0.12);
      if (
        y < 92 ||
        y + 29 > bounds.bottom ||
        this.facilityLabels.some(
          (r) => x < r.x + r.w + 4 && x + width + 4 > r.x && y < r.y + r.h + 4 && y + 29 > r.y
        )
      )
        continue;
      c.fillStyle = hot ? '#234b45f5' : '#0c2829ed';
      c.fillRect(x, y, width, 28);
      c.strokeStyle = hot ? '#c9eac5' : '#86baa68c';
      c.strokeRect(x + 0.5, y + 0.5, width, 28);
      c.fillStyle = '#a9d9b9';
      c.fillRect(x + 8, y + 11, 5, 5);
      c.font = '10px "Segoe UI", sans-serif';
      c.textAlign = 'left';
      c.fillStyle = '#e0ead7';
      c.fillText(title, x + 20, y + 18);
      this.facilityLabels.push({ x, y, w: width, h: 28, facility: f });
    }
    c.restore();
  }
  render(dt) {
    if (this.mode !== 'galaxy') {
      super.render(dt);
      this.drawFacilities();
      return;
    }
    this.renderGalaxy();
  }
  renderGalaxy() {
    const compact = this.compactGalaxy();
    const c = this.ctx,
      time = this.sim.time,
      company = this.sim.company;
    c.fillStyle = '#07131f';
    c.fillRect(0, 0, this.width, this.height);
    const home = this.sitePoint(HOME);
    const haze = c.createRadialGradient(
      home.x + 70,
      home.y,
      10,
      home.x + 70,
      home.y,
      Math.max(this.width, this.height) * 0.65
    );
    haze.addColorStop(0, '#173c4566');
    haze.addColorStop(0.45, '#25374835');
    haze.addColorStop(1, '#070f1700');
    c.fillStyle = haze;
    c.fillRect(0, 0, this.width, this.height);
    for (let i = 0; i < 500; i++) {
      const x = Math.floor((hash(i, 8) * this.width) / 2) * 2,
        y = Math.floor((hash(i, 31) * this.height) / 2) * 2;
      px(c, x, y, i % 15 === 0 ? 2 : 1, i % 15 === 0 ? 2 : 1, i % 11 === 0 ? '#a5b9b3' : '#355560');
    }
    c.strokeStyle = '#63849512';
    c.lineWidth = 1;
    for (let i = 1; i < 8; i++) {
      c.beginPath();
      c.arc(home.x, home.y, i * 90, 0, Math.PI * 2);
      c.stroke();
    }
    const frontier = this.sitePoint({ x: 710, y: 0 }).x;
    c.fillStyle = '#a9544620';
    c.fillRect(frontier, 126, this.width - frontier, this.height - 126);
    c.strokeStyle = '#af715743';
    c.setLineDash([4, 8]);
    c.beginPath();
    c.moveTo(frontier, 126);
    c.lineTo(frontier, this.height);
    c.stroke();
    c.setLineDash([]);
    text(c, 'CONTESTED REACH', frontier + 78, 149, '#b28b73', 9);
    const dispatchShip = company.state.fleet.find((a) => a.id === this.assignment);
    for (const site of company.galaxy.state.sites) {
      const p = this.sitePoint(site),
        o = site.outpost,
        destination = dispatchShip && assignmentFor(dispatchShip, site);
      c.save();
      if (dispatchShip && !destination) c.globalAlpha = 0.35;
      c.save();
      c.setLineDash(o?.haulers.length ? [8, 8] : [2, 9]);
      c.lineDashOffset = -time * 8;
      c.strokeStyle = o?.haulers.length ? '#72c1b775' : site.survey || o ? '#bba16c80' : '#44627128';
      c.lineWidth = o?.haulers.length ? 2 : 1;
      c.beginPath();
      c.moveTo(home.x, home.y);
      c.lineTo(p.x, p.y);
      c.stroke();
      c.restore();
      if (dispatchShip ? !!destination : this.selectedSite === site.id) {
        glow(c, p.x, p.y, 60, '#75c9bb', 0.17);
        c.strokeStyle = '#9bd7c8';
        c.lineWidth = destination ? 2 : 1;
        c.beginPath();
        c.arc(p.x, p.y, compact ? 24 : 37, 0, Math.PI * 2);
        c.stroke();
        if (!compact)
          for (const [x, y] of [
            [-42, 0],
            [42, 0],
            [0, -42],
            [0, 42],
          ])
            px(c, p.x + x - 2, p.y + y - 2, 4, 4, '#c5dac7');
      }
      if (compact) {
        c.save();
        c.translate(p.x, p.y);
        c.scale(0.6, 0.6);
        this.drawSite(c, site, { x: 0, y: 0 }, time);
        c.restore();
      } else this.drawSite(c, site, p, time);
      text(
        c,
        site.name.toUpperCase(),
        p.x,
        p.y + (compact ? 32 : 52),
        site.surveyed ? '#d1d9cf' : '#758e98',
        compact ? 7 : 10
      );
      if (!compact)
        text(
          c,
          destination
            ? 'CLICK TO DISPATCH'
            : o
              ? o.status === 'deploying'
                ? 'COMMISSIONING'
                : `${o.level} / ${o.haulers.length} HAULERS`
              : site.survey
                ? 'SURVEY IN PROGRESS'
                : site.surveyed
                  ? RESOURCES[site.good].name.toUpperCase()
                  : 'UNSURVEYED',
          p.x,
          p.y + 68,
          destination ? '#c5e9b9' : o ? '#7dc6b2' : '#677f89',
          8
        );
      if (o?.status === 'active') {
        px(c, p.x - 25, p.y + (compact ? 39 : 77), 50, 3, '#254451');
        px(
          c,
          p.x - 25,
          p.y + (compact ? 39 : 77),
          Math.min(50, (o.stock / company.galaxy.capacity(site)) * 50),
          3,
          '#bca570'
        );
        panel(c, p.x + 18, p.y - 22, 13, 10, '#3d6870', '#a6b5a3');
        px(c, p.x + 22, p.y - 28, 4, 7, '#e1bb74');
      }
      if (destination && !compact) text(c, destination.cost.toUpperCase(), p.x, p.y + 91, '#b9cbb4', 8);
      c.restore();
    }
    glow(c, home.x, home.y, 72, '#7dc5bd', 0.2);
    c.save();
    c.translate(home.x, home.y);
    if (compact) c.scale(0.6, 0.6);
    c.rotate(Math.PI / 4);
    panel(c, -22, -22, 44, 44, '#203e4c', '#99bcb6');
    panel(c, -10, -10, 20, 20, '#5c8b8d', '#d1ddc6');
    for (const side of [-1, 1]) {
      panel(c, side * 38 - 10, -6, 20, 12, '#415f6b', '#9fbab4');
      px(c, side * 24, -2, side * 10, 4, '#afc4b0');
    }
    c.restore();
    text(c, 'PERIHELION', home.x, home.y + (compact ? 34 : 55), '#e4d9bc', compact ? 8 : 13);
    if (!compact) text(c, 'COMPANY HEADQUARTERS', home.x, home.y + 72, '#84a7ac', 8);
    for (const a of company.state.fleet) {
      const m = a.mission,
        site = m && company.galaxy.site(m.site);
      if (!site || !['route', 'scouting', 'deploying'].includes(a.status)) continue;
      const p = this.sitePoint(site);
      let progress = 0;
      if (a.status === 'scouting')
        progress = Math.sin(
          Math.min(1, (site.survey?.elapsed || 0) / (site.survey?.duration || 1)) * Math.PI
        );
      else if (a.status === 'deploying')
        progress = Math.min(
          1,
          m.refinery ? m.elapsed / m.duration : site.outpost.elapsed / site.outpost.duration
        );
      else
        progress =
          m.phase === 'outbound'
            ? m.elapsed / m.duration
            : m.phase === 'loading'
              ? 1
              : m.phase === 'returning'
                ? 1 - m.elapsed / m.duration
                : 0;
      if (progress <= 0.01) continue;
      const x = home.x + (p.x - home.x) * progress,
        y = home.y + (p.y - home.y) * progress;
      const angle = Math.atan2(p.y - home.y, p.x - home.x) + (m.phase === 'returning' ? Math.PI : 0);
      smallCraft(c, x, y, angle, time, a.status === 'route' ? 'convoy' : 'patrol', 0.32);
    }
  }
  drawSite(c, site, p, time) {
    c.save();
    c.translate(Math.round(p.x), Math.round(p.y));
    if (site.kind === 'asteroid' || site.kind === 'crystal' || site.kind === 'ice') {
      const colors =
        site.kind === 'crystal'
          ? ['#a5a3cc', '#807fa1', '#d1c2de']
          : site.kind === 'ice'
            ? ['#a8cbd4', '#668eab', '#d3e3dc']
            : ['#b29d80', '#736e65', '#d0bda0'];
      for (let i = 0; i < 11; i++) {
        const x = Math.round(((hash(i, 7) - 0.5) * 55) / 3) * 3,
          y = Math.round(((hash(i, 8) - 0.5) * 50) / 3) * 3,
          r = 4 + (i % 6);
        px(c, x - r, y - r / 2, r * 2, r * 1.4, colors[1]);
        px(c, x - r, y - r / 2, r * 1.5, r * 0.6, colors[0]);
        px(c, x - r, y - r, r, 3, colors[2]);
      }
    } else if (site.kind === 'blackhole') {
      c.rotate(-0.4);
      c.strokeStyle = '#e3a46c';
      c.lineWidth = 5;
      c.beginPath();
      c.ellipse(0, 0, 30, 10, 0, 0, Math.PI * 2);
      c.stroke();
      c.fillStyle = '#030910';
      c.beginPath();
      c.arc(0, 0, 15, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#d6c0a0';
      c.lineWidth = 1;
      c.stroke();
    } else {
      const r = site.kind === 'gas' ? 25 : 17;
      if (site.kind !== 'gas') glow(c, 0, 0, 50, '#92c4de', 0.3);
      c.beginPath();
      c.arc(0, 0, r, 0, Math.PI * 2);
      c.clip();
      for (let y = -r; y < r; y += 3) {
        const gas = ['#d4b38c', '#b48971', '#e2caa4', '#a38474'];
        px(
          c,
          -r,
          y,
          r * 2,
          3,
          site.kind === 'gas'
            ? gas[Math.floor((y + r) / 5) % 4]
            : ['#b6dddf', '#80bcd4', '#d7eee0'][Math.floor((y + r) / 3) % 3]
        );
      }
      c.fillStyle = '#172b3844';
      c.beginPath();
      c.arc(12, -5, r, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
    if (site.kind === 'neutron') {
      c.strokeStyle = '#8cc1e380';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(p.x - 6, p.y - 42);
      c.lineTo(p.x + 6, p.y + 40);
      c.stroke();
    }
  }
}
