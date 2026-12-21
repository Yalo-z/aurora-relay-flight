// Aurora Relay — a chase-view polar-night flight over the ice cap.
// Thread ion gates to sync your beacon pods, brush weather sounders to arm
// them, dodge blizzard walls, then ignition-drop the salvo to light the
// ice runway RWY 36. Keyboard + mouse, zero assets, zero network.
"use strict";

const W = 1280, H = 720, HORIZON = 302, PANEL_Y = 720; // ice runs to the bottom edge; instruments float
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
canvas.width = W; canvas.height = H;
const statusEl = document.getElementById("status");
const params = new URLSearchParams((globalThis.location && location.search) || "");
const SHOT = params.get("shot");

// ---------- deterministic rng ----------
let seed = (parseInt(params.get("seed") || "7", 10) || 7) >>> 0;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function rr(a, b) { return a + rnd() * (b - a); }
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- palette: saturated polar night, no grey ----------
const C = {
  ink: "#0a1830", cream: "#f4f9ff", amber: "#ffb84d", coral: "#ff6a3c",
  orange: "#ff7a1a", orangeDk: "#c24e00", cyan: "#38e8ff", mint: "#3dffc8",
  violet: "#9d6bff", panelEdge: "#2b5a78", hud: "#b8ffe9",
  hudDim: "rgba(184,255,233,0.55)", snow: "#dfeeff",
};
const POD_COLS = ["#ff7a1a", "#ffb84d", "#ff5a3c", "#ffd166", "#ff8c42", "#ffa62b"];

// ---------- state ----------
const S = {
  mode: "title", t: 0, dist: 0,
  px: 0, py: 0, bank: 0,
  spd: 147, alt: 213, hdg: 36, throttle: 0.62,
  chain: [], flying: [], splashes: [], sparks: [], pillars: [],
  score: 0, combo: 1, bestCombo: 1, delivered: 0, hooked: 0, timeLeft: 90,
  ringZ: 0.56, ringX: 0.22, ringAlt: 120, msg: "", msgT: 0,
  whipCharge: 0.72, shake: 0, flash: 0, burstT: 0, muted: false, logGrade: "", lastDropN: 0,
  balloons: [], storms: [], currents: [], islands: [], clouds: [], gulls: [], gates: [], gatesHit: 0,
  gust: 0, gustT: 0, aurora: 0.7, spray: [], meteors: [], paused: false, help: false,
};
function resetWorld() {
  seed = 7;
  S.islands = []; // snow ridges / nunataks with station lights
  for (let i = 0; i < 9; i++)
    S.islands.push({ x: rr(-1.5, 1.5), z: 0.12 + i * 0.085 + rr(0, 0.04), s: rr(0.6, 1.5), hue: i % 3, town: rnd() > 0.45, light: rnd() > 0.7, seed: 100 + i * 137 });
  S.clouds = []; // low blowing-snow wisps at the frame edges
  for (let i = 0; i < 9; i++)
    S.clouds.push({ x: (i % 2 ? 1 : -1) * rr(0.6, 1.25), y: rr(0.1, 0.7), z: rr(0.25, 1), s: rr(0.5, 1.1), warm: rnd() });
  S.balloons = []; // weather sounders: small balloon + blinking beacon
  for (let i = 0; i < 7; i++)
    S.balloons.push({ x: rr(-0.75, 0.75), alt: rr(60, 340), z: 0.25 + i * 0.13, col: POD_COLS[i % 6], got: false, bob: rr(0, 6) });
  S.storms = [{ x: 0.82, alt: 300, z: 0.55 }, { x: -0.88, alt: 180, z: 0.9 }]; // blizzard walls
  S.currents = [{ x: -0.45, alt: 150, z: 0.4 }, { x: 0.35, alt: 260, z: 0.78 }]; // katabatic wind
  S.gates = [{ x: 0.12, alt: 238, z: 0.50, hit: false }, { x: -0.4, alt: 165, z: 0.86, hit: false }]; // ion gates
  S.gulls = []; // drifting snow sparkles aloft
  for (let i = 0; i < 26; i++) S.gulls.push({ x: rr(-1, 1), y: rr(0.05, 0.6), z: rr(0.2, 1), ph: rr(0, 6) });
}
resetWorld();

// projection: z 0 = at camera, 1 = horizon. x -1..1 lateral, alt feet.
function proj(x, alt, z) {
  const zz = clamp(z, 0.02, 1);
  const sc = 1 / (0.12 + zz * 1.55);
  const sx = W / 2 + (x - S.px * 0.55) * 560 * sc * zz * 2.2;
  const sy = HORIZON + (150 - alt) * 0.62 * sc * zz + zz * 190 - S.py * 26;
  return { x: sx, y: sy, s: sc * zz };
}
function seaY(z) { return HORIZON + Math.pow(z, 1.7) * (PANEL_Y - HORIZON + 60); }

// ---------- tiny drawing helpers ----------
function poly(pts, fill, stroke, lw) {
  // a numeric third argument is a fill alpha (layered light washes)
  const alpha = typeof stroke === "number" ? stroke : undefined;
  ctx.beginPath();
  pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
  ctx.closePath();
  if (fill) {
    if (alpha !== undefined) ctx.globalAlpha = alpha;
    ctx.fillStyle = fill; ctx.fill(); ctx.globalAlpha = 1;
  }
  if (stroke && alpha === undefined) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 2; ctx.stroke(); }
}
function ell(x, y, rx, ry, fill, alpha) {
  ctx.beginPath(); ctx.ellipse(x, y, Math.max(rx, 0.1), Math.max(ry, 0.1), 0, 0, Math.PI * 2);
  if (alpha !== undefined) ctx.globalAlpha = alpha;
  ctx.fillStyle = fill; ctx.fill(); ctx.globalAlpha = 1;
}
function circ(x, y, r, fill, alpha) { ell(x, y, r, r, fill, alpha); }
function line(x1, y1, x2, y2, col, lw, alpha) {
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
  ctx.strokeStyle = col; ctx.lineWidth = lw || 2;
  if (alpha !== undefined) ctx.globalAlpha = alpha;
  ctx.stroke(); ctx.globalAlpha = 1;
}
function text(str, x, y, size, col, align, weight, alpha) {
  ctx.font = (weight === "normal" ? "" : (weight || "bold") + " ") + size + "px 'DejaVu Sans', 'Liberation Sans', Arial, sans-serif";
  ctx.textAlign = align || "left"; ctx.textBaseline = "middle";
  if (alpha !== undefined) ctx.globalAlpha = alpha;
  ctx.fillStyle = col; ctx.fillText(str, x, y); ctx.globalAlpha = 1;
}
function rrect(x, y, w, h, r, fill, stroke, lw) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 2; ctx.stroke(); }
}
function grad(x0, y0, x1, y1, stops) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  stops.forEach(s => g.addColorStop(s[0], s[1]));
  return g;
}

