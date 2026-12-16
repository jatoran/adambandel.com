/*
 * GLSL sources for the compositor.
 * Low-res buffers use "row 0 = top" layout everywhere; only the final screen pass flips.
 * The world view supplies a background() GLSL function rendered at low resolution, so the nebula
 * is pixel art that sits behind the Canvas2D-drawn ship and bodies.
 */
(function () {
  'use strict';

  const SS = (window.SS = window.SS || {});

  const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

  const COMMON = `
const float BAYER[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
float bayer4(vec2 ip) {
  ivec2 q = ivec2(mod(ip, 4.0));
  return (BAYER[q.x + q.y * 4] + 0.5) / 16.0;
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5 + uZero; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec2(17.1, 9.2);
    a *= 0.5;
  }
  return s;
}
float fbm3o(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3 + uZero; i++) {
    s += a * vnoise(p);
    p = p * 2.07 + vec2(5.3, 11.9);
    a *= 0.5;
  }
  return s / 0.875;
}
/* Quantize with an ordered-dither band so gradients read as pixel-art steps. */
float qdither(float v, float steps, vec2 ip, float w) {
  float x = v * steps;
  float f = fract(x);
  float t = clamp((f - 0.5 + w) / max(2.0 * w, 1e-4), 0.0, 1.0);
  return mix(v, floor(x + 0.5) / steps, 0.22);
}
vec3 starLayer(vec2 p, float cell, float dens, float t, float seed) {
  vec3 acc = vec3(0.0);
  vec2 cid = floor(p / cell);
  for (int j = -1; j <= 1 + uZero; j++) {
    for (int i = -1; i <= 1 + uZero; i++) {
      vec2 c = cid + vec2(float(i), float(j));
      float h = hash12(c + seed);
      if (h > dens) continue;
      vec2 sp = floor(c * cell + hash22(c + seed * 1.7) * cell);
      vec2 d = abs(floor(p) - sp);
      float b = hash12(c * 1.3 + seed * 3.1);
      float tw = 0.7 + 0.3 * sin(t * (0.7 + b * 2.5) + h * 40.0);
      vec3 col = mix(vec3(0.62, 0.78, 1.0), vec3(1.0, 0.9, 0.78), hash12(c + 7.7));
      float s = 0.0;
      if (d.x < 0.5 && d.y < 0.5) s = 1.0;
      else if (b > 0.86 && ((d.x < 0.5 && d.y < 1.5) || (d.y < 0.5 && d.x < 1.5))) s = 0.32;
      else if (b > 0.975 && ((d.x < 0.5 && d.y < 2.5) || (d.y < 0.5 && d.x < 2.5))) s = 0.1;
      acc += col * s * (0.18 + b * b * 1.5) * tw;
    }
  }
  return acc;
}
/*
 * The same stars as starLayer smeared into streaks of length len (px) along dir, fading toward the
 * tail. Analytic (distance to each star's segment), so it costs one star layer however long the
 * streak; len must stay below the cell size.
 */
vec3 starStreak(vec2 p, float cell, float dens, float seed, vec2 dir, float len) {
  vec3 acc = vec3(0.0);
  vec2 cid = floor(p / cell);
  vec2 fp = floor(p);
  for (int j = -1; j <= 1 + uZero; j++) {
    for (int i = -1; i <= 1 + uZero; i++) {
      vec2 c = cid + vec2(float(i), float(j));
      if (hash12(c + seed) > dens) continue;
      vec2 sp = floor(c * cell + hash22(c + seed * 1.7) * cell);
      vec2 d = fp - sp;
      float a = clamp(dot(d, dir), 0.0, len);
      if (a < 0.5 || length(d - dir * a) > 0.75) continue;
      float b = hash12(c * 1.3 + seed * 3.1);
      vec3 col = mix(vec3(0.62, 0.78, 1.0), vec3(1.0, 0.9, 0.78), hash12(c + 7.7));
      acc += col * (0.18 + b * b * 1.5) * 0.6 * (1.0 - a / len);
    }
  }
  return acc;
}
/* Black -> deep -> mid -> highlight ramp used by every nebula. */
vec3 nebRamp(float v, vec3 deep, vec3 mid, vec3 hi) {
  vec3 c = mix(vec3(0.0), deep, smoothstep(0.0, 0.28, v));
  c = mix(c, mid, smoothstep(0.24, 0.62, v));
  c = mix(c, hi, smoothstep(0.6, 1.0, v));
  return c;
}
/* Domain-warped nebula density. */
float nebDensity(vec2 p, float t) {
  vec2 w = vec2(fbm(p * 0.0035 + 1.3), fbm(p * 0.0035 + 7.9));
  vec2 w2 = vec2(fbm3o(p * 0.008 + w * 2.2 + 3.1), fbm3o(p * 0.008 + w * 2.2 + 5.7));
  return fbm(p * 0.0028 + w2 * 1.8 + vec2(t * 0.0012, 0.0));
}
/* Bright star with halo and crisp diffraction spikes. */
float keyStar(vec2 d, float size, vec2 ip) {
  float r = length(d);
  float core = 1.0 - smoothstep(size * 0.45, size, r);
  float halo = exp(-r / (size * 5.0)) * 0.55 + exp(-r / (size * 18.0)) * 0.22;
  float sp = exp(-abs(d.y) * 1.3) * exp(-abs(d.x) / (size * 9.0)) + exp(-abs(d.x) * 1.3) * exp(-abs(d.y) / (size * 9.0));
  float diag = exp(-abs(d.x - d.y) * 0.9) * exp(-r / (size * 4.0)) + exp(-abs(d.x + d.y) * 0.9) * exp(-r / (size * 4.0));
  return core * 3.0 + qdither(clamp(halo + sp * 0.75 + diag * 0.18, 0.0, 1.0), 8.0, ip, 0.35);
}
/* Lumpy shaded asteroids on a sparse cell grid. Returns rgb + coverage. */
vec4 rocks(vec2 p, vec2 ip, float cell, float dens, float seed, vec2 L, vec3 rim) {
  vec2 cid = floor(p / cell);
  vec4 res = vec4(0.0);
  for (int j = -1; j <= 1 + uZero; j++) {
    for (int i = -1; i <= 1 + uZero; i++) {
      vec2 c = cid + vec2(float(i), float(j));
      float h = hash12(c + seed);
      if (h > dens) continue;
      vec2 center = (c + 0.2 + 0.6 * hash22(c + seed * 1.3)) * cell;
      float rad = cell * (0.07 + 0.2 * hash12(c * 1.7 + seed));
      vec2 d = p - center;
      float ang = atan(d.y, d.x);
      float wob = 1.0 + 0.24 * (vnoise(vec2(ang * 1.6 + h * 30.0, h * 9.0)) - 0.5) + 0.12 * (vnoise(vec2(ang * 4.0 + 7.0, h * 3.0)) - 0.5);
      float rr = length(d) / (rad * wob);
      if (rr < 1.0) {
        vec3 n = normalize(vec3(d / (rad * wob), sqrt(max(0.0, 1.0 - rr * rr))));
        float crater = vnoise(d * 0.3 + h * 50.0);
        float lam = max(dot(n, normalize(vec3(L, 0.55))), 0.0);
        float lv = qdither(clamp(lam * (0.7 + 0.4 * crater), 0.0, 1.0), 4.0, ip, 0.3);
        vec3 rock = mix(vec3(0.025, 0.03, 0.055), vec3(0.34, 0.35, 0.43), lv);
        rock += rim * step(0.82, 1.0 - n.z) * lam * 0.9;
        res = vec4(rock, 1.0);
      }
    }
  }
  return res;
}
/* Comets with dust and ion tails pointing away from the light. */
vec3 comets(vec2 p, vec2 ip, float dens, vec2 starP, float seed) {
  float cell = 420.0;
  vec2 cid = floor(p / cell);
  vec3 acc = vec3(0.0);
  for (int j = -1; j <= 1 + uZero; j++) {
    for (int i = -1; i <= 1 + uZero; i++) {
      vec2 c = cid + vec2(float(i), float(j));
      if (hash12(c + seed) > dens * 0.7) continue;
      vec2 center = (c + 0.25 + 0.5 * hash22(c + seed * 2.1)) * cell;
      vec2 dir = normalize(center - starP + vec2(0.01));
      vec2 d = p - center;
      float along = dot(d, dir);
      float perp = dot(d, vec2(-dir.y, dir.x));
      float len = 90.0 + 90.0 * hash12(c * 3.1 + seed);
      if (along > -4.0 && along < len) {
        float w = 1.0 + max(along, 0.0) * 0.08;
        float tail = exp(-perp * perp / (w * w)) * exp(-max(along, 0.0) / (len * 0.42));
        float ion = exp(-pow(perp - along * 0.06, 2.0) / (0.5 + along * 0.01)) * exp(-max(along, 0.0) / len) * 0.7;
        acc += qdither(clamp(tail * 0.85, 0.0, 1.0), 5.0, ip, 0.35) * vec3(0.72, 0.84, 1.0) + qdither(clamp(ion, 0.0, 1.0), 3.0, ip, 0.3) * vec3(0.35, 0.75, 1.0);
      }
      acc += (1.0 - smoothstep(1.0, 2.6, length(d))) * vec3(1.5, 1.65, 1.8);
    }
  }
  return acc;
}
`;

  /* Per-view uniform interface for background(): uP[0..29] are view-defined vec4 params. */
  const COMPOSITE_HEAD = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uAlb;
uniform sampler2D uLight;
uniform sampler2D uEmit;
uniform sampler2D uNorm;
uniform vec2 uRes;
uniform vec2 uOrigin;
uniform vec2 uCam;
uniform float uTime;
uniform float uLightSteps;
uniform float uDitherW;
uniform float uEmitGain;
uniform float uUseNormals;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uFillDir;
uniform vec3 uFillCol;
uniform float uSpec;
uniform vec4 uP[30];
// Always 0 (never set; WebGL zero-initializes uniforms). Loop bounds add it so the compiler cannot
// unroll them: Direct3D (ANGLE) otherwise unrolls every noise and star loop and takes seconds to
// compile the world background.
uniform int uZero;
out vec4 outColor;
${COMMON}
`;

  const COMPOSITE_MAIN = `
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec2 fp = vec2(ip);
  vec4 a = texelFetch(uAlb, ip, 0);
  vec3 L = texelFetch(uLight, ip, 0).rgb * 2.0;
  vec3 e = texelFetch(uEmit, ip, 0).rgb;
  float spec = 0.0;
  if (uUseNormals > 0.5) {
    vec3 n = texelFetch(uNorm, ip, 0).rgb * 2.0 - 1.0;
    float nl = length(n);
    if (nl > 0.25) {
      n /= nl;
      L += uSunCol * max(dot(n, uSunDir), 0.0);
      L += uFillCol * max(dot(n, uFillDir), 0.0);
      vec3 h = normalize(uSunDir + vec3(0.0, 0.0, 1.0));
      spec = pow(max(dot(n, h), 0.0), 36.0) * uSpec;
    }
  }
  float lum = max(max(L.r, L.g), L.b);
  float q = qdither(lum, uLightSteps, fp, uDitherW);
  L *= q / max(lum, 1e-4);
  spec = qdither(spec, 3.0, fp, 0.25);
  vec3 bg = a.a < 0.999 ? background(fp) : vec3(0.0);
  vec3 col = bg * (1.0 - a.a) + a.rgb * L + a.a * spec * uSunCol * 0.6 + e * uEmitGain;
  outColor = vec4(col, 1.0 - a.a);
}
`;

  /*
   * World view: one background for every zoom level.
   * Each pixel maps back to world coordinates on the debris plane (uP[10], uP[11]), so gas clouds,
   * currents, the Hush, the ion storm and the Crimson glow are anchored in the world and stream past
   * with the bodies. The distant sky (nebula, stars, key star, far scenery) is a parallax layer
   * turned with the ship's heading; it dominates up close (weight uP[6].w) and zoomed out gives way
   * to the region nebula sampled in world coordinates (weight uP[7].w), the chart of the whole Rim.
   *
   * uP[0]  deep.rgb, star density            uP[1]  mid.rgb, sky nebula strength
   * uP[2]  hi.rgb, key star intensity        uP[3]  key star on screen (x, y from center), size, darkness at ship
   * uP[4]  sky scenery: asteroids, comets, 0, motes
   * uP[5]  travel offset (x, y), storm at ship, lightning flash
   * uP[6]  gate glow at ship, nest glow at ship, speed, sky weight
   * uP[7]  accent.rgb, region weight
   * uP[8]  screen -> map rotation (cos, sin), gate direction on screen (x, y)
   * uP[9]  travel direction (x, y), star streak length, sky zoom
   * uP[10] projection: u (px per cell), hh (screen-y px per cell), kz (px per z unit), plane z
   * uP[11] ship world position (x, y), heading (cos, sin)
   * uP[12] storm center (x, y), radius, 0
   * uP[13] hush (x, y, radius), gate radius
   * uP[14] gate (x, y), 0, 0
   * uP[15] star 1 on screen (buffer px x, y), intensity, size (px)
   * uP[16] star 2 on screen (x, y), star 3 on screen (x, y)
   * uP[17] region size (w, h), current width, 0
   * uP[18..23] gas clouds (x, y, radius, peak density); uP[18] is the swirling eddy
   * uP[24..27] currents (ax, ay, bx, by); zero length = hidden
   * uP[28] star 1 world (x, y), star 2 world (x, y)     uP[29] star 3 world (x, y), 0, 0
   */
  const BG_WORLD = `
vec2 rot2(vec2 v, vec2 cs) { return vec2(v.x * cs.x - v.y * cs.y, v.x * cs.y + v.y * cs.x); }

/* Buffer pixel -> world coordinates on the debris plane. */
vec2 toWorld(vec2 ip) {
  vec2 p = ip + uOrigin;
  vec4 pr = uP[10];
  float a = p.x / pr.x;
  float b = (p.y + pr.w * pr.z) / pr.y;
  vec2 g = vec2((a + b) * 0.5, (b - a) * 0.5) - 0.5;
  vec4 s = uP[11];
  return s.xy + vec2(g.x * s.z - g.y * s.w, g.x * s.w + g.y * s.z);
}

/* The distant sky around the ship: turns with the heading and streams past while traveling. */
vec3 sky(vec2 ip, float t) {
  vec2 qs = (ip - uRes * 0.5) * uP[9].w;
  vec2 R = uP[8].xy;
  vec2 q = rot2(qs, R);
  vec2 cam = rot2(uCam, R) * 0.25;
  vec2 trav = uP[5].xy;
  vec3 deep = uP[0].rgb;
  vec3 mid = uP[1].rgb;
  vec3 hi = uP[2].rgb;
  vec3 acc = uP[7].rgb;
  float dark = uP[3].w;
  vec2 ks = rot2(uP[3].xy, R) - cam * 0.03 - trav * 0.08;
  vec2 L = normalize(ks - q + vec2(0.01));

  // Far nebula lit by the key star (reflection nebula), crossed by ridged dust lanes.
  vec2 pf = q + cam * 0.05 + trav * 0.25;
  float n = nebDensity(pf * 1.35, t);
  float kd = length(q - ks);
  float lit = uP[2].w * (0.5 + 0.8 * exp(-kd / (uRes.y * 0.7)));
  float dens = smoothstep(0.22, 0.76, n);
  float ridge = 1.0 - abs(fbm(pf * 0.0065 + 21.0) * 2.0 - 1.0);
  float lane = smoothstep(0.64, 0.93, ridge) * smoothstep(0.25, 0.5, n);
  float v = dens * lit * uP[1].w * (1.0 - lane * 0.75);
  float lane2 = smoothstep(0.64, 0.93, 1.0 - abs(fbm((pf + L * 3.0) * 0.0065 + 21.0) * 2.0 - 1.0)) * smoothstep(0.25, 0.5, n);
  v += max(lane - lane2, 0.0) * lit * 0.9;
  float vq = qdither(clamp(v, 0.0, 1.0), 7.0, ip, 0.42);
  vec3 col = deep * 0.4 + mid * 0.1 * smoothstep(0.15, 0.7, n) + nebRamp(vq, deep, mid, hi);
  float w3 = fbm3o(pf * 0.012 + 40.0);
  col += acc * qdither(clamp((w3 - 0.6) * 3.0 * dens, 0.0, 1.0), 3.0, ip, 0.4) * 0.12;

  // Stars (three parallax layers), dimmed behind dust; the nearer layers streak while traveling.
  float sd = uP[0].w * 0.3;
  float veil = 1.0 - lane * 0.85;
  vec2 sp2 = q + cam * 0.08 + trav * 0.45 + 300.0;
  vec2 sp3 = q + cam * 0.15 + trav * 0.8 + 900.0;
  vec3 s2 = starLayer(sp2, 14.0, 0.32 * sd, t, 8.0);
  vec3 s3 = starLayer(sp3, 27.0, 0.45 * sd, t, 12.0);
  float streak = uP[9].z;
  if (streak > 0.5) {
    vec2 fdir = uP[9].xy;
    s2 += starStreak(sp2, 14.0, 0.32 * sd, 8.0, fdir, min(streak * 0.56, 13.0));
    s3 += starStreak(sp3, 27.0, 0.45 * sd, 12.0, fdir, min(streak, 26.0));
  }
  col += starLayer(q + cam * 0.03 + trav * 0.15, 7.0, 0.2 * sd, t, 4.0) * 0.75 * veil;
  col += s2 * 0.65 * veil;
  col += s3 * 0.8;

  // Key star.
  col += keyStar(q - ks, uP[3].z, ip) * mix(hi, vec3(1.0), 0.55) * uP[2].w;

  // Distant scenery of nearby fields: comets and a far, dim layer of rocks.
  if (uP[4].y > 0.01) col += comets(q + cam * 0.3 + trav * 0.6, ip, uP[4].y, ks + cam * 0.27, 31.0) * 0.7;
  if (uP[4].x > 0.01) {
    vec4 r1 = rocks(q + cam * 0.32 + trav * 0.55 + vec2(t * 0.6, 0.0), ip, 70.0, uP[4].x * 0.3, 3.0, L, hi);
    col = mix(col, r1.rgb * 0.7, r1.a * 0.85);
  }

  // Lumen motes drifting upward on screen.
  if (uP[4].w > 0.01) {
    for (int k = 0; k < 2 + uZero; k++) {
      float fk = float(k);
      vec2 mp = q + cam * (0.45 + fk * 0.3) + trav * (0.9 + fk * 0.5) + rot2(vec2(t * (2.0 + fk), -t * (5.0 + fk * 4.0)), R);
      float cell = 19.0 + fk * 11.0;
      vec2 mc = floor(mp / cell);
      float mh = hash12(mc + 77.0 + fk * 13.0);
      if (mh < uP[4].w * 0.32) {
        vec2 mpos = floor((mc + 0.5 + 0.3 * (hash22(mc + fk) - 0.5)) * cell);
        vec2 dd = abs(floor(mp) - mpos);
        float tw = 0.45 + 0.55 * sin(t * (1.5 + mh * 4.0) + mh * 20.0);
        float s = (dd.x < 0.5 && dd.y < 0.5) ? 1.0 : (((dd.x < 0.5 && dd.y < 1.5) || (dd.y < 0.5 && dd.x < 1.5)) ? 0.32 : 0.0);
        col += acc * s * tw * (1.1 + fk * 0.4);
      }
    }
  }

  // Inside an ion storm: violet turbulence and lightning (bolts stay vertical on screen).
  float storm = uP[5].z;
  if (storm > 0.01) {
    float sn = fbm(pf * 0.009 + vec2(t * 0.06, t * 0.02));
    float sv = qdither(clamp((sn - 0.35) * 1.8, 0.0, 1.0), 5.0, ip, 0.4);
    col += vec3(0.28, 0.1, 0.5) * sv * storm;
    vec2 bc = floor(qs / 96.0);
    float fr = floor(t * 6.0);
    float flash = step(1.0 - 0.03 * storm, hash12(bc + fr * 1.37));
    vec2 bl = mod(qs, 96.0);
    float bx = 48.0 + (vnoise(vec2(bl.y * 0.16, bc.x * 7.0 + fr)) - 0.5) * 34.0;
    float bolt = flash * step(abs(bl.x - bx), 0.75);
    float branch = flash * step(abs(bl.x - bx - (bl.y - 50.0) * 0.6), 0.6) * step(50.0, bl.y) * step(bl.y, 75.0);
    col += (bolt + branch * 0.7) * vec3(0.85, 0.8, 1.0) * 1.6;
    col += uP[5].w * vec3(0.22, 0.18, 0.42);
  }

  // Glow of the Crimson Reach from the gate's direction.
  float gate = uP[6].x;
  if (gate > 0.01) {
    float gx = smoothstep(-0.3, 1.0, dot(qs / (uRes * 0.5), uP[8].zw));
    float gn = fbm3o(pf * 0.01 + 9.0 + vec2(t * 0.01, 0.0));
    col += vec3(0.95, 0.14, 0.2) * gate * qdither(clamp(gx * (0.35 + 0.75 * gn), 0.0, 1.0), 5.0, ip, 0.4) * 0.55;
  }
  // Moth nest shimmer from above.
  float nest = uP[6].y;
  if (nest > 0.01) {
    float nv = fbm3o(pf * 0.015 + vec2(0.0, t * 0.05));
    col += acc * nest * qdither(clamp((nv - 0.5) * 2.5 * smoothstep(0.6, -0.4, qs.y / uRes.y * 2.0), 0.0, 1.0), 4.0, ip, 0.4) * 0.35;
  }
  // Dark globule: the sky sinks into dust.
  if (dark > 0.01) {
    float dn = fbm(pf * 0.006 + 60.0);
    col *= 1.0 - dark * (0.75 + 0.2 * dn);
    col += mid * dark * qdither(clamp((dn - 0.55) * 2.0, 0.0, 1.0), 3.0, ip, 0.4) * 0.08;
  }
  return col * 0.32;
}

/* The region nebula in world coordinates: the chart of the whole Rim seen from far out. */
vec3 regionSky(vec2 w, vec2 ip, float t) {
  vec3 deep = uP[0].rgb;
  vec3 mid = uP[1].rgb;
  vec3 hi = uP[2].rgb;
  vec2 size = uP[17].xy;
  vec2 s1 = uP[28].xy;
  vec2 s2 = uP[28].zw;
  vec2 s3 = uP[29].xy;
  float n = nebDensity(w * 1.7 + 400.0, t);
  float lit = 0.25 + exp(-length(w - s1) / 150.0) * 0.9 + exp(-length(w - s2) / 120.0) * 0.6 + exp(-length(w - s3) / 120.0) * 0.55;
  float dens = smoothstep(0.3, 0.8, n);
  float ridge = 1.0 - abs(fbm(w * 0.009 + 21.0) * 2.0 - 1.0);
  float lane = smoothstep(0.62, 0.92, ridge) * smoothstep(0.28, 0.55, n);
  float v = dens * lit * (1.0 - lane * 0.8);
  vec2 e = max(max(-w, w - size), 0.0);
  v *= 0.35 + 0.65 * exp(-length(e) / 70.0);
  float vq = qdither(clamp(v, 0.0, 1.0), 7.0, ip, 0.42);
  vec3 col = deep * 0.2 + nebRamp(vq, deep, mid, hi);
  col += starLayer(ip + uOrigin * 0.1, 6.0, 0.18, t, 4.0) * 0.6 * (1.0 - lane);
  col += starLayer(ip + uOrigin * 0.2 + 300.0, 13.0, 0.3, t, 8.0) * 0.9;
  vec4 k1 = uP[15];
  col += keyStar(ip - k1.xy, k1.w, ip) * mix(hi, vec3(1.0), 0.6) * k1.z;
  col += keyStar(ip - uP[16].xy, k1.w * 0.78, ip) * mix(hi, vec3(1.0), 0.6) * 0.75;
  col += keyStar(ip - uP[16].zw, k1.w * 0.7, ip) * mix(hi, vec3(1.0), 0.6) * 0.7;
  return col * 0.55;
}

/* World-anchored phenomena at every zoom: gas clouds, currents, the ion storm, the Hush, the gate. */
vec3 phenomena(vec3 col, vec2 w, vec2 ip, float t) {
  vec3 mid = uP[1].rgb;
  vec3 acc = uP[7].rgb;
  float u = uP[10].x;

  // Gas clouds: cobalt veils with warm cores (what a scoop drinks).
  float gas = 0.0;
  float core = 0.0;
  for (int i = 0; i < 6 + uZero; i++) {
    vec4 c = uP[18 + i];
    if (c.z <= 0.0) continue;
    vec2 d = w - c.xy;
    float r = length(d) / c.z;
    if (r > 1.1) continue;
    vec2 q = w;
    if (i == 0) {
      float ang = atan(d.y, d.x) + 2.4 * exp(-r * 2.2) + t * 0.015;
      q = c.xy + vec2(cos(ang), sin(ang)) * length(d);
    }
    float n = fbm3o(q * 0.055 + float(i) * 7.3) * 0.7 + fbm3o(q * 0.24 + vec2(t * 0.03, float(i))) * 0.3;
    float k = c.w * (1.0 - smoothstep(0.3, 1.0, r));
    gas += k * smoothstep(0.32, 0.72, n);
    core += k * smoothstep(0.55, 0.85, n) * (1.0 - r);
  }
  if (gas > 0.003) {
    col += vec3(0.16, 0.32, 0.9) * qdither(clamp(gas * 0.55, 0.0, 1.0), 5.0, ip, 0.4) * 0.9;
    col += vec3(1.0, 0.56, 0.26) * qdither(clamp(core * 0.9, 0.0, 1.0), 4.0, ip, 0.35) * 0.55;
  }

  // Gas currents: faint bands between fields, crossed by thin dashes streaming along them. Lanes and
  // dashes are sized in screen pixels (1 px lines every 5 px) so they stay fine at every zoom; the
  // flow speed is in world units, so the stream keeps pace with the bodies.
  float cw = uP[17].z;
  float cur = 0.0;
  float ul = max(u, 0.25);
  for (int i = 0; i < 4 + uZero; i++) {
    vec4 c = uP[24 + i];
    vec2 ab = c.zw - c.xy;
    float L = length(ab);
    if (L < 1.0) continue;
    vec2 ud = ab / L;
    vec2 d = w - c.xy;
    float al = dot(d, ud);
    if (al < 0.0 || al > L) continue;
    float pp = abs(d.x * ud.y - d.y * ud.x);
    float band = 1.0 - smoothstep(cw * 0.25, cw, pp);
    if (band <= 0.0) continue;
    float ends = smoothstep(0.0, 25.0, al) * smoothstep(0.0, 25.0, L - al);
    float lp = (pp + vnoise(vec2(al * 0.02, 3.0 + float(i))) * 3.0) * ul / 5.0;
    float lane = floor(lp);
    float onLane = step(fract(lp), 0.2) * step(hash12(vec2(lane, float(i) + 0.5)), 0.45);
    float flow = fract((al - t * 8.0) * ul / 56.0 + hash12(vec2(lane, float(i))) * 7.0);
    float dash = smoothstep(0.72, 1.0, flow) * onLane;
    cur += band * ends * (0.05 + dash * 0.95);
  }
  if (cur > 0.003) col += acc * qdither(clamp(cur * 0.6, 0.0, 1.0), 4.0, ip, 0.4) * 0.6;

  // Ion storm: violet turbulence; bolts across the chart when zoomed out.
  vec4 sm = uP[12];
  if (sm.z > 0.0) {
    vec2 sq = w - sm.xy;
    float sdist = length(sq) / sm.z;
    if (sdist < 1.8) {
      float sa = atan(sq.y, sq.x) + 1.6 * exp(-length(sq) / sm.z) + t * 0.05;
      vec2 swp = vec2(cos(sa), sin(sa)) * length(sq);
      float sn = fbm(swp * 0.035 + vec2(t * 0.08, t * 0.03));
      float sv = 1.0 - smoothstep(0.15, 1.25, sdist + (sn - 0.5) * 1.1);
      float body = qdither(clamp(sv * (0.15 + 1.2 * smoothstep(0.35, 0.75, sn)), 0.0, 1.0), 5.0, ip, 0.4);
      col = mix(col, col * 0.6, sv * 0.5);
      col += mix(vec3(0.3, 0.1, 0.55), vec3(0.6, 0.45, 1.0), smoothstep(0.55, 0.8, sn)) * body;
      if (u < 4.5) {
        vec2 bc = floor(w / 26.0);
        float fr = floor(t * 5.0);
        float flash = step(0.985, hash12(bc + fr * 1.37)) * sv;
        vec2 bl = mod(w, 26.0);
        float bx = 13.0 + (vnoise(vec2(bl.y * 0.3, bc.x * 7.0 + fr)) - 0.5) * 10.0;
        col += flash * step(abs(bl.x - bx), 0.9 / u) * vec3(0.9, 0.85, 1.0) * 1.4;
      }
    }
  }

  // The Hush: a dark globule with a faint rim.
  vec4 hu = uP[13];
  float hd = length(w - hu.xy) / hu.z;
  if (hd < 1.4) {
    float hw = fbm3o(w * 0.03 + 5.0);
    float hmask = 1.0 - smoothstep(0.55, 1.05, hd + (hw - 0.5) * 0.35);
    col *= 1.0 - hmask * 0.88;
    col += mid * qdither(clamp((1.0 - abs(hd - 0.95) * 6.0) * 0.5 * hw, 0.0, 1.0), 3.0, ip, 0.4) * 0.35;
  }

  // The Crimson Threshold bleeding in from the east, brightest at the gate.
  vec2 g = uP[14].xy;
  float gr = uP[13].w;
  float gn = fbm3o(w * 0.02 + 9.0 + vec2(t * 0.02, 0.0));
  float gg = smoothstep(g.x - 260.0, g.x + 120.0, w.x) * (0.3 + 0.8 * gn) * (0.6 + 0.4 * exp(-abs(w.y - g.y) / 160.0));
  gg += (1.0 - smoothstep(gr * 0.3, gr * 1.6, length(w - g))) * (0.5 + 0.6 * gn);
  col += vec3(0.95, 0.14, 0.2) * qdither(clamp(gg, 0.0, 1.0), 6.0, ip, 0.4) * 0.6;
  return col;
}

vec3 background(vec2 ip) {
  float t = uTime;
  vec2 w = toWorld(ip);
  vec3 col = vec3(0.0);
  if (uP[6].w > 0.001) col += sky(ip, t) * uP[6].w;
  if (uP[7].w > 0.001) col += regionSky(w, ip, t) * uP[7].w;
  return phenomena(col, w, ip, t);
}
`;

  /* ---------- Post passes ---------- */
  const BRIGHT = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform sampler2D uEmit;
uniform vec2 uSrcRes;
uniform vec2 uDstRes;
uniform float uThreshold;
uniform float uEmitBoost;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uDstRes;
  vec2 o = 0.5 / uSrcRes;
  vec3 c = texture(uSrc, uv + vec2(-o.x, -o.y)).rgb + texture(uSrc, uv + vec2(o.x, -o.y)).rgb
         + texture(uSrc, uv + vec2(-o.x, o.y)).rgb + texture(uSrc, uv + vec2(o.x, o.y)).rgb;
  c *= 0.25;
  vec3 e = texture(uEmit, uv).rgb;
  float l = max(max(c.r, c.g), c.b);
  vec3 b = c * max(l - uThreshold, 0.0) / max(l, 1e-4);
  outColor = vec4(b + e * uEmitBoost, 1.0);
}`;

  const DOWN = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uSrcRes;
uniform vec2 uDstRes;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uDstRes;
  vec2 h = 1.0 / uSrcRes;
  vec3 s = texture(uSrc, uv).rgb * 4.0;
  s += texture(uSrc, uv - h).rgb;
  s += texture(uSrc, uv + h).rgb;
  s += texture(uSrc, uv + vec2(h.x, -h.y)).rgb;
  s += texture(uSrc, uv - vec2(h.x, -h.y)).rgb;
  outColor = vec4(s / 8.0, 1.0);
}`;

  const UP = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform sampler2D uAdd;
uniform vec2 uSrcRes;
uniform vec2 uDstRes;
uniform float uAddWeight;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uDstRes;
  vec2 h = 1.0 / uSrcRes;
  vec3 s = texture(uSrc, uv + vec2(-h.x * 2.0, 0.0)).rgb;
  s += texture(uSrc, uv + vec2(-h.x, h.y)).rgb * 2.0;
  s += texture(uSrc, uv + vec2(0.0, h.y * 2.0)).rgb;
  s += texture(uSrc, uv + vec2(h.x, h.y)).rgb * 2.0;
  s += texture(uSrc, uv + vec2(h.x * 2.0, 0.0)).rgb;
  s += texture(uSrc, uv + vec2(h.x, -h.y)).rgb * 2.0;
  s += texture(uSrc, uv + vec2(0.0, -h.y * 2.0)).rgb;
  s += texture(uSrc, uv + vec2(-h.x, -h.y)).rgb * 2.0;
  outColor = vec4(s / 12.0 + texture(uAdd, uv).rgb * uAddWeight, 1.0);
}`;

  /* Crepuscular rays: radial blur of the visible sky toward a light position (station alpha occludes). */
  const GODRAYS = `#version 300 es
precision highp float;
uniform sampler2D uComp;
uniform vec2 uDstRes;
uniform vec2 uLightUv;
uniform float uDecay;
uniform float uThreshold;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uDstRes;
  vec2 delta = (uv - uLightUv) / 56.0;
  vec2 p = uv;
  float w = 1.0;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 56; i++) {
    p -= delta;
    vec4 s = texture(uComp, p);
    vec3 c = max(s.rgb - uThreshold, 0.0) * s.a;
    acc += c * w;
    w *= uDecay;
  }
  outColor = vec4(acc / 56.0, 1.0);
}`;

  const FINAL = `#version 300 es
precision highp float;
uniform sampler2D uComp;
uniform sampler2D uBloom;
uniform sampler2D uRays;
uniform vec2 uScreen;
uniform vec2 uBufRes;
uniform float uScale;
uniform vec2 uFrac;
uniform float uBloomStrength;
uniform float uRaysStrength;
uniform vec3 uRaysTint;
uniform float uExposure;
uniform float uContrast;
uniform float uSat;
uniform vec3 uLift;
uniform vec3 uGain;
uniform float uVignette;
uniform float uGrain;
uniform float uTime;
uniform vec3 uFlare;
uniform vec3 uFlareTint;
out vec4 outColor;
float h12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec3 shoulder(vec3 x) {
  const float k = 0.72;
  vec3 over = max(x - k, 0.0);
  return min(x, vec3(k)) + (1.0 - k) * (1.0 - exp(-over / (1.0 - k)));
}
void main() {
  vec2 sp = vec2(gl_FragCoord.x, uScreen.y - gl_FragCoord.y);
  vec2 bp = uFrac + sp / uScale;
  vec3 c = texelFetch(uComp, ivec2(bp), 0).rgb;
  vec2 buv = bp / uBufRes;
  c += texture(uBloom, buv).rgb * uBloomStrength;
  c += texture(uRays, buv).rgb * uRaysStrength * uRaysTint;
  if (uFlare.z > 0.001) {
    vec2 fuv = uFlare.xy / uBufRes;
    vec2 axis = vec2(0.5) - fuv;
    float aspect = uBufRes.x / uBufRes.y;
    for (int i = 0; i < 5; i++) {
      float fi = float(i);
      float t = 0.35 + fi * 0.38;
      vec2 gp = fuv + axis * t * 2.0;
      vec2 dd = (buv - gp) * vec2(aspect, 1.0);
      float r = 0.012 + fract(fi * 0.37) * 0.05;
      float g = smoothstep(r, r * 0.55, length(dd));
      vec3 tint = mix(uFlareTint, vec3(0.4, 0.8, 1.0), fract(fi * 0.53));
      c += g * tint * uFlare.z * (0.05 + 0.03 * fract(fi * 0.71));
    }
  }
  c *= uExposure;
  c = shoulder(c);
  c = (c - 0.5) * uContrast + 0.5;
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, uSat);
  c = c * uGain + uLift * (1.0 - c);
  vec2 v = (gl_FragCoord.xy / uScreen) - 0.5;
  c *= 1.0 - uVignette * dot(v, v) * 1.6;
  c += (h12(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5) * uGrain;
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

  SS.Shaders = {
    VERT,
    COMPOSITE_HEAD,
    COMPOSITE_MAIN,
    BACKGROUNDS: { world: BG_WORLD },
    BRIGHT,
    DOWN,
    UP,
    GODRAYS,
    FINAL,
  };
})();