// ---------- scenery ----------
function drawSky() {
  ctx.fillStyle = grad(0, 0, 0, HORIZON + 30, [[0, "#02061a"], [0.45, "#061638"], [0.78, "#0a2653"], [1, "#0e3a63"]]);
  ctx.fillRect(0, 0, W, HORIZON + 30);
  const savedSeed = seed; seed = 991;
  for (let i = 0; i < 150; i++) {
    const x = rr(-40, W + 40) - S.px * 18, y = rr(4, HORIZON - 26), r = rr(0.7, 2.1);
    circ(x, y, r, "#eaf6ff", rr(0.35, 0.95));
  }
  seed = savedSeed;
  const mx = 1108 - S.px * 36, my = 72;
  for (let i = 4; i > 0; i--) circ(mx, my, 18 + i * 15, "#cfe8ff", 0.035 + (4 - i) * 0.02);
  // clean crescent, no crater dots: a small distant moon must not
  // compete with the airframe or read as a flat sticker
  circ(mx, my, 19, "#eef6ff"); circ(mx + 9, my - 5, 16, "#0a2653");
  // aurora curtains: three sine ribbons, vertical gradient, ray striations
  const bands = [
    { y: 58, amp: 34, h: 150, cols: ["rgba(0,245,212,0)", "rgba(0,245,212,0.34)", "rgba(29,245,125,0.20)", "rgba(110,58,255,0.07)"], ph: 0 },
    { y: 118, amp: 26, h: 118, cols: ["rgba(0,200,255,0)", "rgba(0,200,255,0.26)", "rgba(0,245,212,0.16)", "rgba(0,245,212,0.04)"], ph: 2.1 },
    { y: 26, amp: 20, h: 96, cols: ["rgba(110,80,220,0)", "rgba(110,80,220,0.13)", "rgba(90,120,255,0.08)", "rgba(90,120,255,0.02)"], ph: 4.0 },
  ];
  bands.forEach(b => {
    const top = [], bot = [];
    for (let i = 0; i <= 40; i++) {
      const x = -90 + i / 40 * (W + 180);
      const y = b.y + Math.sin(i / 40 * 5.2 + b.ph + S.t * 0.22 - S.px * 0.7) * b.amp
              + Math.sin(i / 40 * 11.0 + b.ph * 2) * b.amp * 0.32;
      top.push([x, y]); bot.push([x, y + b.h * (0.75 + 0.25 * Math.sin(i / 40 * 7 + b.ph))]);
    }
    // five stacked washes, brightest at the lower edge: real curtains
    // glow from their bottom rim and feather upward into violet
    const wash = ["#6e3aff", "#1d7dff", "#00c8ff", "#00f5d4", "#1df57d"];
    for (let k = 0; k < 5; k++) {
      const f0 = k / 5, f1 = (k + 1.6) / 5;
      ctx.beginPath();
      top.forEach((pt, i) => {
        const y = pt[1] + (bot[40 - i][1] - pt[1]) * f0;
        i ? ctx.lineTo(pt[0], y) : ctx.moveTo(pt[0], y);
      });
      for (let i = 40; i >= 0; i--) {
        const pt = top[i];
        ctx.lineTo(pt[0], pt[1] + (bot[40 - i][1] - pt[1]) * f1);
      }
      ctx.closePath();
      ctx.globalAlpha = 0.05 + k * 0.045 + S.aurora * 0.03;
      ctx.fillStyle = wash[k]; ctx.fill(); ctx.globalAlpha = 1;
    }
    // soft ray glow: a few wide, very faint vertical washes instead of
    // hard striations, so the curtain reads as light, not a glass roof
    for (let i = 4; i < 40; i += 8) {
      const p = top[i];
      poly([[p[0] - 16, p[1] + b.h * 0.34], [p[0] + 16, p[1] + b.h * 0.34],
            [p[0] + 30, p[1] + b.h * 0.96], [p[0] - 30, p[1] + b.h * 0.96]],
        "rgba(160,255,225,0.05)");
    }
    ctx.beginPath();
    top.forEach((p, i) => { const y = p[1] + b.h * 0.30; i ? ctx.lineTo(p[0], y) : ctx.moveTo(p[0], y); });
    ctx.strokeStyle = "rgba(190,255,235,0.55)"; ctx.lineWidth = 3; ctx.stroke();
  });
  // shooting stars: brief white streaks with fading tails, spawned on a
  // slow deterministic cadence so showcase frames stay reproducible
  const meteorPhase = (S.t * 0.11) % 1;
  if (meteorPhase < 0.16) {
    const k = meteorPhase / 0.16;
    const mx2 = 180 + ((Math.floor(S.t * 0.11) * 379) % 820) + k * 190;
    const my2 = 36 + ((Math.floor(S.t * 0.11) * 211) % 120) + k * 74;
    const fade = Math.sin(k * Math.PI);
    for (let i = 0; i < 7; i++) {
      const f = i / 7;
      line(mx2 - f * 118, my2 - f * 46, mx2 - (f + 0.1) * 118, my2 - (f + 0.1) * 46,
        "rgba(234,246,255," + (fade * (0.85 - f * 0.75)).toFixed(3) + ")", 2.6 - f * 1.7);
    }
    circ(mx2, my2, 3.2, "#ffffff", fade);
    circ(mx2, my2, 7.5, "#b8ffe9", fade * 0.35);
  }
  // distant snow peaks, blue-shadowed, aurora-lit crests
  ctx.fillStyle = "#0d203a";
  ctx.beginPath(); ctx.moveTo(-60, HORIZON);
  const peaks = [52, 104, 64, 128, 80, 44, 108, 70, 120, 56, 92, 48];
  peaks.forEach((p, i) => { ctx.lineTo(i * (W / 11) + 20 - S.px * 30, HORIZON - p); ctx.lineTo((i + 1) * (W / 11) - S.px * 30, HORIZON - p * 0.34); });
  ctx.lineTo(W + 60, HORIZON); ctx.closePath(); ctx.fill();
  peaks.forEach((p, i) => {
    const x = i * (W / 11) + 20 - S.px * 30;
    poly([[x, HORIZON - p], [x + 15, HORIZON - p + 14], [x + 3, HORIZON - p + 18], [x - 11, HORIZON - p + 12]], "#3a6a96");
    line(x - 17, HORIZON - p + 18, x, HORIZON - p, "rgba(61,255,200,0.4)", 1.8);
  });
}
function drawSea() { // the ice cap
  ctx.fillStyle = grad(0, HORIZON, 0, PANEL_Y + 40, [[0, "#1b3a5f"], [0.10, "#27507c"], [0.45, "#1d4066"], [1, "#0e2236"]]);
  ctx.fillRect(0, HORIZON, W, PANEL_Y - HORIZON + 40);
  const gx = 700 - S.px * 70;
  for (let i = 0; i < 42; i++) { // aurora reflection shimmer
    const z = (i / 42 + (S.dist * 0.014) % (1 / 42));
    const y = seaY(z), wdt = 10 + z * 190, off = Math.sin(i * 12.9898) * wdt * 0.75;
    line(gx + off - wdt * 0.34, y, gx + off + wdt * 0.34, y, i % 3 ? "#3dffc8" : "#38e8ff", 1 + z * 3.2, 0.10 + z * 0.34);
  }
  for (let i = 0; i < 90; i++) { // sastrugi streaks rushing past
    const z = ((i * 0.61803 + S.dist * 0.045) % 1);
    const x = ((i * 0.754877) % 1) * 2 - 1;
    const zz = 0.06 + z * 0.92;
    const p = proj(x * 1.5, 0, zz);
    const len = 6 + z * 72;
    line(p.x - len / 2, seaY(zz), p.x + len / 2, seaY(zz), "#ffffff", 1 + z * 2.6, 0.12 + z * 0.34);
  }
  for (let i = 0; i < 16; i++) { // pressure-ridge cracks
    const z = ((i * 0.381966 + S.dist * 0.03) % 1), zz = 0.08 + z * 0.9;
    const x = ((i * 0.61803) % 1) * 2 - 1, p = proj(x * 1.35, 0, zz), y = seaY(zz);
    const wdt = 18 + z * 150;
    line(p.x - wdt / 2, y, p.x - wdt * 0.1, y - 3 - z * 8, "#2e6ea6", 1.4 + z * 2.6, 0.5);
    line(p.x - wdt * 0.1, y - 3 - z * 8, p.x + wdt / 2, y + 2, "#2e6ea6", 1.4 + z * 2.6, 0.5);
    line(p.x - wdt / 2, y - 2, p.x + wdt / 2, y, "#ffffff", 1.2, 0.55);
  }
  // vertical aurora reflections: faint light columns where the curtains
  // mirror in polished ice, breathing with the same intensity cycle
  for (let i = 0; i < 7; i++) {
    const cx2 = 140 + i * 168 - S.px * 46 + Math.sin(i * 2.7 + S.t * 0.4) * 14;
    const colW = 26 + (i % 3) * 13;
    const colTop = HORIZON + 26 + (i % 2) * 30;
    const colBot = PANEL_Y - 60 - (i % 3) * 46;
    poly([[cx2 - colW * 0.32, colTop], [cx2 + colW * 0.32, colTop],
          [cx2 + colW, colBot], [cx2 - colW, colBot]],
      i % 2 ? "rgba(61,255,200," + (0.05 + S.aurora * 0.05).toFixed(3) + ")"
            : "rgba(56,232,255," + (0.04 + S.aurora * 0.045).toFixed(3) + ")");
  }
  const vx = W / 2 - S.px * 90;
  for (let i = -5; i <= 5; i++) {
    if (!i) continue;
    line(vx + i * 26, HORIZON + 4, vx + i * 300, PANEL_Y + 30, "#ffffff", i % 2 ? 1.4 : 2.2, 0.14);
  }
  // faint cool sheen only: warm stacked ellipses on the ice read as
  // dirty debug shadows under the plane at thumbnail size
  for (let i = 0; i < 9; i++) {
    const z = ((i / 9 + S.dist * 0.05) % 1), y = seaY(0.06 + z * 0.92), wdt = 6 + z * 84;
    ell(vx, y, wdt, 2 + z * 4, "#7fd8ff", 0.04 + z * 0.10);
  }
}
function drawIsland(isl) { // snow ridge / nunatak, maybe a lit research station
  const p = proj(isl.x, 0, isl.z);
  const baseY = seaY(isl.z);
  const wdt = 330 * isl.s * p.s * 1.22, hgt = 96 * isl.s * p.s * 1.22;
  if (wdt < 14 || p.x < -wdt || p.x > W + wdt) return;
  ell(p.x, baseY + hgt * 0.10, wdt * 0.58, hgt * 0.15, "#5f96c4", 0.45);
  poly([[p.x - wdt / 2, baseY], [p.x - wdt * 0.30, baseY - hgt * 0.62], [p.x - wdt * 0.08, baseY - hgt],
        [p.x + wdt * 0.22, baseY - hgt * 0.78], [p.x + wdt / 2, baseY]], "#7fb2dc");
  poly([[p.x - wdt * 0.30, baseY - hgt * 0.62], [p.x - wdt * 0.08, baseY - hgt], [p.x + wdt * 0.22, baseY - hgt * 0.78],
        [p.x + wdt * 0.10, baseY - hgt * 0.34], [p.x - wdt * 0.16, baseY - hgt * 0.30]], "#bfe2fa");
  poly([[p.x - wdt * 0.08, baseY - hgt], [p.x + wdt * 0.10, baseY - hgt * 0.86], [p.x - wdt * 0.02, baseY - hgt * 0.66]], "#ffffff");
  line(p.x - wdt * 0.30, baseY - hgt * 0.62, p.x - wdt * 0.08, baseY - hgt, "rgba(61,255,200,0.55)", Math.max(1.2, hgt * 0.022));
  const savedSeed = seed; seed = isl.seed || 100;
  for (let i = 0; i < 14; i++) {
    const tx = p.x + rr(-0.42, 0.42) * wdt, ty = baseY - rr(0.02, 0.30) * hgt, ts = hgt * rr(0.07, 0.14);
    poly([[tx, ty - ts], [tx - ts * 0.4, ty], [tx + ts * 0.4, ty]], "#0d2f3a");
    poly([[tx, ty - ts], [tx - ts * 0.2, ty - ts * 0.55], [tx + ts * 0.2, ty - ts * 0.55]], "#eaf6ff");
  }
  seed = savedSeed;
  if (isl.town) { // research station: orange modules on stilts, lit windows
    for (let i = 0; i < 6; i++) {
      const hx = p.x - wdt * 0.26 + i * wdt * 0.095, hy = baseY - hgt * (0.05 + (i % 2) * 0.05);
      const hw = wdt * 0.082, hh = hgt * 0.15;
      line(hx + hw * 0.2, hy, hx + hw * 0.2, hy + hgt * 0.07, "#33424f", Math.max(1, wdt * 0.006));
      line(hx + hw * 0.8, hy, hx + hw * 0.8, hy + hgt * 0.07, "#33424f", Math.max(1, wdt * 0.006));
      ctx.fillStyle = i % 2 ? "#ff7a1a" : "#eaf6ff"; ctx.fillRect(hx, hy - hh, hw, hh);
      poly([[hx - 1, hy - hh], [hx + hw / 2, hy - hh - hh * 0.4], [hx + hw + 1, hy - hh]], "#ffffff");
      if (hw > 8) { ctx.fillStyle = "#ffd166"; ctx.fillRect(hx + hw * 0.18, hy - hh * 0.62, hw * 0.24, hh * 0.34);
                    ctx.fillRect(hx + hw * 0.58, hy - hh * 0.62, hw * 0.24, hh * 0.34); }
    }
    const ax = p.x + wdt * 0.30, ay = baseY - hgt * 0.08;
    line(ax, ay, ax, ay - hgt * 0.52, "#cfe9ff", Math.max(1.4, wdt * 0.008));
    line(ax - wdt * 0.05, ay - hgt * 0.38, ax + wdt * 0.05, ay - hgt * 0.38, "#cfe9ff", Math.max(1, wdt * 0.005));
    // windsock streaming in the katabatic flow, snapping with the gusts
    const wx = p.x - wdt * 0.34, wy = baseY - hgt * 0.06;
    line(wx, wy, wx, wy - hgt * 0.34, "#cfe9ff", Math.max(1.2, wdt * 0.007));
    const sockLen = wdt * 0.16, sockDroop = hgt * (0.10 - clamp(Math.abs(S.gust), 0, 1) * 0.07);
    const sockWave = Math.sin(S.t * 6 + isl.seed) * hgt * 0.02;
    poly([[wx, wy - hgt * 0.34], [wx + sockLen, wy - hgt * 0.34 + sockDroop + sockWave],
          [wx + sockLen * 0.96, wy - hgt * 0.34 + sockDroop + sockWave + hgt * 0.045],
          [wx, wy - hgt * 0.34 + hgt * 0.07]], "#ff7a1a");
    poly([[wx + sockLen * 0.34, wy - hgt * 0.34 + sockDroop * 0.34 + sockWave * 0.4],
          [wx + sockLen * 0.62, wy - hgt * 0.34 + sockDroop * 0.62 + sockWave * 0.7],
          [wx + sockLen * 0.60, wy - hgt * 0.34 + sockDroop * 0.62 + sockWave * 0.7 + hgt * 0.05],
          [wx + sockLen * 0.34, wy - hgt * 0.34 + sockDroop * 0.34 + sockWave * 0.4 + hgt * 0.06]], "#ffffff");
    const blink = Math.sin(S.t * 3.2 + isl.seed) > 0;
    circ(ax, ay - hgt * 0.54, Math.max(2, wdt * 0.014), "#ff3b30", blink ? 0.35 : 0.08);
    circ(ax, ay - hgt * 0.54, Math.max(1.4, wdt * 0.009), "#ff3b30", blink ? 1 : 0.35);
  }
  if (isl.light) { // route marker beacon: orange drum + light pillar
    const lx = p.x + wdt * 0.36, ly = baseY - hgt * 0.16;
    poly([[lx - wdt * 0.03, ly], [lx + wdt * 0.03, ly], [lx + wdt * 0.02, ly - hgt * 0.30], [lx - wdt * 0.02, ly - hgt * 0.30]], "#ff7a1a");
    poly([[lx - wdt * 0.028, ly - hgt * 0.16], [lx + wdt * 0.028, ly - hgt * 0.16], [lx + wdt * 0.024, ly - hgt * 0.23], [lx - wdt * 0.024, ly - hgt * 0.23]], "#ffffff");
    circ(lx, ly - hgt * 0.34, wdt * 0.035, "#ffd166", 0.30);
    circ(lx, ly - hgt * 0.34, wdt * 0.02, "#ffe9a8");
    poly([[lx - wdt * 0.012, ly - hgt * 0.34], [lx + wdt * 0.012, ly - hgt * 0.34], [lx + wdt * 0.05, ly - hgt * 1.05], [lx - wdt * 0.05, ly - hgt * 1.05]], "rgba(255,209,102,0.16)");
  }
}
function drawCloud(c) { // blowing-snow wisp
  const p = proj(c.x, 200 + c.y * 240, c.z);
  const s = 40 * c.s * p.s * 2.1;
  if (s < 8 || p.x < -s * 2 || p.x > W + s * 2) return;
  ell(p.x, p.y + s * 0.16, s * 1.2, s * 0.30, "#8fc0e4", 0.55);
  ell(p.x - s * 0.5, p.y, s * 0.66, s * 0.32, "#eaf6ff", 0.8);
  ell(p.x + s * 0.5, p.y - s * 0.04, s * 0.72, s * 0.36, "#f4fbff", 0.85);
  ell(p.x, p.y - s * 0.22, s * 0.7, s * 0.4, "#ffffff", 0.9);
  ell(p.x + s * 0.2, p.y + s * 0.14, s * 0.8, s * 0.18, "#3dffc8", 0.18);
}
function drawCurrent(cur) { // katabatic wind band
  const p = proj(cur.x, cur.alt, cur.z), s = 82 * p.s * 2.0;
  for (let k = 0; k < 3; k++) {
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const f = i / 24, x = p.x - s + f * s * 2, y = p.y + Math.sin(f * 5.2 + S.t * 3 + k) * s * 0.16 + (k - 1) * s * 0.20;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.strokeStyle = "rgba(56,232,255," + (0.55 - k * 0.14) + ")"; ctx.lineWidth = 5 - k; ctx.stroke();
  }
  for (let i = 0; i < 4; i++) {
    const f = ((S.t * 0.35 + i * 0.25) % 1), x = p.x - s + f * s * 2;
    const y = p.y + Math.sin(f * 5.2 + S.t * 3) * s * 0.16;
    poly([[x, y - 9], [x + 16, y], [x, y + 9]], "rgba(184,255,233,0.9)");
  }
}
function drawStorm(st) { // blizzard wall
  const p = proj(st.x, st.alt, st.z), s = 66 * p.s * 2.0;
  ell(p.x, p.y + s * 0.2, s * 1.1, s * 0.38, "#2a3f5c", 0.95);
  ell(p.x - s * 0.5, p.y, s * 0.64, s * 0.42, "#3a5578", 0.97);
  ell(p.x + s * 0.48, p.y - s * 0.05, s * 0.68, s * 0.46, "#31496a", 0.97);
  ell(p.x, p.y - s * 0.34, s * 0.72, s * 0.44, "#47648c", 0.97);
  ell(p.x, p.y - s * 0.5, s * 0.5, s * 0.3, "#5b7ca6", 0.9);
  for (let i = 0; i < 16; i++) {
    const rx = p.x - s * 0.9 + i * s * 0.12, ry = p.y + s * (0.3 + (i % 4) * 0.16);
    line(rx, ry, rx - s * 0.34, ry + s * 0.10, "rgba(234,246,255,0.65)", 2.2);
  }
  // snow devils: narrow rotating columns torn off the wall's flanks,
  // leaning with the gust so the hazard's reach is visible before contact
  [-0.95, 0.95].forEach(side => {
    const baseX = p.x + side * s * 1.05;
    const baseY2 = p.y + s * 0.95;
    for (let i = 0; i < 9; i++) {
      const f = i / 9;
      const sway = Math.sin(S.t * 7 + f * 9 + side * 3) * s * 0.13 * f + S.gust * s * 0.22 * f;
      ell(baseX + sway, baseY2 - f * s * 1.5, s * (0.30 - f * 0.17), s * 0.11,
        "#dfeeff", 0.34 - f * 0.20);
    }
    ell(baseX, baseY2 + 4, s * 0.42, s * 0.10, "#ffffff", 0.4);
  });
  if (Math.sin(S.t * 2.7 + st.x * 9) > 0.55)
    poly([[p.x + 4, p.y + s * 0.1], [p.x - s * 0.14, p.y + s * 0.48], [p.x + 2, p.y + s * 0.48],
          [p.x - s * 0.10, p.y + s * 0.86], [p.x + s * 0.22, p.y + s * 0.38], [p.x + s * 0.07, p.y + s * 0.38]], "#b8ffe9");
}

function drawRingAndRunway() {
  // the dark ice runway ahead: RWY 36 strip with orange edge lights,
  // threshold bars and PAPI; the salvo drop zone glows on its centreline
  const p = proj(S.ringX, 0, S.ringZ), baseY = seaY(S.ringZ);
  const rx = 200 * p.s * 2.0, ry = rx * 0.30, pulse = 1 + Math.sin(S.t * 4) * 0.04;
  // groomed strip running away to the horizon
  const farZ = Math.max(0.05, S.ringZ - 0.44), far = proj(S.ringX, 0, farZ), farY = seaY(farZ);
  poly([[p.x - rx * 0.50, baseY + ry * 0.55], [p.x + rx * 0.50, baseY + ry * 0.55],
        [far.x + 26, farY], [far.x - 26, farY]], "#101f33");
  poly([[p.x - rx * 0.50, baseY + ry * 0.55], [p.x - rx * 0.42, baseY + ry * 0.55],
        [far.x - 20, farY], [far.x - 26, farY]], "#eaf6ff");
  poly([[p.x + rx * 0.42, baseY + ry * 0.55], [p.x + rx * 0.50, baseY + ry * 0.55],
        [far.x + 26, farY], [far.x + 20, farY]], "#eaf6ff");
  for (let i = 0; i < 7; i++) { // centreline dashes + edge lights receding
    const f = i / 7, zz = S.ringZ + (farZ - S.ringZ) * f, q = proj(S.ringX, 0, zz), qy = seaY(zz);
    const wdt = rx * 0.50 * (1 - f * 0.82);
    ctx.fillStyle = "#ffffff"; ctx.fillRect(q.x - 3 - (1 - f) * 7, qy, 6 + (1 - f) * 14, 3 + (1 - f) * 6);
    circ(q.x - wdt, qy + 4, 3 + (1 - f) * 5, "#ff7a1a", 0.30); circ(q.x - wdt, qy + 4, 2 + (1 - f) * 3.4, "#ffb84d");
    circ(q.x + wdt, qy + 4, 3 + (1 - f) * 5, "#ff7a1a", 0.30); circ(q.x + wdt, qy + 4, 2 + (1 - f) * 3.4, "#ffb84d");
  }
  // threshold "36" bars at the near end
  for (let i = -2; i <= 2; i++) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(p.x + i * rx * 0.19 - rx * 0.045, baseY + ry * 0.34, rx * 0.09, ry * 0.26);
  }
  text("36", p.x, baseY + ry * 0.40, Math.max(14, rx * 0.16), "#ffffff", "center");
  // drop-zone marking: one clean ring on the strip, no target盘 clutter
  ctx.beginPath(); ctx.ellipse(p.x, baseY - ry * 0.35, rx * 0.46 * pulse, ry * 0.46 * pulse, 0, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255,150,60,0.35)"; ctx.lineWidth = 10; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(p.x, baseY - ry * 0.35, rx * 0.46 * pulse, ry * 0.46 * pulse, 0, 0, Math.PI * 2);
  ctx.strokeStyle = C.orange; ctx.lineWidth = 4.5; ctx.stroke();
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2 + S.t * 0.6;
    circ(p.x + Math.cos(a) * rx * 0.46 * pulse, baseY - ry * 0.35 + Math.sin(a) * ry * 0.46 * pulse, 6.5, i % 2 ? "#38e8ff" : "#fff3c4", 0.3);
    circ(p.x + Math.cos(a) * rx * 0.46 * pulse, baseY - ry * 0.35 + Math.sin(a) * ry * 0.46 * pulse, 4.2, i % 2 ? "#38e8ff" : "#fff3c4");
  }
  poly([[p.x - rx * 0.10, baseY - ry * 0.35], [p.x + rx * 0.10, baseY - ry * 0.35],
        [p.x + rx * 0.035, baseY - 210 * p.s * 2], [p.x - rx * 0.035, baseY - 210 * p.s * 2]], "rgba(255,150,60,0.13)");
  // touchdown zone markers and distance-remaining boards: the strip
  // tells the pilot how much ice is left, like a real groomed runway
  for (let i = 0; i < 3; i++) {
    const f = 0.18 + i * 0.16;
    const zz = S.ringZ + (farZ - S.ringZ) * f;
    const q = proj(S.ringX, 0, zz), qy = seaY(zz);
    const halfW = rx * 0.5 * (1 - f * 0.8);
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.fillRect(q.x - halfW * 0.52, qy, halfW * 0.30, 3 + (1 - f) * 5);
    ctx.fillRect(q.x + halfW * 0.22, qy, halfW * 0.30, 3 + (1 - f) * 5);
    // paired beacon lamps flanking the strip instead of numbered boards
    [-1, 1].forEach(side => {
      const lx = q.x + side * (halfW + 13 + (1 - f) * 8);
      circ(lx, qy, 7 + (1 - f) * 6, "#ffb84d", 0.22);
      circ(lx, qy, 3 + (1 - f) * 2.6, "#ffe9a8");
    });
  }
  // sequenced approach flashers: a rabbit of white strobes racing down the
  // extended centreline toward the threshold, guiding the eye (and pilot) in
  for (let i = 0; i < 6; i++) {
    const f = i / 6;
    const zz = farZ + (S.ringZ - farZ) * f;
    const q = proj(S.ringX, 0, zz), qy = seaY(zz);
    const chase = (S.t * 2.4 - i * 0.55) % 3.3;
    const lit = chase > 0 && chase < 0.5 ? 1 - chase * 2 : 0;
    const baseR = 2.2 + f * 4.6;
    circ(q.x, qy + 6, baseR * (1.6 + lit * 1.5), "#ffffff", 0.10 + lit * 0.30);
    circ(q.x, qy + 6, baseR, lit > 0.25 ? "#ffffff" : "#9fd4ee", 0.55 + lit * 0.45);
    line(q.x - baseR * 2.4, qy + 6, q.x + baseR * 2.4, qy + 6,
      "rgba(184,255,233," + (0.18 + lit * 0.5).toFixed(3) + ")", 1.6);
  }
  // PAPI left of threshold
  for (let i = 0; i < 4; i++) {
    const px2 = p.x - rx * 0.78 + i * rx * 0.09, py2 = baseY + ry * 0.42;
    circ(px2, py2, 7, i < 2 ? "#ffffff" : "#ff3b30", 0.22);
    circ(px2, py2, 3.8, i < 2 ? "#ffffff" : "#ff3b30");
  }
  // lit beacon pillars: layered-alpha light, never a solid plank. Each
  // pillar is six stacked washes (bright base, feathered top with no hard
  // cut) in three nested widths around a near-white core, anchored by a
  // ground light-pool, a star glint and rising motes.
  S.pillars.forEach((pl, pi) => {
    const HGT = 248;
    [[64, "#ff8820", 0.10], [46, "#ff9e3d", 0.16], [30, "#ffd166", 0.30], [17, "#fffdf5", 0.55]]
      .forEach(pool => ell(pl.x, pl.y + 4, pool[0], pool[0] * 0.20, pool[1], pool[2]));
    const layers = [0.20, 0.35, 0.52, 0.70, 0.88, 1.08];
    layers.forEach((f, li) => {
      const top = pl.y - HGT * f;
      poly([[pl.x - 13, pl.y], [pl.x + 13, pl.y], [pl.x + 22, top], [pl.x - 22, top]],
        "#ff9f38", 0.045);
      poly([[pl.x - 7, pl.y], [pl.x + 7, pl.y], [pl.x + 11, top], [pl.x - 11, top]],
        "#ffe18c", 0.07);
      if (li < 4) poly([[pl.x - 2.2, pl.y], [pl.x + 2.2, pl.y], [pl.x + 3.6, top], [pl.x - 3.6, top]],
        "#fffdf5", 0.20);
    });
    for (let i = 0; i < 8; i++) {
      const rise = ((S.t * 0.14 + i * 0.137 + pi * 0.31) % 1);
      circ(pl.x + Math.sin(i * 7.3 + pi) * 9, pl.y - rise * HGT * 0.82,
        2.4 - rise * 1.1, "#fff7d6", 0.75 - rise * 0.55);
    }
    poly([[pl.x - 17, pl.y - 5], [pl.x - 3, pl.y - 7], [pl.x, pl.y - 19], [pl.x + 3, pl.y - 7],
          [pl.x + 17, pl.y - 5], [pl.x + 3, pl.y - 3], [pl.x, pl.y + 7], [pl.x - 3, pl.y - 3]],
      "#ffffff", 0.9);
    circ(pl.x, pl.y - 5, 5.5, "#ffe9a8");
  });
}
function drawGate(g) { // ion gate: electric-cyan hoop
  if (g.hit) return;
  const p = proj(g.x, g.alt + Math.sin(S.t * 1.8 + g.z * 9) * 6, g.z);
  const rx = 22 + g.z * 72, ry = rx * 1.16;
  if (g.z < 0.05 || rx < 16 || p.x < -rx || p.x > W + rx) return;
  for (let i = 3; i > 0; i--) {
    ctx.beginPath(); ctx.ellipse(p.x, p.y, rx * (1 + i * 0.09), ry * (1 + i * 0.09), 0, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(56,232,255," + (0.10 + (3 - i) * 0.08) + ")"; ctx.lineWidth = 7; ctx.stroke();
  }
  ctx.beginPath(); ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2);
  ctx.strokeStyle = "#7cf7ff"; ctx.lineWidth = Math.max(4, rx * 0.075); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(p.x, p.y, rx * 0.86, ry * 0.86, 0, 0, Math.PI * 2);
  ctx.strokeStyle = "#3dffc8"; ctx.lineWidth = Math.max(2, rx * 0.032); ctx.stroke();
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2 + S.t * 2.2;
    circ(p.x + Math.cos(a) * rx, p.y + Math.sin(a) * ry, Math.max(2.4, rx * 0.045), i % 2 ? "#ff7a1a" : "#ffffff");
  }
  [-1, 1].forEach(side => {
    const cx = p.x + side * rx * 1.28, cy = p.y, cs = rx * 0.20;
    poly([[cx - side * cs, cy - cs], [cx + side * cs * 0.4, cy], [cx - side * cs, cy + cs],
          [cx - side * cs * 0.45, cy]], "rgba(124,247,255,0.9)");
  });
  // ion streamers trailing from the hoop rim
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2 + S.t * 0.8;
    line(p.x + Math.cos(a) * rx, p.y + Math.sin(a) * ry,
         p.x + Math.cos(a) * rx * 1.22, p.y + Math.sin(a) * ry * 1.22 + 14, "rgba(61,255,200,0.5)", 2.4);
  }
}
// crosswind ribbons: when a gust is pushing the airframe, streamers of
// blown snow race sideways across the ice so the push is visible in the
// world itself, not only on the wind readout. Ribbon speed and length
// scale with gust strength; calm air draws nothing at all.
function drawCrosswindRibbons() {
  const gust = S.gust || 0;
  if (Math.abs(gust) < 0.08) return;
  const dir = gust > 0 ? 1 : -1;
  const strength = Math.min(1, Math.abs(gust));
  for (let i = 0; i < 22; i++) {
    const z = 0.14 + ((i * 0.61803 + S.dist * 0.03) % 0.82);
    const y = seaY(z) - 4 - (i % 5) * 7;
    const span = (46 + strength * 150) * z;
    const drift = ((S.t * (140 + strength * 320) * dir + i * 173) % (W + 420)) - 210;
    const x = dir > 0 ? drift : W - drift;
    const alpha = 0.10 + strength * 0.30 * z;
    line(x, y, x + dir * span, y - span * 0.05, "rgba(234,246,255," + alpha.toFixed(3) + ")", 1.6 + z * 2.6);
    line(x + dir * span * 0.55, y + 5, x + dir * span * 1.08, y + 3,
      "rgba(140,220,255," + (alpha * 0.6).toFixed(3) + ")", 1.3 + z * 1.8);
    if (i % 4 === 0) circ(x + dir * span, y - span * 0.05, 2 + z * 3, "#ffffff", alpha + 0.08);
  }
  // a small pennant on the nearest ridge flaps toward the push, the way
  // windsocks at polar stations tell pilots which way the ice wind runs
  const px = 196, py = 618, flap = Math.sin(S.t * 9) * 4 * strength;
  line(px, py, px, py - 54, "#33424f", 3.5);
  poly([[px, py - 54], [px + dir * (34 + strength * 22), py - 47 + flap], [px, py - 38]],
    strength > 0.55 ? "#ff3b30" : "#ffb84d");
  circ(px, py - 56, 3.6, "#ffe9a8");
}
function drawForeground() {
  // near snow ridges + pines cropped by the frame corners: parallax depth
  poly([[-30, PANEL_Y + 6], [-30, 646], [64, 602], [156, 630], [222, 672], [240, PANEL_Y + 6]], "#2c5378");
  poly([[-30, 664], [64, 618], [156, 644], [212, 682], [220, PANEL_Y + 6], [-30, PANEL_Y + 6]], "#6fa3cf");
  poly([[W + 30, PANEL_Y + 6], [W + 30, 658], [W - 72, 616], [W - 170, 648], [W - 210, PANEL_Y + 6]], "#2c5378");
  poly([[W + 30, 680], [W - 72, 634], [W - 154, 660], [W - 190, PANEL_Y + 6], [W + 30, PANEL_Y + 6]], "#6fa3cf");
  const savedSeed = seed; seed = 4242;
  for (let i = 0; i < 24; i++) {
    const left = i < 13, tx = left ? rr(-6, 208) : W - rr(-6, 188);
    const ty = (left ? 622 : 638) + rr(0, 64), ts = rr(16, 32);
    poly([[tx, ty - ts], [tx - ts * 0.4, ty], [tx + ts * 0.4, ty]], "#0d2f3a");
    poly([[tx, ty - ts], [tx - ts * 0.22, ty - ts * 0.58], [tx + ts * 0.22, ty - ts * 0.58]], "#eaf6ff");
  }
  seed = savedSeed;
  [[150, 692, 190], [1130, 696, 210], [640, 704, 260]].forEach(c => {
    ell(c[0], c[1], c[2] / 2, 15, "#ffffff", 0.22); ell(c[0] - 40, c[1] - 9, c[2] / 3, 12, "#cfeaff", 0.26);
  });
  // drifting snow sparkles
  S.gulls.forEach(g => {
    const p = proj(g.x, 300 + g.y * 200, g.z);
    circ(p.x + Math.sin(S.t * 2 + g.ph) * 8, p.y, 1.8 + p.s * 1.6, "#ffffff", 0.35 + 0.3 * Math.sin(S.t * 5 + g.ph));
  });
}
function drawSounder(x, y, s, col) {
  // weather sounder: white balloon, orange band, instrument box, blinking beacon
  ell(x, y - s * 2.3, s * 1.05, s * 1.28, "#b9cddd");
  ell(x, y - s * 2.3, s * 1.05, s * 0.34, col);
  ell(x - s * 0.38, y - s * 2.8, s * 0.36, s * 0.55, "rgba(160,210,245,0.75)");
  poly([[x - s * 0.15, y - s * 1.15], [x + s * 0.15, y - s * 1.15], [x, y - s * 0.85]], col);
  line(x - s * 0.55, y - s * 1.45, x - s * 0.62, y - s * 0.55, "rgba(20,40,60,0.7)", Math.max(1, s * 0.06));
  line(x + s * 0.55, y - s * 1.45, x + s * 0.62, y - s * 0.55, "rgba(20,40,60,0.7)", Math.max(1, s * 0.06));
  ctx.fillStyle = "#ff7a1a"; ctx.fillRect(x - s * 0.62, y - s * 0.55, s * 1.24, s * 0.95);
  ctx.fillStyle = "#c24e00"; ctx.fillRect(x - s * 0.62, y - s * 0.55, s * 1.24, s * 0.2);
  ctx.strokeStyle = "#fff4c2"; ctx.lineWidth = Math.max(1.2, s * 0.09);
  ctx.strokeRect(x - s * 0.62, y - s * 0.55, s * 1.24, s * 0.95);
  const blink = Math.sin(S.t * 6 + x * 0.05) > 0.2;
  circ(x, y - s * 0.08, s * 0.30, "#38e8ff", blink ? 0.4 : 0.1);
  circ(x, y - s * 0.08, s * 0.17, blink ? "#b8ffe9" : "#2b7a8a");
  if (s > 13) text("+", x, y + s * 0.28, s * 0.5, "#ffffff", "center");
}
function drawBalloons() {
  const sorted = [...S.balloons].filter(b => !b.got).sort((a, b) => a.z - b.z);
  sorted.forEach(b => {
    const p = proj(b.x, b.alt + Math.sin(S.t * 1.6 + b.bob) * 9, b.z);
    const s = 22 * p.s * 2.0;
    if (s < 5) return;
    ctx.beginPath(); ctx.ellipse(p.x, p.y - s * 1.2, s * 1.35, s * 1.8, 0, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(56,232,255," + (0.35 + Math.sin(S.t * 5 + b.bob) * 0.2) + ")"; ctx.lineWidth = 2.5; ctx.stroke();
    // expanding telemetry pings so a sounder reads as a live instrument,
    // not a stray balloon, even at thumbnail size
    for (let i = 0; i < 2; i++) {
      const ping = ((S.t * 0.55 + b.bob * 0.13 + i * 0.5) % 1);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y - s * 0.1, s * (0.5 + ping * 1.5), s * (0.34 + ping * 1.0), 0, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(61,255,200," + ((1 - ping) * 0.4).toFixed(3) + ")";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    drawSounder(p.x, p.y, s, b.col);
  });
}
function planePose() {
  const x = W / 2 + S.px * 300, y = 420 - S.py * 88 + Math.sin(S.t * 2.1) * 4;
  return { x, y, bank: S.bank, scale: 1 };
}
function drawPlaneShadow() {
  const p = planePose();
  const shy = clamp(p.y + 196 - S.alt * 0.34, 470, 668);
  // one clean dark projection, offset with the light: layered pale
  // ellipses looked like a rendering error, not a shadow
  ell(p.x + 58, shy, 168 - S.alt * 0.20, 15, "#040b14", 0.55);
}
function drawFlying() {
  S.flying.forEach(f => {
    ctx.beginPath(); ctx.moveTo(f.x0, f.y0);
    ctx.quadraticCurveTo((f.x0 + f.x1) / 2, Math.min(f.y0, f.y1) - 90, f.x, f.y);
    ctx.strokeStyle = "rgba(255,150,60,0.35)"; ctx.lineWidth = 9; ctx.stroke();
    ctx.strokeStyle = "#ffe9c4"; ctx.lineWidth = 3.2; ctx.stroke();
    // beacon pod in flight: orange capsule, lit nose, finlets
    const s = 15 * (1 - f.k * 0.4);
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(0.7 - f.k * 0.9);
    ell(0, 0, s * 0.55, s * 1.25, f.col);
    ell(0, -s * 0.95, s * 0.34, s * 0.4, "#ffe9a8");
    circ(0, -s * 1.05, s * 0.5, "#ffb84d", 0.4);
    poly([[-s * 0.5, s * 0.7], [-s * 1.05, s * 1.35], [-s * 0.25, s * 1.25]], "#c24e00");
    poly([[s * 0.5, s * 0.7], [s * 1.05, s * 1.35], [s * 0.25, s * 1.25]], "#c24e00");
    ctx.restore();
  });
  S.splashes.forEach(sp => { // snow burst rings where pods plant
    for (let i = 0; i < 3; i++) {
      ctx.beginPath(); ctx.ellipse(sp.x, sp.y, sp.r * (0.4 + i * 0.35), sp.r * 0.16 * (0.4 + i * 0.35), 0, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255,220,170," + (0.85 - i * 0.22) * sp.a + ")"; ctx.lineWidth = 3; ctx.stroke();
    }
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * Math.PI - Math.PI, d = sp.r * (0.5 + (i % 3) * 0.22);
      circ(sp.x + Math.cos(a) * d, sp.y + Math.sin(a) * d * 0.55, 3.2, "#ffffff", sp.a);
    }
  });
  S.sparks.forEach(sp => circ(sp.x, sp.y, sp.r, sp.col, sp.a));
}
function drawPlane() {
  const p = planePose();
  // twin searchlight cones raking the ice ahead (drawn under the airframe)
  [-88, 88].forEach(off => {
    const sx = p.x + off - S.bank * 30, sy = p.y + 6;
    const tx = p.x + off * 1.7 - S.bank * 190, ty = clamp(p.y + 235 - S.alt * 0.3, 520, 690);
    poly([[sx - 6, sy], [sx + 6, sy], [tx + 52, ty], [tx - 52, ty]], "rgba(255,233,168,0.07)");
    ell(tx, ty, 44, 9, "#fff3c4", 0.12);
  });
  // slightly smaller airframe: at 0.98 the wingspan filled half the
  // frame and glued itself to the gate and runway in every shot
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.bank * 0.42); ctx.scale(0.84, 0.84);
  const WH = "#f4f9ff", OR = C.orange, OD = C.orangeDk;
  // wingtip vortices tinted by aurora
  [-282, 282].forEach(wx => {
    ctx.beginPath(); ctx.moveTo(wx, -34);
    ctx.quadraticCurveTo(wx * 1.06, 60, wx * 0.92 - S.bank * 60, 152);
    ctx.strokeStyle = "rgba(61,255,200,0.30)"; ctx.lineWidth = 6; ctx.stroke();
    ctx.strokeStyle = "rgba(234,246,255,0.8)"; ctx.lineWidth = 2.2; ctx.stroke();
  });
  // twin booms running back to the tailplane (nearest camera = widest)
  [-118, 118].forEach(bx => {
    poly([[bx - 13, -18], [bx + 13, -18], [bx + 17, 62], [bx - 17, 62]], WH);
    poly([[bx - 13, -18], [bx - 4, -18], [bx - 6, 62], [bx - 17, 62]], "#cfe2f2");
    poly([[bx - 15, 34], [bx + 15, 34], [bx + 16, 46], [bx - 16, 46]], OR);
    // tall swept fin on each boom, rising clear above the wing line:
    // the twin-tail silhouette is what reads "fixed-wing" from behind
    poly([[bx - 15, 62], [bx + 15, 62], [bx + 10, -46], [bx - 4, -62]], OR);
    poly([[bx - 4, -62], [bx + 10, -46], [bx + 9, -28], [bx - 3, -40]], WH);
    poly([[bx - 13, 30], [bx + 14, 30], [bx + 13, 42], [bx - 14, 42]], "#123a7d");
    text("04", bx + 1, 12, 15, "#ffffff", "center");
  });
  // tailplane joining the booms: white top surface, orange tips only
  poly([[-140, 48], [140, 48], [118, 68], [-118, 68]], WH);
  poly([[-140, 48], [-118, 68], [-86, 62], [-106, 45]], OR);
  poly([[140, 48], [118, 68], [86, 62], [106, 45]], OR);
  line(-134, 58, 134, 58, "#8fb0cc", 2.5);
  // skis tucked half-up against the belly in flight (only the landing
  // frame drops them): narrow dark runners, not helicopter skids
  const skiDrop = S.mode === "log" ? 1 : 0.42;
  [-58, 58].forEach(fx => {
    const sy = 62 + skiDrop * 30;
    line(fx * 0.45, 30, fx, sy, "#33424f", 5); line(fx * 0.85, 26, fx, sy, "#33424f", 4);
    poly([[fx - 17, sy + 8], [fx + 15, sy + 8], [fx + 24, sy - 2], [fx + 17, sy + 14], [fx - 15, sy + 14]], "#1e2e42");
    poly([[fx - 17, sy + 8], [fx + 15, sy + 8], [fx + 16, sy + 11], [fx - 16, sy + 11]], OR);
    ell(fx, sy + 17, 22, 4, "#ffffff", 0.4);
  });
  line(-58, 62 + skiDrop * 30, 58, 62 + skiDrop * 30, "#33424f", 4);
  // main wing: long tapered span, clearly wider than the fuselage is
  // tall, white with orange tips and cyan tip strips
  poly([[-292, -62], [-52, -32], [52, -32], [292, -62], [282, -30], [52, -10], [-52, -10], [-282, -30]],
    grad(0, -66, 0, -6, [[0, "#ffffff"], [0.55, "#e6f1fb"], [1, "#b9d2e8"]]));
  poly([[-282, -30], [282, -30], [274, -21], [-274, -21]], "#7d9dbd");
  poly([[-292, -62], [-224, -52], [-219, -25], [-282, -30]], OR);
  poly([[292, -62], [224, -52], [219, -25], [282, -30]], OR);
  poly([[-292, -62], [-260, -57], [-256, -28], [-282, -30]], "#22d3cc");
  poly([[292, -62], [260, -57], [256, -28], [282, -30]], "#22d3cc");
  [-246, 246].forEach(rx => { circ(rx, -42, 13, "#123a7d"); circ(rx, -42, 8.5, WH); circ(rx, -42, 4.5, OR); });
  line(-290, -61, -54, -31, "#3dffc8", 4); line(54, -31, 290, -61, "#3dffc8", 4);
  line(-52, -32, 52, -32, "#b8ffe9", 3);
  line(-282, -37, -60, -16, "#8fb0cc", 2.5); line(282, -37, 60, -16, "#8fb0cc", 2.5);
  // nav lights with layered halos: port red, starboard green
  [[-290, "#ff3b30"], [290, "#28e07b"]].forEach(nl => {
    circ(nl[0], -48, 19, nl[1], 0.14); circ(nl[0], -48, 12, nl[1], 0.28);
    circ(nl[0], -48, 6.5, nl[1]);
  });
  // beacon pods under the wing: six racks, lit orange when armed/synced
  for (let i = 0; i < 6; i++) {
    const side = i < 3 ? -1 : 1, k = i % 3;
    const px2 = side * (92 + k * 58), py2 = -8 + k * 2;
    const armed = i < S.chain.length;
    line(px2, py2 - 12, px2, py2 - 2, "#33424f", 4);
    if (armed) circ(px2, py2 + 10, 15, "rgba(255,150,40,0.30)");
    // slim dark capsule tucked to the wing; only the nose glows when armed
    ell(px2, py2 + 10, 8, 15, "#1e2e42");
    ell(px2, py2 + 3, 8, 6, armed ? POD_COLS[i] : "#31496a");
    ell(px2 - 2.4, py2 + 6, 2.2, 6, armed ? "#ffe9c4" : "#8fb0cc");
    if (armed) { circ(px2, py2 + 21, 7, "#ffb84d", 0.35); circ(px2, py2 + 21, 3.6, "#ffe9a8"); }
    else circ(px2, py2 + 21, 2.6, "#31496a");
    // rack number stencilled on the pylon and a slow pulse ring on armed
    // pods, so the salvo state survives a glance at thumbnail size
    text(String(i + 1), px2, py2 - 16, 10, armed ? "#ffb84d" : "#8fb0cc", "center");
    if (armed) {
      const pulseR = 12 + Math.sin(S.t * 4.4 + i * 1.1) * 2.5;
      ctx.beginPath();
      ctx.ellipse(px2, py2 + 10, pulseR * 0.82, pulseR * 1.18, 0, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255,184,77,0.55)";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  // central fuselage pod, nose away
  poly([[-44, 56], [-50, -8], [-33, -60], [-13, -86], [13, -86], [33, -60], [50, -8], [44, 56], [21, 72], [-21, 72]], WH);
  poly([[-44, 56], [-50, -8], [-33, -60], [-19, -80], [-15, 58], [-21, 72]], "#ffffff");
  poly([[44, 56], [50, -8], [33, -60], [19, -80], [15, 58], [21, 72]], "#cfe2f2");
  poly([[-47, 16], [47, 16], [45, 29], [-45, 29]], OR);
  poly([[-47, 29], [45, 29], [44, 35], [-44, 35]], "#123a7d");
  text("RIME-04", 0, 50, 14, "#123a7d", "center");
  // canopy with lit instruments glowing through the glass
  ell(0, -52, 29, 31, "#0d2c46");
  ell(0, -56, 23, 25, "#1b5f8a");
  circ(0, -50, 9, "#22344a"); ell(0, -59, 10, 6.5, "#ff7a1a"); // helmet back + orange parka hood
  // instrument glow as one slim lit strip under the glass: big round
  // dials read as owl eyes at thumbnail size
  rrect(-17, -38, 34, 9, 4, "rgba(8,30,48,0.85)", "rgba(124,247,255,0.5)", 1);
  [[-12, "#ffb84d"], [-4, "#3dffc8"], [4, "#7cf7ff"], [12, "#ffd166"]]
    .forEach(d => { circ(d[0], -33.5, 4.6, d[1], 0.35); circ(d[0], -33.5, 2.1, d[1]); });
  poly([[-17, -74], [-6, -77], [-13, -44], [-20, -47]], "rgba(255,255,255,0.55)");
  line(0, -78, 0, -28, "#0d2c46", 3);
  // nose engine: no halo prop disc (it read as a helicopter rotor).
  // Just a spinner cap and two faint blade arcs peeking past the cowling.
  ell(0, -86, 17, 9, "#1e2e42");
  const pa = S.t * 40;
  [-1, 1].forEach(side => {
    ctx.beginPath();
    ctx.ellipse(side * 26, -88, 22, 26, 0, side < 0 ? 2.2 : -0.9, side < 0 ? 4.1 : 0.9);
    ctx.strokeStyle = "rgba(220,240,255,0.32)"; ctx.lineWidth = 4; ctx.stroke();
  });
  line(Math.cos(pa) * -26, -88 + Math.sin(pa) * -20, Math.cos(pa) * 26, -88 + Math.sin(pa) * 20, "rgba(220,240,255,0.18)", 4);
  circ(0, -88, 4.5, C.amber);
  // central vertical fin at the tail, nearest the camera: an orange
  // wedge below the fuselage with the tailplane crossing it (cruciform)
  poly([[-13, 58], [13, 58], [6, 104], [-6, 104]], OR);
  poly([[-13, 58], [0, 58], [0, 104], [-6, 104]], "#ff9440");
  poly([[-7, 92], [7, 92], [6, 104], [-6, 104]], WH);
  for (let i = 0; i < 4; i++) circ(-28 + Math.sin(S.t * 9 + i) * 5, 64 + i * 17, 5 + i * 3.4, "#ffffff", 0.20 - i * 0.04);
  ctx.restore();
  if (S.alt < 60) [-72, 72].forEach(fx => { // snow spray off the skis
    for (let i = 0; i < 6; i++)
      line(p.x + fx, p.y + 92, p.x + fx + (fx < 0 ? -1 : 1) * (30 + i * 15), p.y + 100 + i * 5, "rgba(255,255,255,0.85)", 3.2);
  });
  // predicted salvo arc when pods are armed
  if (S.chain.length && S.mode === "play") {
    const rp = proj(S.ringX, 0, S.ringZ), by = seaY(S.ringZ) - 30;
    ctx.beginPath(); ctx.moveTo(p.x, p.y + 30);
    ctx.quadraticCurveTo((p.x + rp.x) / 2, p.y - 70, rp.x, by);
    ctx.strokeStyle = "rgba(255,170,70,0.7)"; ctx.lineWidth = 3; ctx.stroke();
    circ(rp.x, by, 7, C.orange);
  }
}

// ---------- HUD + lit instrument cluster (each datum shown once) ----------
function tape(x, y, w, h, val, unit, label, step, fmt) {
  rrect(x, y, w, h, 8, "rgba(6,20,40,0.58)", "rgba(184,255,233,0.30)", 1.2);
  const cy = y + h / 2;
  for (let d = -4; d <= 4; d++) {
    const v = Math.round((val + d * step) / step) * step;
    if (v < 0) continue;
    const yy = cy + (val - v) / step * (h / 9);
    if (yy < y + 12 || yy > y + h - 12 || Math.abs(yy - cy) < 20) continue;
    line(x + w - 16, yy, x + w - 6, yy, C.hudDim, 1.5);
    text(fmt(v), x + w - 20, yy, 13, C.hud, "right", "bold", 0.85);
  }
  poly([[x + w - 2, cy - 11], [x + w + 12, cy], [x + w - 2, cy + 11]], C.amber);
  rrect(x + 3, cy - 17, w - 14, 34, 5, "rgba(255,150,60,0.16)", C.amber, 1.5);
  text(fmt(Math.round(val)), x + (w - 8) / 2, cy - 1, 21, "#ffffff", "center");
  text(label + " " + unit, x + w / 2, y - 13, 13, C.hud, "center");
}
function drawHUD() {
  const hx = W / 2 - 230, hy = 14, hw = 460;
  rrect(hx, hy, hw, 40, 9, "rgba(6,20,40,0.58)", "rgba(184,255,233,0.30)", 1.2);
  for (let d = -60; d <= 60; d += 10) {
    const v = ((Math.round(S.hdg / 10) * 10 + d) % 360 + 360) % 360;
    const xx = W / 2 + (d - (S.hdg - Math.round(S.hdg / 10) * 10)) * 3.4;
    line(xx, hy + 30, xx, hy + 40, C.hudDim, 1.5);
    const lab = v === 0 ? "N" : v === 90 ? "E" : v === 180 ? "S" : v === 270 ? "W" : String(v / 10).padStart(2, "0");
    text(lab, xx, hy + 17, v % 90 === 0 ? 17 : 13, v % 90 === 0 ? C.amber : C.hud, "center");
  }
  poly([[W / 2 - 9, hy + 40], [W / 2 + 9, hy + 40], [W / 2, hy + 52]], C.amber);
  rrect(W / 2 - 52, hy + 56, 104, 30, 6, "rgba(6,18,38,0.86)", C.amber, 2);
  text("HDG " + String(Math.round(S.hdg) % 360).padStart(3, "0") + "°", W / 2, hy + 72, 16, "#ffffff", "center");
  tape(18, 178, 64, 232, S.spd, "KT", "SPD", 20, v => String(v));
  tape(W - 82, 178, 64, 232, S.alt, "FT", "ALT", 100, v => String(v));
  rrect(14, 14, 196, 66, 10, "rgba(6,20,40,0.42)");
  text(String(S.score).padStart(6, "0"), 26, 40, 29, "#ffffff", "left");
  text("SYNC ×" + S.combo + " · " + S.delivered + " LIT", 27, 68, 13.5, C.mint, "left");
  const mm = Math.floor(Math.max(S.timeLeft, 0) / 60), ss = Math.floor(Math.max(S.timeLeft, 0) % 60);
  rrect(W - 150, 14, 136, 66, 10, "rgba(6,20,40,0.42)");
  text(mm + ":" + String(ss).padStart(2, "0"), W - 26, 40, 29, S.timeLeft < 15 ? C.coral : "#ffffff", "right");
  text("PODS " + S.chain.length + "/6", W - 27, 68, 13.5, C.amber, "right");
  if (S.msgT > 0 && S.mode !== "whip") {
    ctx.globalAlpha = clamp(S.msgT, 0, 1);
    text(S.msg, W / 2, 124, 25, C.amber, "center");
    ctx.globalAlpha = 1;
  }
}
function gauge(cx, cy, r, frac, label, val, col) {
  circ(cx, cy, r + 9, "rgba(255,150,60,0.20)"); circ(cx, cy, r + 4, "rgba(255,209,102,0.16)");
  circ(cx, cy, r, "#08182c");
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = C.panelEdge; ctx.lineWidth = 3; ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + i / 10 * Math.PI * 1.5;
    line(cx + Math.cos(a) * (r - 9), cy + Math.sin(a) * (r - 9), cx + Math.cos(a) * (r - 3), cy + Math.sin(a) * (r - 3), C.hudDim, 1.6);
  }
  ctx.beginPath(); ctx.arc(cx, cy, r - 6, Math.PI * 0.75, Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5);
  ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.stroke();
  const na = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  line(cx, cy, cx + Math.cos(na) * (r - 17), cy + Math.sin(na) * (r - 17), "#ffffff", 3);
  circ(cx, cy, 4.5, C.amber);
  rrect(cx - 24, cy + r * 0.42 - 11, 48, 22, 5, "#061222", C.panelEdge, 1);
  text(val, cx, cy + r * 0.42, 14, "#ffffff", "center");
  text(label, cx, cy + r + 13, 11.5, C.hudDim, "center");
}
function drawPanel() {
  const cy = H - 72, ax = 74;
  circ(ax, cy, 46, "rgba(6,20,40,0.45)");
  circ(ax, cy, 40, "#1b5f8a");
  ctx.beginPath(); ctx.arc(ax, cy, 37, -S.bank * 0.42 + S.py * 0.35, Math.PI - S.bank * 0.42 + S.py * 0.35);
  ctx.closePath(); ctx.fillStyle = "#eaf6ff"; ctx.fill();
  line(ax - 34, cy + S.py * 10 + S.bank * 16, ax + 34, cy + S.py * 10 - S.bank * 16, "#0a1830", 2.5);
  [-16, 16].forEach(d => line(ax - 12, cy + d + S.py * 10, ax + 12, cy + d + S.py * 10, "rgba(10,24,48,0.7)", 1.6));
  poly([[ax - 26, cy], [ax - 8, cy], [ax, cy + 7], [ax + 8, cy], [ax + 26, cy]], "rgba(0,0,0,0)", C.amber, 3.5);
  ctx.beginPath(); ctx.arc(ax, cy, 42, 0, Math.PI * 2); ctx.strokeStyle = "rgba(255,184,77,0.75)"; ctx.lineWidth = 2.5; ctx.stroke();
  text("ATTITUDE", ax, cy + 56, 11, C.hud, "center");
  // aurora intensity arc: the sky itself is the charger, so its strength
  // is an instrument — a bright arc means skim-charge comes faster
  ctx.beginPath();
  ctx.arc(ax, cy, 49, Math.PI * 0.8, Math.PI * 0.8 + clamp(S.aurora, 0, 1) * Math.PI * 1.4);
  ctx.strokeStyle = "rgba(61,255,200,0.85)";
  ctx.lineWidth = 3.4;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(ax, cy, 49, Math.PI * 0.8, Math.PI * 2.2);
  ctx.strokeStyle = "rgba(61,255,200,0.18)";
  ctx.lineWidth = 3.4;
  ctx.stroke();
  // crosswind readout under the pod gauge: gusts push the airframe, and
  // the pilot deserves to see the push coming before it arrives
  const windKt = Math.round(S.gust * 26);
  const windArrow = windKt > 2 ? ">>>" : windKt < -2 ? "<<<" : "·";
  if (Math.abs(windKt) > 2) text("WIND " + windArrow + " " + Math.abs(windKt) + " KT", 176, cy - 58, 11,
    Math.abs(windKt) > 14 ? C.amber : C.hud, "center");
  circ(176, cy, 44, "rgba(6,20,40,0.45)");
  gauge(176, cy, 38, S.chain.length / 6, "POD SYNC", S.chain.length + " / 6", C.orange);
  const bx = W - 356, bw = 330, by = H - 64;
  rrect(bx - 14, by - 44, bw + 28, 84, 10, "rgba(6,20,40,0.42)");
  text("AURORA CHARGE", bx, by - 22, 12.5, C.hud, "left");
  text(Math.round(clamp(S.whipCharge, 0, 1) * 100) + "%", bx + bw, by - 22, 14, "#ffffff", "right");
  rrect(bx, by - 10, bw, 20, 7, "rgba(6,20,40,0.55)", "rgba(184,255,233,0.4)", 1.5);
  const wf = clamp(S.whipCharge, 0, 1);
  if (wf > 0.02) rrect(bx + 3, by - 7, (bw - 6) * wf, 14, 5, grad(bx, 0, bx + bw, 0, [[0, "#38e8ff"], [0.6, "#3dffc8"], [1, "#ffb84d"]]));
}

// ---------- overlays ----------
function drawTitle() {
  // narrow card, no live HUD behind it: the polar night sells the game,
  // the card only names it and states the one-line contract
  rrect(56, 140, 400, 392, 18, "rgba(5,13,28,0.82)", "#00f0ff", 1.5);
  text("AURORA", 90, 212, 62, "#ffffff", "left");
  text("RELAY", 90, 276, 62, "#00f5d4", "left");
  text("Arm pods · Thread ion gates · Light RWY 36", 92, 326, 16, "#c8ecff", "left", "normal");
  const mapY = 392;
  line(104, mapY, 408, mapY, "rgba(184,255,233,0.35)", 2);
  [[104, "SOUNDERS"], [256, "ION GATE"], [408, "RWY 36"]].forEach((stop, i) => {
    circ(stop[0], mapY, i === 2 ? 9 : 7, i === 2 ? C.orange : C.mint, 0.35);
    circ(stop[0], mapY, i === 2 ? 5 : 3.8, i === 2 ? "#ffe9a8" : "#b8ffe9");
    text(stop[1], stop[0], mapY - 18, 11, C.hud, "center");
    if (i < 2) {
      const midX = (stop[0] + [256, 408][i]) / 2;
      poly([[midX - 5, mapY - 5], [midX + 6, mapY], [midX - 5, mapY + 5]], "rgba(255,184,77,0.9)");
    }
  });
  rrect(90, 442, 332, 60, 10, "#ff6b1a");
  line(90, 444, 422, 444, "#ffd166", 2.5);
  text("CLICK / ENTER TO FLY", 256, 473, 19, "#ffffff", "center");
}
function drawWhipBurst() {
  // the runway actually lights: layered warm glow over the strip, then a
  // dark band so the banner never fights pillars or snow peaks
  const rp0 = proj(S.ringX, 0, S.ringZ), gy = seaY(S.ringZ) - 24;
  ell(rp0.x, gy, 205, 52, "#ff7b00", 0.10);
  ell(rp0.x, gy, 132, 35, "#ffb84d", 0.14);
  ell(rp0.x, gy, 72, 20, "#fff5b8", 0.20);
  ctx.fillStyle = "rgba(4,10,22,0.55)"; ctx.fillRect(0, 104, W, 118);
  ctx.save(); ctx.translate(W / 2, 152); ctx.rotate(-0.03);
  text("IGNITION DROP!", 3, 3, 52, "rgba(6,16,36,0.85)", "center");
  text("IGNITION DROP!", 0, 0, 52, C.amber, "center");
  text("IGNITION DROP!", -2, -2, 52, "#ffffff", "center");
  ctx.restore();
  text((S.lastDropN || 5) + " PODS × SYNC ×" + S.combo + "  →  +" + ((S.lastDropN || 5) * 120 * S.combo) + "  ·  RUNWAY LIT", W / 2, 204, 22, "#ffe066", "center");
  const rp = proj(S.ringX, 0, S.ringZ), by = seaY(S.ringZ) - 30;
  [[150, 42, 0.85, 4], [205, 56, 0.45, 2.5]].forEach(r => {
    ctx.beginPath(); ctx.ellipse(rp.x, by, r[0], r[1], 0, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255,220,170," + r[2] + ")"; ctx.lineWidth = r[3]; ctx.stroke(); });
  // score pops float in clear dark air above the strip, never crossed
  // by pod trails or light pillars
  text("+600", rp.x - 96, by - 152, 21, "#ffe875", "center");
  text("+600", rp.x + 84, by - 182, 21, "#ffe875", "center");
}
function drawLog() {
  // dark aurora-glass card, right edge clear of the ALT tape
  const x = 672, y = 118, w = 430, h = 420;
  rrect(x, y, w, h, 14, "rgba(10,22,40,0.88)", "#f5a623", 2);
  rrect(x + 5, y + 5, w - 10, h - 10, 11, null, "rgba(56,232,214,0.25)", 1);
  text("FLIGHT LOG", x + 34, y + 46, 31, "#f2f7fa", "left");
  text("Aurora Relay · RIME-04 · RWY 36 ICE", x + 34, y + 80, 15, "#9fc6dd", "left", "normal");
  line(x + 34, y + 100, x + w - 34, y + 100, "rgba(159,198,221,0.35)", 2);
  const rows = [
    ["Pods armed", String(S.hooked)], ["Beacons lit", String(S.delivered)],
    ["Best SYNC", "×" + S.bestCombo], ["Final score", String(S.score)],
    ["Landing", S.logGrade || "GREASED · SKIS DOWN"],
  ];
  rows.forEach((r, i) => {
    text(r[0], x + 34, y + 138 + i * 44, 18, "#9fc6dd", "left", "normal");
    text(r[1], x + w - 34, y + 138 + i * 44, 21, "#ffc857", "right");
    line(x + 34, y + 156 + i * 44, x + w - 34, y + 156 + i * 44, "rgba(159,198,221,0.22)", 1.5);
  });
  ctx.save(); ctx.translate(x + w - 84, y + 44); ctx.rotate(-0.16);
  ctx.beginPath(); ctx.ellipse(0, 0, 66, 25, 0, 0, Math.PI * 2);
  ctx.strokeStyle = "#ff9440"; ctx.lineWidth = 3; ctx.stroke();
  text("RUNWAY LIT", 0, 0, 16.5, "#ff9440", "center");
  ctx.restore();
  const debrief = S.delivered >= 12
    ? "Debrief: the strip glows end to end."
    : S.delivered >= 6
      ? "Debrief: enough beacons to land by."
      : S.hooked >= 6
        ? "Debrief: pods unspent — drop greedier."
        : "Debrief: brush, thread, then salvo.";
  text(debrief, x + 34, y + h - 62, 14.5, "#9fc6dd", "left", "normal");
  text("Press R / ENTER to fly again", x + 34, y + h - 34, 15.5, "#9fc6dd", "left", "normal");
}
function draw() {
  ctx.save();
  if (S.shake > 0) ctx.translate((rnd() - 0.5) * S.shake * 14, (rnd() - 0.5) * S.shake * 10);
  ctx.save(); // chase camera rolls with the bank; HUD stays level
  ctx.translate(W / 2, H * 0.44); ctx.rotate(-S.bank * 0.30); ctx.scale(1.09, 1.09);
  ctx.translate(-W / 2, -H * 0.44);
  drawSky(); drawSea();
  [...S.islands].sort((a, b) => a.z - b.z).forEach(drawIsland);
  [[HORIZON - 66, 44, 0.06], [HORIZON - 30, 50, 0.11], [HORIZON + 10, 42, 0.08]].forEach(band => {
    ctx.globalAlpha = band[2]; ctx.fillStyle = "#7fd8ff";
    ctx.fillRect(-90, band[0], W + 180, band[1]); ctx.globalAlpha = 1;
  });
  S.currents.forEach(drawCurrent);
  [...S.clouds].sort((a, b) => a.z - b.z).forEach(drawCloud);
  S.storms.forEach(drawStorm);
  drawRingAndRunway();
  [...S.gates].sort((a, b) => a.z - b.z).forEach(drawGate);
  drawBalloons();
  drawCrosswindRibbons();
  drawForeground();
  ctx.restore();
  drawPlaneShadow();
  S.spray.forEach(sp => circ(sp.x, sp.y, sp.r, "#eaf6ff", sp.a));
  drawFlying(); drawPlane();
  ctx.restore();
  if (S.flash > 0) { ctx.fillStyle = "rgba(255,230,190," + S.flash * 0.35 + ")"; ctx.fillRect(0, 0, W, H); }
  if (S.spd > 165 && S.mode !== "log") for (let i = 0; i < 14; i++) {
    const side = i % 2 ? 1 : -1, yy = 90 + ((i * 137 + S.dist * 260) % 470);
    const xx = side < 0 ? 8 + (i * 53) % 90 : W - 8 - (i * 61) % 90;
    line(xx, yy, xx + side * -(34 + S.spd * 0.22), yy + 7, "rgba(255,255,255,0.5)", 2.6);
  }
  if (S.mode !== "title") { drawHUD(); drawPanel(); }
  if (S.help) drawHelp();
  if (S.paused && S.mode === "play") {
    rrect(W / 2 - 150, 300, 300, 64, 12, "rgba(6,20,40,0.82)", C.amber, 2);
    text("PAUSED", W / 2, 324, 30, "#ffffff", "center");
    text("P to resume · H for help", W / 2, 350, 14, C.hud, "center", "normal");
  }
  if (S.mode === "title") drawTitle();
  if (S.mode === "whip" || S.burstT > 0) drawWhipBurst();
  if (S.mode === "log") drawLog();
  S.frame = (S.frame || 0) + 1;
  if (statusEl && S.frame % 30 === 0) statusEl.textContent = "Aurora Relay. Score " + S.score + ", " + S.chain.length +
    " beacon pods armed, speed " + Math.round(S.spd) + " knots, altitude " + Math.round(S.alt) + " feet.";
}

function drawHelp() {
  // in-flight help card: every control and rule on one panel, toggled
  // with H so a first-time pilot never has to guess mid-salvo
  const x = W / 2 - 300, y = 150, w = 600, h = 400;
  rrect(x, y, w, h, 16, "rgba(6,20,40,0.90)", C.mint, 2.5);
  text("HOW TO FLY THE RELAY", x + 36, y + 44, 27, "#ffffff", "left");
  const rows = [
    ["Arrows / A D W S", "bank and climb"],
    ["Mouse", "steer (releases after 2.5 s idle)"],
    ["SHIFT", "boost — speed trades against climb"],
    ["SPACE / click", "ignition-drop every armed pod"],
    ["P / H / M / R", "pause / help / mute / restart"],
    ["Weather sounders", "brush one to arm a beacon pod"],
    ["Ion gates", "+150, charge, and a free synced pod"],
    ["Skim under 60 FT", "aurora charge builds faster"],
    ["Blizzard walls", "knock two pods loose — steer clear"],
    ["Katabatic wind", "ride the cyan band for speed + charge"],
  ];
  rows.forEach((r, i) => {
    text(r[0], x + 36, y + 92 + i * 30, 16, C.amber, "left");
    text(r[1], x + 262, y + 92 + i * 30, 16, C.cream, "left", "normal");
  });
  text("Press H to close", x + 36, y + h - 26, 14, C.hud, "left", "normal");
}

// ---------- sound (synthesized, optional) ----------
let AC = null;
function beep(f, d, type, g) {
  if (S.muted || SHOT) return;
  try {
    AC = AC || new (globalThis.AudioContext || globalThis.webkitAudioContext)();
    const o = AC.createOscillator(), gn = AC.createGain();
    o.type = type || "sine"; o.frequency.value = f;
    gn.gain.setValueAtTime(g || 0.06, AC.currentTime);
    gn.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + d);
    o.connect(gn); gn.connect(AC.destination); o.start(); o.stop(AC.currentTime + d);
  } catch (e) { /* no audio */ }
}

// ---------- gameplay ----------
const keys = {};
let mouseX = null, mouseY = null, mouseT = -9;
function say(msg) { S.msg = msg; S.msgT = 2.2; }
function startGame() {
  Object.assign(S, { mode: "play", score: 0, combo: 1, bestCombo: 1, delivered: 0, hooked: 0,
    timeLeft: 90, chain: [], flying: [], splashes: [], pillars: [], gatesHit: 0,
    spd: 132, alt: 213, hdg: 36, px: 0, py: 0, whipCharge: 0.5,
    sparks: [], bank: 0, throttle: 0.62, ringZ: 0.4, ringX: 0.2, ringAlt: 120,
    shake: 0, flash: 0, burstT: 0, logGrade: "", lastDropN: 0, msg: "", msgT: 0,
    gust: 0, gustT: 3, spray: [], paused: false, help: false });
  mouseT = -9;
  resetWorld(); say("ARM THE PODS — BRUSH THE SOUNDERS!");
}
function whipDrop() { // ignition drop: salvo fans out onto the runway
  if (!S.chain.length) { say("NO PODS ARMED — BRUSH A SOUNDER"); beep(180, 0.18, "square", 0.04); return; }
  const rp = proj(S.ringX, 0, S.ringZ), by = seaY(S.ringZ) - 30, p = planePose();
  const n = S.chain.length;
  S.chain.forEach((c, i) => {
    const side = i < 3 ? -1 : 1, k = i % 3;
    const x0 = p.x + side * (86 + k * 52), y0 = p.y + 24;
    S.flying.push({ col: c.col, k: -i * 0.09, x: x0, y: y0, x0, y0,
      x1: rp.x + (i - (n - 1) / 2) * 54, y1: by + (i % 2) * 12 });
  });
  const aim = 1 - clamp(Math.abs(S.px - S.ringX) * 0.8 + Math.abs(S.alt - S.ringAlt) / 600 + Math.abs(S.ringZ - 0.72) * 0.9, 0, 1);
  const pts = Math.round(n * 120 * S.combo * (0.45 + aim * 0.85) * (0.7 + S.whipCharge * 0.6));
  S.score += pts; S.delivered += n; S.lastDropN = n; S.bestCombo = Math.max(S.bestCombo, S.combo);
  say("IGNITION DROP +" + pts + (aim > 0.8 ? " · RUNWAY LIT!" : ""));
  S.chain = []; S.combo = 1; S.whipCharge = 0; S.shake = 0.5; S.flash = 0.7; S.burstT = 1.6;
  [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, 0.22, "triangle", 0.07), i * 85));
}
function update(dt) {
  if (S.paused) return;
  S.t += dt;
  S.msgT = Math.max(0, S.msgT - dt); S.burstT = Math.max(0, (S.burstT || 0) - dt); S.shake = Math.max(0, S.shake - dt * 1.6); S.flash = Math.max(0, S.flash - dt * 2);
  const cruise = S.mode !== "play";
  let steer = 0, climb = 0;
  if (!cruise) {
    if (keys.ArrowLeft || keys.KeyA) steer -= 1;
    if (keys.ArrowRight || keys.KeyD) steer += 1;
    if (keys.ArrowUp || keys.KeyW) climb += 1;
    if (keys.ArrowDown || keys.KeyS) climb -= 1;
    if (mouseX !== null && S.t - mouseT < 2.5) { steer += clamp((mouseX - 0.5) * 2.4, -1, 1); climb += clamp((0.45 - mouseY) * 2.4, -1, 1); }
  } else { steer = Math.sin(S.t * 0.5) * 0.35; climb = Math.sin(S.t * 0.37) * 0.3; }
  S.bank = lerp(S.bank, clamp(steer, -1, 1), dt * 4.5);
  S.px = clamp(S.px + S.bank * dt * 0.85, -1, 1);
  S.py = clamp(S.py + clamp(climb, -1, 1) * dt * 0.8, -1, 1);
  S.hdg = ((S.hdg + S.bank * dt * 26) % 360 + 360) % 360;
  const boost = !cruise && (keys.ShiftLeft || keys.ShiftRight);
  S.throttle = lerp(S.throttle, boost ? 1 : 0.62, dt * 2);
  const targetSpd = 96 + S.throttle * 118 - S.chain.length * 3 - Math.max(climb, 0) * 16;
  S.spd = lerp(S.spd, targetSpd, dt * 1.4);
  S.alt = clamp(lerp(S.alt, 213 + S.py * 230, dt * 1.8), 18, 520);
  S.dist += S.spd * dt * 0.09;
  // aurora breathes on a slow cycle; charge rate follows its intensity
  S.aurora = clamp(0.68 + Math.sin(S.t * 0.23) * 0.24 + Math.sin(S.t * 0.071 + 2) * 0.14, 0.25, 1);
  if (S.alt < 60 && !cruise) S.whipCharge = clamp(S.whipCharge + dt * 0.16 * (0.6 + S.aurora * 0.8), 0, 1);
  // katabatic gusts arrive in pulses and shove the airframe sideways;
  // banking into them is part of lining up the salvo
  S.gustT -= dt;
  if (S.gustT <= 0) {
    S.gustT = rr(2.6, 5.2);
    S.gust = rr(-1, 1) * rr(0.25, 0.95);
    if (!cruise && Math.abs(S.gust) > 0.72) say(S.gust > 0 ? "GUST FROM THE LEFT — BANK INTO IT" : "GUST FROM THE RIGHT — BANK INTO IT");
  }
  S.gust = lerp(S.gust, 0, dt * 0.35);
  if (!cruise) S.px = clamp(S.px + S.gust * dt * 0.13, -1, 1);
  // ice-crystal spray kicked up by the skis at skim height
  if (S.alt < 70 && S.mode === "play") {
    const pp = planePose();
    for (let i = 0; i < 3; i++) {
      S.spray.push({
        x: pp.x + (i % 2 ? 72 : -72) + rr(-8, 8), y: pp.y + 98,
        vx: rr(-46, 46) + S.gust * 60, vy: rr(24, 88),
        r: rr(1.6, 3.6), a: rr(0.5, 0.95),
      });
    }
    if (S.spray.length > 220) S.spray.splice(0, S.spray.length - 220);
  }
  S.spray = S.spray.filter(sp => {
    sp.x += sp.vx * dt; sp.y += sp.vy * dt; sp.vy += dt * 130; sp.a -= dt * 1.15;
    return sp.a > 0;
  });
  const flow = dt * (0.028 + S.spd / 5200);
  S.islands.forEach(i => { i.z += flow * 0.55; if (i.z > 0.98) { i.z = 0.10; i.x = rr(-1.5, 1.5); i.seed = Math.round(rr(1, 9999)); } });
  S.clouds.forEach(c => { c.z += flow * 1.25; if (c.z > 1.0) { c.z = 0.12; c.x = (rnd() > 0.5 ? 1 : -1) * rr(0.6, 1.25); } });
  S.gulls.forEach(g => { g.z += flow; if (g.z > 1) { g.z = 0.12; g.x = rr(-1, 1); } });
  S.ringZ += flow * 0.8; if (S.ringZ > 0.96) { S.ringZ = 0.24; S.ringX = rr(-0.55, 0.55); S.ringAlt = rr(70, 220); S.pillars = []; }
  // flying pods land and plant light pillars (also in cruise so bursts finish)
  S.flying = S.flying.filter(f => {
    f.k += dt * 1.5; if (f.k < 0) return true;
    const k = clamp(f.k, 0, 1);
    f.x = lerp(f.x0, f.x1, k); f.y = lerp(f.y0, f.y1, k) - Math.sin(k * Math.PI) * 130;
    if (k >= 1) {
      S.splashes.push({ x: f.x1, y: f.y1, r: 12, a: 1 });
      S.pillars.push({ x: f.x1, y: f.y1 }); if (S.pillars.length > 6) S.pillars.shift();
      beep(300, 0.14, "sine", 0.05); return false;
    }
    return true;
  });
  S.splashes = S.splashes.filter(sp => { sp.r += dt * 90; sp.a -= dt * 0.8; return sp.a > 0; });
  if (S.sparks.length > 180) S.sparks.splice(0, S.sparks.length - 180);
  S.sparks = S.sparks.filter(sp => { sp.x += (sp.vx || 0) * dt; sp.y += (sp.vy || 0) * dt; sp.a -= dt * 1.4; return sp.a > 0; });
  if (cruise) return;
  S.timeLeft -= dt;
  if (S.timeLeft <= 0) {
    S.mode = "log"; S.logGrade = S.delivered >= 12 ? "GREASED · SKIS DOWN" : S.delivered >= 6 ? "FIRM · SNOW SPRAY" : "WHITEOUT · ROUGH";
    beep(392, 0.4, "triangle", 0.07); return;
  }
  S.balloons.forEach(b => {
    b.z += flow * 1.05;
    if (b.z > 0.98) { b.z = rr(0.12, 0.3); b.x = rr(-0.75, 0.75); b.alt = rr(60, 340); b.got = false; }
    if (!b.got && b.z > 0.78 && Math.abs(b.x - S.px) < 0.30 && Math.abs(b.alt - S.alt) < 105) {
      b.got = true;
      if (S.chain.length < 6) {
        S.chain.push({ col: b.col }); S.hooked++; S.combo = Math.min(1 + S.chain.length, 6);
        say("POD ARMED " + S.chain.length + "/6 · SYNC ×" + S.combo);
        beep(660 + S.chain.length * 90, 0.16, "triangle", 0.07);
        for (let i = 0; i < 10; i++) S.sparks.push({ x: W / 2 + S.px * 300, y: 380, r: rr(2, 4.5), col: C.amber, a: 1, vx: rr(-90, 90), vy: rr(-70, 30) });
      } else { S.score += 60; say("ALL PODS ARMED — +60 BONUS"); }
    }
  });
  S.gates.forEach(g => { g.z += flow * 1.02;
    if (g.z > 0.98) { g.z = rr(0.14, 0.3); g.x = rr(-0.6, 0.6); g.alt = rr(90, 340); g.hit = false; }
    if (!g.hit && g.z > 0.78 && Math.pow((g.x - S.px) / 0.30, 2) + Math.pow((g.alt - S.alt) / 95, 2) <= 1) {
      g.hit = true; S.gatesHit++; S.score += 150;
      S.whipCharge = clamp(S.whipCharge + 0.34, 0, 1);
      if (S.chain.length < 6) { S.chain.push({ col: POD_COLS[S.chain.length] }); S.hooked++; }
      S.combo = Math.min(1 + S.chain.length, 6);
      say("ION GATE +150 · POD SYNCED ×" + S.combo); beep(880, 0.2, "triangle", 0.07);
      for (let i = 0; i < 12; i++) S.sparks.push({ x: W / 2 + S.px * 300 + rr(-70, 70), y: 360 + rr(-60, 60), r: rr(2, 4.5), col: C.mint, a: 1, vx: rr(-70, 70), vy: rr(-50, 40) });
    } });
  S.currents.forEach(c => { c.z += flow; if (c.z > 0.98) { c.z = 0.15; c.x = rr(-0.6, 0.6); }
    if (c.z > 0.78 && Math.abs(c.x - S.px) < 0.34 && Math.abs(c.alt - S.alt) < 110) {
      S.whipCharge = clamp(S.whipCharge + dt * 0.5, 0, 1); S.spd += dt * 26; } });
  S.storms.forEach(st => { st.z += flow * 0.9; if (st.z > 0.98) { st.z = 0.15; st.x = rr(-0.9, 0.9); }
    if (st.z > 0.78 && Math.abs(st.x - S.px) < 0.3 && Math.abs(st.alt - S.alt) < 120) {
      const hadPods = S.chain.length > 0;
      S.chain = S.chain.slice(0, Math.max(0, S.chain.length - 2)); S.combo = 1 + S.chain.length;
      S.shake = 1; say(hadPods ? "BLIZZARD WALL KNOCKED PODS LOOSE!" : "BLIZZARD WALL — HOLD ON!"); beep(90, 0.5, "sawtooth", 0.08); st.z = 0.15; st.x = rr(-0.9, 0.9); st.alt = rr(90, 340); } });
}

// ---------- input ----------
if (typeof document !== "undefined" && document.addEventListener) {
  document.addEventListener("keydown", e => {
    keys[e.code] = true;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(e.code) && e.preventDefault) e.preventDefault();
    if (e.repeat) return;
    if (e.code === "KeyM") S.muted = !S.muted;
    if (e.code === "KeyP" && S.mode === "play") { S.paused = !S.paused; say(S.paused ? "PAUSED — P TO RESUME" : "RESUMED"); }
    if (e.code === "KeyH") S.help = !S.help;
    if (e.code === "Enter" && S.mode !== "play") startGame();
    if (e.code === "KeyR") startGame();
    if (e.code === "Space" && S.mode === "play") whipDrop();
  });
  document.addEventListener("keyup", e => { keys[e.code] = false; });
  if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("blur", () => { for (const k in keys) keys[k] = false; });
}
if (canvas.addEventListener) {
  canvas.addEventListener("pointermove", e => {
    const r = canvas.getBoundingClientRect();
    mouseX = (e.clientX - r.left) / r.width; mouseY = (e.clientY - r.top) / r.height; mouseT = S.t;
  });
  canvas.addEventListener("pointerdown", () => { if (S.mode !== "play") startGame(); else whipDrop(); });
}

// ---------- showcase states (real scene, staged numbers) ----------
function stageShot(name) {
  S.t = 3.2; S.dist = 40;
  S.balloons = [
    { x: -0.68, alt: 268, z: 0.34, col: "#ffb84d", got: false, bob: 1.2 },
    { x: -0.48, alt: 336, z: 0.62, col: "#ff7a1a", got: false, bob: 3.1 },
    { x: 0.68, alt: 296, z: 0.80, col: "#ffd166", got: false, bob: 5.0 },
  ];
  // keep the centre of the frame clean dark ice so the white airframe
  // pops: ridges live at the edges in showcase frames
  S.islands.forEach((isl, i) => { isl.x = (i % 2 ? 1 : -1) * (0.95 + (i % 3) * 0.28); });
  S.clouds.forEach((c, i) => { c.x = (i % 2 ? 1 : -1) * (0.95 + (i % 3) * 0.22); });
  S.storms = [{ x: -1.05, alt: 330, z: 0.62 }, { x: 1.1, alt: 200, z: 0.9 }];
  S.currents = [{ x: -0.5, alt: 150, z: 0.42 }];
  const pods5 = POD_COLS.slice(0, 5).map(col => ({ col }));
  if (name === "title") {
    S.gates = [{ x: 0.85, alt: 380, z: 0.55, hit: false }, { x: -0.4, alt: 180, z: 0.9, hit: true }];
    Object.assign(S, { mode: "title", px: 0.66, py: -0.08, bank: -0.34, spd: 128, alt: 261, hdg: 33,
      chain: pods5.slice(0, 3), score: 0, combo: 4, delivered: 0, timeLeft: 90, whipCharge: 0.55, ringX: 0.27, ringZ: 0.58, pillars: [] });
  } else if (name === "whip" || name === "flare") {
    // depth chain left→centre→right: plane low-left, gate mid-frame,
    // runway right, each with dark ice between (thumbnail legibility)
    S.gates = [{ x: -0.04, alt: 310, z: 0.42, hit: false }, { x: -0.55, alt: 260, z: 0.88, hit: true }];
    Object.assign(S, { mode: "whip", px: -0.50, py: -0.52, bank: 0.52, spd: 214, alt: 47, hdg: 41,
      chain: [], score: 5447, combo: 6, delivered: 11, hooked: 16, timeLeft: 41, whipCharge: 0.88, ringX: 0.27, ringZ: 0.44, flash: 0.05 });
    S.balloons = [
      { x: -0.92, alt: 330, z: 0.40, col: "#ffb84d", got: false, bob: 1.2 },
      { x: 0.86, alt: 360, z: 0.34, col: "#ff7a1a", got: false, bob: 3.1 },
    ];
    const rp = proj(S.ringX, 0, S.ringZ), by = seaY(S.ringZ) - 30, p = planePose();
    S.flying = POD_COLS.slice(0, 5).map((col, i) => {
      const k = 0.34 + i * 0.13;
      const side = i < 3 ? -1 : 1, kk = i % 3;
      const x0 = p.x + side * (86 + kk * 52), y0 = p.y + 24;
      const x1 = rp.x + (i - 2) * 54, y1 = by + (i % 2) * 12;
      return { col, k, x0, y0, x1, y1, x: lerp(x0, x1, k), y: lerp(y0, y1, k) - Math.sin(k * Math.PI) * 130 };
    });
    S.splashes = [{ x: rp.x - 108, y: by + 8, r: 34, a: 0.9 }, { x: rp.x + 108, y: by + 14, r: 22, a: 0.8 }];
    S.pillars = [{ x: rp.x - 162, y: by + 4 }, { x: rp.x + 162, y: by + 6 }];
  } else if (name === "log" || name === "approach") {
    S.gates = [{ x: -0.62, alt: 240, z: 0.8, hit: true }];
    Object.assign(S, { mode: "log", px: -0.42, py: -0.55, bank: 0.16, spd: 71, alt: 14, hdg: 36,
      chain: [], score: 5120, combo: 1, bestCombo: 6, delivered: 17, hooked: 19, timeLeft: 0, whipCharge: 0.3, ringX: -0.3, ringZ: 0.55 });
    const rp = proj(S.ringX, 0, S.ringZ), by = seaY(S.ringZ) - 30;
    S.pillars = [-2, -1, 0, 1, 2].map(i => ({ x: rp.x + i * 54, y: by + (Math.abs(i) % 2) * 10 }));
  } else if (name === "skim") {
    S.gates = [{ x: 0.3, alt: 120, z: 0.52, hit: false }, { x: -0.52, alt: 150, z: 0.88, hit: true }];
    Object.assign(S, { mode: "play", px: 0.14, py: -0.9, bank: 0.44, spd: 196, alt: 38, hdg: 44,
      chain: pods5, score: 2318, combo: 6, delivered: 6, hooked: 11, timeLeft: 57, whipCharge: 0.96, ringX: 0.3, ringZ: 0.5, pillars: [] });
    S.msg = "SKIM CHARGE FULL — DROP THE SALVO!"; S.msgT = 2;
  } else { // play — the cover
    // cover depth chain: plane lower-left, ion gate centre-ahead,
    // runway lower-right; sounders spread along the route, not stacked
    S.gates = [{ x: 0.08, alt: 318, z: 0.42, hit: false }, { x: -0.52, alt: 150, z: 0.88, hit: true }];
    S.balloons = [
      { x: -0.30, alt: 352, z: 0.38, col: "#ffb84d", got: false, bob: 1.2 },
      { x: 0.52, alt: 386, z: 0.30, col: "#ff7a1a", got: false, bob: 3.1 },
      { x: 0.94, alt: 300, z: 0.62, col: "#ffd166", got: false, bob: 5.0 },
    ];
    Object.assign(S, { mode: "play", px: -0.54, py: -0.34, bank: -0.46, spd: 147, alt: 213, hdg: 36,
      chain: pods5, score: 1847, combo: 6, delivered: 6, hooked: 11, timeLeft: 63, whipCharge: 0.73, ringX: 0.31, ringZ: 0.44, pillars: [], gust: 0.55 });
    S.msg = ""; S.msgT = 0;
  }
  draw();
}
if (SHOT) {
  stageShot(SHOT);
} else if (typeof requestAnimationFrame === "function") {
  let last = performance.now();
  const frame = now => {
    const dt = clamp((now - last) / 1000, 0, 0.05); last = now;
    update(dt); draw(); requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
} else {
  draw();
}
