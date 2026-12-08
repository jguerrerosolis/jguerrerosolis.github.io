// The lab: a test bench built from code with three.js. No model files, no image files:
// every surface (oak grain, hammertone enamel, glazed tiles, printed front panels) is painted
// into a canvas at load time. Every instrument carries a calibration tag; click one to open
// its test report. The scene renders only when something changes.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const root = document.documentElement;
const wrap = document.getElementById("lab");
const stage = document.getElementById("lab-stage");
const reader = document.getElementById("reader");
const tagBox = document.getElementById("lab-tags");
const DATA = window.LAB_DATA || { KILLS: [], REPORTS: {} };
const FONT = '"Barlow Semi Condensed", sans-serif';

// Canvas labels need the web fonts loaded first (wait at most 2 s).
if (document.fonts) {
  await Promise.race([
    Promise.all(['500 20px "Barlow Semi Condensed"', '600 20px "Barlow Semi Condensed"', '500 20px "STIX Two Text"'].map(f => document.fonts.load(f))),
    new Promise(r => setTimeout(r, 2000)),
  ]).catch(() => {});
}

const C = {
  enamel: 0x5b7062, enamel2: 0x8a9a86, cream: 0xd9d6c4, putty: 0xb9b49f, ink: 0x14213a, black: 0x1c1f1d,
  accent: 0xb8322b, amber: 0xb08a2a, brass: 0xb8914a, steel: 0xa9aeab, rubber: 0x232624, tissue: 0xd99b8f,
};

// ---------- view switch (lab / plain) ----------
// The switch itself lives in bench.js so it works even if this module fails to load.
addEventListener("viewchange", e => { if (e.detail === "lab") { resize(); invalidate(); } });

// ---------- renderer ----------
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
} catch (e) {
  wrap.classList.add("no-webgl");
  throw e;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2f3b35);
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.35;
}
const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 40);
const LOOK = new THREE.Vector3(0.1, 0.55, -0.3);
const BASE = new THREE.Vector3(0.1, 1.5, 3.4);
const camHome = BASE.clone();

// ---------- lights: a warm window key from the left, a cool fill, the desk lamp ----------
scene.add(new THREE.HemisphereLight(0xf4efe2, 0x2b2620, 0.7));
const sun = new THREE.DirectionalLight(0xffe9c8, 2.4);
sun.position.set(-2.8, 4, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 2.5, bottom: -1.5, near: 0.5, far: 12 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
sun.shadow.radius = 5;
scene.add(sun);
const fill = new THREE.DirectionalLight(0xc9dbe6, 0.45);
fill.position.set(3, 2, 3);
scene.add(fill);

// ---------- helpers ----------
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0, ...o });
function mesh(geo, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}
const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };
const rbox = (w, h, d, r, material) => mesh(new RoundedBoxGeometry(w, h, d, 3, r), material);
const cyl = (rt, rb, h, material, seg = 32) => mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material);
const rand = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();

function canvasTex(w, h, draw, repeat) {
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d");
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.userData = { cv, ctx };
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
const dataTex = (t) => { const d = t.clone(); d.colorSpace = THREE.NoColorSpace; d.needsUpdate = true; return d; };
function plane(w, h, tex, o = {}) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, ...o }));
  m.receiveShadow = true;
  return m;
}

// Oak: grain lines bent by two slow waves, darker latewood, a few pores.
function oak(w, h, base = [168, 112, 62], seed = 0) {
  return canvasTex(w, h, (ctx) => {
    const img = ctx.createImageData(w, h), d = img.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = y + 9 * Math.sin(x * 0.006 + seed) + 4 * Math.sin(x * 0.021 + y * 0.03 + seed * 2);
      const ring = Math.sin(u * 0.55) * 0.5 + 0.5, fine = Math.sin(u * 2.3 + x * 0.002) * 0.5 + 0.5;
      const k = 0.84 + 0.1 * Math.pow(ring, 3) + 0.04 * fine - 0.04 * Math.random();
      const i = (y * w + x) * 4;
      d[i] = base[0] * k; d[i + 1] = base[1] * k; d[i + 2] = base[2] * k; d[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    ctx.globalAlpha = 0.25;
    for (let n = 0; n < w * h / 900; n++) { ctx.fillStyle = "#3a2210"; ctx.fillRect(rand() * w, rand() * h, 2 + rand() * 5, 1); }
    ctx.globalAlpha = 1;
  });
}
// Hammertone: overlapping shallow dents. Used as bump and as a faint colour variation.
const hammer = canvasTex(512, 512, (ctx, w, h) => {
  ctx.fillStyle = "#b8b8b8"; ctx.fillRect(0, 0, w, h);
  for (let n = 0; n < 2600; n++) {
    const x = rand() * w, y = rand() * h, r = 3 + rand() * 9, g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
    g.addColorStop(0, "rgba(255,255,255,0.22)"); g.addColorStop(0.7, "rgba(120,120,120,0.10)"); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
}, [3, 3]);
const hammerBump = dataTex(hammer);
const enamel = (color, o = {}) => mat(color, { map: hammer, bumpMap: hammerBump, bumpScale: 0.6, roughness: 0.42, metalness: 0.15, ...o });
// Brushed aluminium front panel, printed with labels and scales by draw().
function faceplate(w, h, draw, bg = "#d7d9d3") {
  const px = 768, py = Math.round(px * h / w);
  return canvasTex(px, py, (ctx) => {
    ctx.fillStyle = bg; ctx.fillRect(0, 0, px, py);
    for (let y = 0; y < py; y++) { ctx.fillStyle = `rgba(${rand() > 0.5 ? "255,255,255" : "0,0,0"},${0.03 + rand() * 0.05})`; ctx.fillRect(0, y, px, 1); }
    ctx.strokeStyle = "rgba(0,0,0,0.25)"; ctx.lineWidth = 3; ctx.strokeRect(1.5, 1.5, px - 3, py - 3);
    for (const [sx, sy] of [[14, 14], [px - 14, 14], [14, py - 14], [px - 14, py - 14]]) screw(ctx, sx, sy, 7);
    ctx.fillStyle = "#1f2422"; ctx.textBaseline = "middle";
    draw(ctx, px, py);
  });
}
function screw(ctx, x, y, r) {
  const g = ctx.createRadialGradient(x - r / 3, y - r / 3, 0, x, y, r);
  g.addColorStop(0, "#f2f2ee"); g.addColorStop(1, "#7d827e");
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.55)"; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(x - r * 0.6, y - r * 0.2); ctx.lineTo(x + r * 0.6, y + r * 0.2); ctx.stroke();
}
function ticks(ctx, x, y, r, n = 11, from = -2.4, to = 2.4, labels) {
  ctx.strokeStyle = "#1f2422"; ctx.lineWidth = 2;
  for (let i = 0; i < n; i++) {
    const a = from + (to - from) * i / (n - 1) - Math.PI / 2, l = i % 5 ? 6 : 11;
    ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); ctx.lineTo(x + Math.cos(a) * (r + l), y + Math.sin(a) * (r + l)); ctx.stroke();
  }
  if (labels) {
    ctx.font = `500 15px ${FONT}`; ctx.textAlign = "center";
    labels.forEach((s, i) => { const a = from + (to - from) * i / (labels.length - 1) - Math.PI / 2; ctx.fillText(s, x + Math.cos(a) * (r + 24), y + Math.sin(a) * (r + 24)); });
    ctx.textAlign = "left";
  }
}
function txt(ctx, s, x, y, size = 18, weight = 500, align = "left", color = "#1f2422") {
  ctx.fillStyle = color; ctx.font = `${weight} ${size}px ${FONT}`; ctx.textAlign = align; ctx.fillText(s, x, y); ctx.textAlign = "left";
}
// A knob with a fluted skirt and a pointer line, facing +z.
function knob(r, color = C.black) {
  const g = new THREE.Group();
  const skirt = cyl(r * 1.25, r * 1.3, r * 0.25, mat(0x2a2d2b, { roughness: 0.5 }), 40);
  skirt.rotation.x = Math.PI / 2; skirt.position.z = r * 0.12;
  const body = cyl(r * 0.9, r, r * 0.9, mat(color, { roughness: 0.35 }), 24);
  body.rotation.x = Math.PI / 2; body.position.z = r * 0.6;
  const cap = cyl(r * 0.7, r * 0.7, 0.002, mat(C.steel, { metalness: 0.9, roughness: 0.25 }), 24);
  cap.rotation.x = Math.PI / 2; cap.position.z = r * 1.06;
  const line = mesh(new THREE.BoxGeometry(r * 0.12, r * 0.6, 0.003), mat(0xf2efe6), 0, r * 0.35, r * 1.07);
  g.add(skirt, body, cap, line);
  g.rotation.z = (rand() - 0.5) * 2;
  return g;
}
// A cased bench instrument: hammertone shell, inset front panel, rubber feet, top vents, carry handle.
function instrument({ w, h, d, color = C.enamel, panel, handle = true }) {
  const g = new THREE.Group();
  g.add(at(rbox(w, h, d, Math.min(0.03, h * 0.12), enamel(color)), 0, h / 2 + 0.012, 0));
  const plate = plane(w - 0.04, h - 0.04, panel, { roughness: 0.45, metalness: 0.35 });
  plate.position.set(0, h / 2 + 0.012, d / 2 + 0.0015);
  g.add(plate);
  g.add(at(mesh(new THREE.BoxGeometry(w - 0.02, 0.008, 0.004), mat(0x2c302e, { metalness: 0.3, roughness: 0.4 })), 0, 0.016 + h - 0.008, d / 2 + 0.001));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(at(cyl(0.018, 0.02, 0.012, mat(C.rubber, { roughness: 0.9 }), 16), sx * (w / 2 - 0.05), 0.006, sz * (d / 2 - 0.05)));
  for (let i = 0; i < 7; i++) g.add(at(mesh(new THREE.BoxGeometry(w * 0.35, 0.002, 0.008), mat(0x111312)), w * 0.15, h + 0.0125, -d * 0.3 + i * 0.022));
  if (handle) {
    const hm = mat(0x2a2d2b, { roughness: 0.4, metalness: 0.4 });
    const bar = mesh(new THREE.TorusGeometry(w * 0.32, 0.009, 8, 32, Math.PI), hm);
    bar.position.set(0, h + 0.012, 0); bar.scale.y = 0.18;
    g.add(bar);
  }
  return g;
}
// Yellow calibration sticker printed on the casing (the in-world twin of the HTML tags).
function calSticker(code, w = 0.09) {
  const t = canvasTex(256, 128, (ctx, W, H) => {
    ctx.fillStyle = "#e9c646"; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "#1a1a12"; ctx.lineWidth = 3; ctx.strokeRect(6, 6, W - 12, H - 12);
    txt(ctx, "CALIBRATED", 16, 30, 24, 600, "left", "#1a1a12");
    txt(ctx, code, 16, 72, 40, 600, "left", "#1a1a12");
    txt(ctx, "SEE REGISTER", 16, 106, 18, 500, "left", "#1a1a12");
  });
  return plane(w, w / 2, t, { roughness: 0.6 });
}

// ---------- room ----------
// Upper wall: limewashed plaster. Lower wall: glazed green tiles behind the bench.
const plaster = canvasTex(512, 512, (ctx, w, h) => {
  ctx.fillStyle = "#3b4a42"; ctx.fillRect(0, 0, w, h);
  ctx.filter = "blur(6px)";
  for (let n = 0; n < 900; n++) { ctx.fillStyle = `rgba(${rand() > 0.5 ? "255,255,240" : "10,20,15"},${rand() * 0.012})`; ctx.beginPath(); ctx.arc(rand() * w, rand() * h, 10 + rand() * 30, 0, 7); ctx.fill(); }
  ctx.filter = "none";
  for (let n = 0; n < 5000; n++) { ctx.fillStyle = `rgba(0,0,0,${rand() * 0.05})`; ctx.fillRect(rand() * w, rand() * h, 1, 1); }
}, [5, 3]);
{
  const wall = mesh(new THREE.PlaneGeometry(14, 7), mat(0xffffff, { map: plaster, bumpMap: dataTex(plaster), bumpScale: 0.4, roughness: 0.95 }), 0, 1.6, -1.06);
  wall.castShadow = false;
  scene.add(wall);
  const tiles = canvasTex(512, 256, (ctx, w, h) => {
    ctx.fillStyle = "#26302b"; ctx.fillRect(0, 0, w, h);
    const tw = 64, th = 32;
    for (let r = 0; r < h / th; r++) for (let c = -1; c < w / tw + 1; c++) {
      const x = c * tw + (r % 2) * tw / 2, y = r * th, v = 0.9 + rand() * 0.16;
      const g = ctx.createLinearGradient(0, y, 0, y + th);
      g.addColorStop(0, `rgb(${120 * v},${150 * v},${132 * v})`); g.addColorStop(0.15, `rgb(${86 * v},${112 * v},${98 * v})`); g.addColorStop(1, `rgb(${70 * v},${92 * v},${80 * v})`);
      ctx.fillStyle = g; ctx.fillRect(x + 2, y + 2, tw - 4, th - 4);
    }
  }, [6, 2]);
  const tw = mesh(new THREE.BoxGeometry(5.2, 0.62, 0.02), mat(0xffffff, { map: tiles, bumpMap: dataTex(tiles), bumpScale: 1.2, roughness: 0.22 }), 0, 0.31, -1.05);
  tw.material.map.repeat.set(4.5, 1.25); tw.material.bumpMap.repeat.set(4.5, 1.25);
  scene.add(tw);
  scene.add(mesh(new THREE.BoxGeometry(5.2, 0.03, 0.04), mat(0x2b3530, { roughness: 0.3 }), 0, 0.63, -1.04));
}

// Bench: thick oak top with a rounded front edge, painted steel drawer cabinet underneath.
const oakTop = oak(1024, 256, [150, 100, 60]);
oakTop.wrapS = oakTop.wrapT = THREE.RepeatWrapping; oakTop.repeat.set(2, 1);
const oakMat = mat(0xffffff, { map: oakTop, bumpMap: dataTex(oakTop), bumpScale: 0.3, roughness: 0.48 });
{
  const top = rbox(4.8, 0.08, 1.8, 0.025, oakMat);
  top.position.set(0, -0.04, -0.2);
  scene.add(top);
  const cab = enamel(0x4c5d53, { roughness: 0.5 });
  scene.add(mesh(new THREE.BoxGeometry(4.6, 0.95, 1.55), cab, 0, -0.56, -0.26));
  for (const x of [-1.53, 0, 1.53]) {
    for (const y of [-0.24, -0.62]) {
      const front = rbox(1.44, 0.34, 0.02, 0.008, cab);
      front.position.set(x, y, 0.52);
      scene.add(front);
      scene.add(at(mesh(new THREE.BoxGeometry(0.2, 0.02, 0.03), mat(C.steel, { metalness: 0.85, roughness: 0.3 })), x, y - 0.05, 0.545));
      const card = canvasTex(128, 48, (ctx, w, h) => { ctx.fillStyle = "#f1eee2"; ctx.fillRect(0, 0, w, h); txt(ctx, ["PROBES", "LEADS", "SPARES", "PAPER", "FILTERS", "MANUALS"][Math.floor(rand() * 6)], w / 2, h / 2 + 2, 22, 600, "center", "#14213a"); });
      scene.add(at(plane(0.1, 0.035, card), x, y + 0.04, 0.5315));
      scene.add(at(mesh(new THREE.BoxGeometry(0.112, 0.045, 0.003), mat(C.steel, { metalness: 0.8, roughness: 0.35, transparent: true, opacity: 0.35 })), x, y + 0.04, 0.533));
    }
  }
  const floor = mesh(new THREE.PlaneGeometry(14, 8), mat(0x2a2722, { map: oak(512, 512, [70, 58, 46], 3), roughness: 0.8 }), 0, -1.03, 0);
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  // Green rubber work mat with a printed centimetre grid and a stitched border.
  const matTex = canvasTex(1536, 512, (ctx, w, h) => {
    ctx.fillStyle = "#4a6a59"; ctx.fillRect(0, 0, w, h);
    for (let n = 0; n < 6000; n++) { ctx.fillStyle = `rgba(0,0,0,${rand() * 0.06})`; ctx.fillRect(rand() * w, rand() * h, 2, 2); }
    for (let x = 0; x <= w; x += 16) { ctx.fillStyle = x % 80 ? "rgba(225,238,222,0.10)" : "rgba(225,238,222,0.24)"; ctx.fillRect(x, 0, x % 80 ? 1 : 2, h); }
    for (let y = 0; y <= h; y += 16) { ctx.fillStyle = y % 80 ? "rgba(225,238,222,0.10)" : "rgba(225,238,222,0.24)"; ctx.fillRect(0, y, w, y % 80 ? 1 : 2); }
    ctx.strokeStyle = "rgba(240,236,214,0.7)"; ctx.lineWidth = 3; ctx.setLineDash([14, 10]);
    ctx.strokeRect(22, 22, w - 44, h - 44); ctx.setLineDash([]);
    ctx.globalAlpha = 0.55;
    for (let i = 1; i < 19; i++) txt(ctx, String(i * 5), i * 80, 46, 18, 500, "center", "#eef3ea");
    txt(ctx, "ESD SAFE WORK SURFACE", w - 60, h - 46, 22, 600, "right", "#eef3ea");
    ctx.globalAlpha = 1;
  });
  const workMat = mesh(new RoundedBoxGeometry(3.9, 0.006, 1.0, 2, 0.003), mat(0xffffff, { map: matTex, roughness: 0.85 }), 0.05, 0.003, 0.15);
  scene.add(workMat);
}

// A shelf of report binders and a framed certificate on the wall.
{
  const shelf = rbox(2.2, 0.035, 0.26, 0.008, oakMat);
  shelf.position.set(1.25, 1.02, -0.93);
  scene.add(shelf);
  for (const x of [0.35, 2.15]) {
    const br = mesh(new THREE.BoxGeometry(0.02, 0.12, 0.2), mat(0x2a2d2b, { metalness: 0.5, roughness: 0.4 }), x, 0.95, -0.95);
    scene.add(br);
  }
  const spines = [["IEC 60601-2-25", "#2c3b5a"], ["R-01 ST", "#2c3b5a"], ["R-02", "#5d6b5f"], ["R-03", "#5d6b5f"], ["KT 01-05", "#7a2a26"], ["KT 06-10", "#7a2a26"], ["PTB-XL", "#c9c3ad"], ["MIT-BIH", "#c9c3ad"], ["NOTES", "#3d4a43"]];
  let x = 0.5;
  spines.forEach(([s, col], i) => {
    const w = 0.07 + (i % 3) * 0.012, h = 0.28 + (i % 2) * 0.03;
    const t = canvasTex(64, 256, (ctx, W, H) => {
      ctx.fillStyle = col; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fillRect(4, 0, 3, H);
      ctx.fillStyle = "#f1eee2"; ctx.fillRect(10, 30, W - 20, 150);
      ctx.save(); ctx.translate(W / 2 + 6, 105); ctx.rotate(-Math.PI / 2);
      txt(ctx, s, 0, 0, 17, 600, "center", "#14213a"); ctx.restore();
      ctx.fillStyle = "rgba(0,0,0,0.5)"; ctx.beginPath(); ctx.arc(W / 2, 215, 9, 0, 7); ctx.fill();
    });
    const side = mat(new THREE.Color(col), { roughness: 0.7 });
    const b = mesh(new THREE.BoxGeometry(w, h, 0.22), [side, side, side, side, new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 }), side], x + w / 2, 1.0375 + h / 2, -0.92);
    if (i === spines.length - 1) { b.rotation.z = -0.2; b.position.x += 0.03; b.position.y -= 0.01; }
    scene.add(b);
    x += w + 0.006;
  });
  const cert = canvasTex(512, 384, (ctx, w, h) => {
    ctx.fillStyle = "#f5f7f1"; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#14213a"; ctx.lineWidth = 2; ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.fillStyle = "#dce7da"; ctx.fillRect(18, 18, w - 36, 64);
    txt(ctx, "CERTIFICATE OF CALIBRATION", w / 2, 52, 30, 600, "center", "#14213a");
    ctx.fillStyle = "#c3ccc0";
    for (let i = 0; i < 7; i++) ctx.fillRect(50, 120 + i * 26, i % 3 === 2 ? 240 : 412, 6);
    ctx.strokeStyle = "#14213a"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(w - 100, h - 80, 38, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.arc(w - 100, h - 80, 30, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(50, h - 60);
    for (let i = 0; i < 160; i++) ctx.lineTo(50 + i, h - 60 - Math.sin(i * 0.15) * 8 * Math.sin(i * 0.03));
    ctx.stroke();
  });
  const frame = rbox(0.56, 0.44, 0.025, 0.006, mat(0x2a2420, { roughness: 0.5 }));
  frame.position.set(0.15, 1.3, -1.04);
  const paper = plane(0.5, 0.375, cert, { roughness: 0.9 });
  paper.position.set(0.15, 1.3, -1.026);
  scene.add(frame, paper);
}

// ---------- hotspots ----------
const hotspots = [];
function hotspot(group, key, name, extra = {}) {
  group.userData = { key, name, ...extra };
  group.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.userData.base = o.material.emissive.getHex(); } });
  hotspots.push(group);
  scene.add(group);
  return group;
}

// Patient monitor -> ST fidelity
const monTex = canvasTex(640, 380, () => {});
{
  const g = new THREE.Group();
  const body = rbox(0.92, 0.64, 0.32, 0.05, enamel(C.cream));
  body.position.y = 0.45;
  const bezel = rbox(0.82, 0.5, 0.02, 0.02, mat(0x202422, { roughness: 0.35 }));
  bezel.position.set(-0.03, 0.47, 0.155);
  const scr = plane(0.74, 0.43, monTex, { emissive: 0xffffff, emissiveMap: monTex, emissiveIntensity: 0.85, roughness: 0.15 });
  scr.position.set(-0.03, 0.47, 0.166);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.45), new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.06, roughness: 0.05, metalness: 0.2 }));
  glass.position.set(-0.03, 0.47, 0.168);
  const side = faceplate(0.06, 0.44, (ctx, w, h) => { for (let i = 0; i < 5; i++) { ctx.fillStyle = i === 0 ? "#2e7a57" : "#2a2e2c"; ctx.fillRect(w / 2 - 14, 40 + i * 90, 28, 28); } });
  const keys = plane(0.06, 0.44, side, { roughness: 0.5 });
  keys.position.set(0.415, 0.47, 0.162);
  const stand = cyl(0.05, 0.07, 0.14, enamel(C.putty));
  stand.position.y = 0.07;
  const foot = rbox(0.42, 0.03, 0.28, 0.012, enamel(C.putty));
  foot.position.y = 0.015;
  const brand = canvasTex(256, 32, (ctx, w, h) => { ctx.fillStyle = "#d9d6c4"; ctx.fillRect(0, 0, w, h); txt(ctx, "12-LEAD ECG  ·  V3", 6, h / 2 + 1, 20, 600, "left", "#3a3f3c"); });
  const tag = plane(0.26, 0.032, brand);
  tag.position.set(-0.27, 0.745, 0.161);
  const st = calSticker("R-01", 0.08);
  st.position.set(0.3, 0.745, 0.161);
  g.add(body, bezel, scr, glass, keys, stand, foot, tag, st);
  // lead wires drooping off the back
  for (let i = 0; i < 3; i++) {
    const pts = [new THREE.Vector3(0.3 - i * 0.05, 0.3, -0.16), new THREE.Vector3(0.45 - i * 0.04, 0.12, -0.25), new THREE.Vector3(0.6 - i * 0.03, 0.01, -0.1 + i * 0.05)];
    g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, 0.004, 6), mat([0xe9e5d8, 0x2e7a57, 0x14213a][i], { roughness: 0.5 })));
  }
  g.position.set(-0.35, 0, -0.55);
  hotspot(g, "st", "Patient monitor · ST fidelity");
}

// Signal generator -> impulse test
{
  const panel = faceplate(0.5, 0.18, (ctx, w, h) => {
    ctx.fillStyle = "#16241d"; ctx.fillRect(40, 40, 260, 92);
    ctx.fillStyle = "#9ff0b8"; ctx.font = `500 54px ${FONT}`; ctx.fillText("0.050 Hz", 58, 88);
    txt(ctx, "FUNCTION GENERATOR", 40, 160, 20, 600);
    txt(ctx, "IMPULSE  3 mV · 100 ms", 40, 186, 17);
    ticks(ctx, 560, 96, 52, 21, -2.4, 2.4, ["0", "", "", "", "1"]);
    txt(ctx, "CUT-OFF", 560, 186, 17, 600, "center");
    ctx.fillStyle = "#2a2e2c"; ["SINE", "PULSE", "OUT"].forEach((s, i) => { ctx.fillRect(330 + i * 0, 44 + i * 30, 40, 18); txt(ctx, s, 380, 53 + i * 30, 15); });
  });
  const g = instrument({ w: 0.5, h: 0.18, d: 0.36, color: C.enamel2, panel });
  const k = knob(0.032); k.position.set(0.115, 0.115, 0.181); g.add(k);
  const bnc = cyl(0.012, 0.012, 0.03, mat(C.steel, { metalness: 0.9, roughness: 0.25 }), 16);
  bnc.rotation.x = Math.PI / 2; bnc.position.set(-0.2, 0.04, 0.19);
  const st = calSticker("IEC", 0.06); st.position.set(-0.2, 0.17, 0.1815);
  g.add(bnc, st);
  g.position.set(0.88, 0, -0.5);
  g.rotation.y = -0.18;
  hotspot(g, "impulse", "Signal generator · impulse test");
  const pts = [new THREE.Vector3(0.66, 0.04, -0.29), new THREE.Vector3(0.58, 0.01, -0.15), new THREE.Vector3(0.25, 0.01, -0.2), new THREE.Vector3(0.1, 0.012, -0.35), new THREE.Vector3(0.0, 0.2, -0.68)];
  scene.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.006, 8), mat(0x1c1f1d, { roughness: 0.4 })));
}

// Oscilloscope -> overload recovery
{
  const panel = faceplate(0.62, 0.4, (ctx, w, h) => {
    ctx.fillStyle = "#2a2e2c"; ctx.fillRect(28, 28, 420, 316);
    txt(ctx, "RECOVERY  ·  3.3 V", 30, 372, 22, 600);
    txt(ctx, "CH1", 520, 50, 18, 600, "center"); txt(ctx, "VOLTS/DIV", 640, 50, 16, 500, "center");
    ticks(ctx, 520, 130, 34, 11); ticks(ctx, 640, 130, 34, 11);
    txt(ctx, "TIME/DIV", 580, 230, 16, 500, "center"); ticks(ctx, 580, 300, 40, 13);
  });
  const g = instrument({ w: 0.62, h: 0.4, d: 0.42, color: C.enamel, panel });
  const scopeTex = canvasTex(320, 240, (ctx, w, h) => {
    ctx.fillStyle = "#0d1a15"; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(160,220,190,0.2)"; ctx.lineWidth = 1;
    for (let i = 1; i < 10; i++) { ctx.beginPath(); ctx.moveTo(i * w / 10, 0); ctx.lineTo(i * w / 10, h); ctx.stroke(); }
    for (let i = 1; i < 8; i++) { ctx.beginPath(); ctx.moveTo(0, i * h / 8); ctx.lineTo(w, i * h / 8); ctx.stroke(); }
    ctx.shadowColor = "#8ff5c0"; ctx.shadowBlur = 8;
    ctx.strokeStyle = "#a6ffd0"; ctx.lineWidth = 2.5; ctx.beginPath();
    for (let x = 0; x <= w; x++) { const s = x / w * 3, tau = 0.33, y = (1 + 2.2 * s / tau) * Math.exp(-s / tau); ctx.lineTo(x, h * 0.86 - y * h * 0.34); }
    ctx.stroke();
  });
  const scr = plane(0.255, 0.19, scopeTex, { emissive: 0xffffff, emissiveMap: scopeTex, emissiveIntensity: 0.75, roughness: 0.1 });
  scr.position.set(-0.118, 0.232, 0.2125);
  g.add(scr);
  [[0.13, 0.31, 0.028], [0.226, 0.31, 0.028], [0.178, 0.165, 0.034]].forEach(([x, y, r]) => { const k = knob(r); k.position.set(x, y, 0.2115); g.add(k); });
  const st = calSticker("R-02", 0.07); st.position.set(0.24, 0.39, 0.2125);
  g.add(st);
  g.position.set(-1.5, 0, -0.55);
  g.rotation.y = 0.2;
  hotspot(g, "overload", "Oscilloscope · overload recovery");
  // probe lead coiling across the mat
  const pts = []; for (let i = 0; i <= 40; i++) { const a = i / 40; pts.push(new THREE.Vector3(-1.32 + a * 0.5 + Math.sin(a * 9) * 0.05, 0.012 + (a < 0.1 ? (0.1 - a) * 0.6 : 0), -0.33 + a * 0.35 + Math.cos(a * 7) * 0.04)); }
  scene.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.0055, 8), mat(0x2f6f9a, { roughness: 0.45 })));
  const probe = cyl(0.008, 0.012, 0.09, mat(0x1c1f1d, { roughness: 0.4 }), 12);
  probe.rotation.set(Math.PI / 2, 0, 0.8); probe.position.set(-0.8, 0.013, 0.05);
  scene.add(probe);
}

// Card index drawer -> the test register
{
  const g = new THREE.Group();
  const box = rbox(0.42, 0.26, 0.4, 0.01, oakMat);
  box.position.y = 0.13;
  g.add(box);
  for (let i = 0; i < 9; i++) {
    const c = mesh(new THREE.BoxGeometry(0.36, 0.17 + (i % 3) * 0.012, 0.004), mat(i % 4 === 0 ? 0xdce7da : 0xf1eee2, { roughness: 0.9 }), 0, 0.29, -0.14 + i * 0.03);
    c.rotation.x = -0.18;
    g.add(c);
  }
  const holder = canvasTex(256, 96, (ctx, w, h) => {
    ctx.fillStyle = "#f1eee2"; ctx.fillRect(0, 0, w, h);
    txt(ctx, "TEST REGISTER", w / 2, h / 2 - 8, 32, 600, "center", "#14213a");
    txt(ctx, "R-01 · KT-10", w / 2, h / 2 + 26, 22, 500, "center", "#475366");
  });
  g.add(at(plane(0.16, 0.06, holder), 0, 0.15, 0.2015));
  g.add(at(mesh(new THREE.BoxGeometry(0.176, 0.072, 0.004), mat(C.brass, { metalness: 0.85, roughness: 0.3, transparent: true, opacity: 0.55 })), 0, 0.15, 0.203));
  const pull = mesh(new THREE.TorusGeometry(0.03, 0.006, 8, 24, Math.PI), mat(C.brass, { metalness: 0.9, roughness: 0.28 }));
  pull.rotation.z = Math.PI; pull.position.set(0, 0.085, 0.21);
  g.add(pull);
  g.position.set(1.75, 0, -0.55);
  g.rotation.y = -0.25;
  hotspot(g, "register", "Card index · the test register");
}

// Oak test tube rack -> the kill tests, one tube per idea
{
  const g = new THREE.Group();
  const n = Math.max(DATA.KILLS.length, 10), dx = 0.085, w = n * dx + 0.06;
  g.add(at(rbox(w, 0.025, 0.15, 0.008, oakMat), 0, 0.0125, 0));
  const topBar = rbox(w, 0.022, 0.15, 0.008, oakMat);
  g.add(at(topBar, 0, 0.15, 0));
  for (const s of [-1, 1]) g.add(at(rbox(0.022, 0.15, 0.15, 0.006, oakMat), s * (w / 2 - 0.011), 0.08, 0));
  const strip = canvasTex(1024, 48, (ctx, W, H) => {
    ctx.fillStyle = "#f1eee2"; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < n; i++) txt(ctx, "KT-" + String(i + 1).padStart(2, "0"), (i + 0.5) * W / n, H / 2 + 2, 22, 600, "center", "#14213a");
  });
  g.add(at(plane(w - 0.06, 0.02, strip), 0, 0.15, 0.0765));
  g.position.set(0.1, 0, 0.14);
  hotspot(g, "kill-tests", "Tube rack · ten kill tests");
  for (let i = 0; i < n; i++) {
    const k = DATA.KILLS[i] || {};
    const t = new THREE.Group();
    const glass = cyl(0.026, 0.026, 0.27, new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, roughness: 0.04, metalness: 0, clearcoat: 1 }), 24);
    glass.position.y = 0.155; glass.castShadow = false;
    const frac = k.need ? Math.max(0.08, Math.min(1, k.got / k.need)) : 0.5;
    const hl = 0.2 * frac;
    const liquid = cyl(0.022, 0.022, hl, mat(k.inconclusive ? C.amber : C.accent, { roughness: 0.15 }), 20);
    liquid.position.y = 0.035 + hl / 2;
    const line = mesh(new THREE.TorusGeometry(0.027, 0.0022, 6, 28), mat(C.ink), 0, 0.235, 0);
    line.rotation.x = Math.PI / 2;
    const cap = cyl(0.03, 0.029, 0.024, mat(0xe8e2d2, { roughness: 0.5 }), 20);
    cap.position.y = 0.3;
    t.add(glass, liquid, line, cap);
    t.position.set(0.1 + (i - (n - 1) / 2) * dx, 0, 0.14);
    if (k.id) hotspot(t, k.id, k.name, { tube: true });
  }
}

// Bandage roll with a strip unrolled -> bandage kill test
{
  const g = new THREE.Group();
  const weave = canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#ece6d6"; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 4) { ctx.fillStyle = "rgba(120,100,70,0.12)"; ctx.fillRect(i, 0, 1, h); ctx.fillRect(0, i, w, 1); }
  }, [4, 4]);
  const fabric = mat(0xffffff, { map: weave, bumpMap: dataTex(weave), bumpScale: 0.8, roughness: 1 });
  const roll = cyl(0.075, 0.075, 0.1, fabric, 40);
  roll.rotation.z = Math.PI / 2; roll.position.y = 0.075;
  const core = cyl(0.025, 0.025, 0.102, mat(0xcbb796), 24);
  core.rotation.z = Math.PI / 2; core.position.y = 0.075;
  const strip = mesh(new THREE.BoxGeometry(0.1, 0.003, 0.32), fabric, 0, 0.0015, 0.16);
  const stripe = mesh(new THREE.BoxGeometry(0.1, 0.004, 0.012), mat(C.ink), 0, 0.002, 0.26);
  const clip = mesh(new THREE.BoxGeometry(0.04, 0.006, 0.025), mat(C.steel, { metalness: 0.9, roughness: 0.3 }), 0, 0.005, 0.3);
  g.add(roll, core, strip, stripe, clip);
  g.position.set(1.08, 0, 0.05);
  g.rotation.y = -0.5;
  hotspot(g, "bandage", "Bandage roll · flexural wave");
}

// Catheter coil with ring electrodes -> catheter kill test
{
  const g = new THREE.Group();
  const pts = [];
  for (let i = 0; i <= 220; i++) {
    const a = i / 220 * Math.PI * 5, r = 0.04 + 0.012 * a;
    pts.push(new THREE.Vector3(Math.cos(a) * r, 0.014, Math.sin(a) * r));
  }
  for (let i = 1; i <= 12; i++) pts.push(new THREE.Vector3(pts[pts.length - 1].x + 0.02, 0.014, pts[pts.length - 1].z + 0.006));
  const curve = new THREE.CatmullRomCurve3(pts);
  g.add(mesh(new THREE.TubeGeometry(curve, 400, 0.007, 10), mat(0xeef0ea, { roughness: 0.25 })));
  for (const u of [0.95, 0.965, 0.98, 0.995]) {
    const p = curve.getPointAt(u), d = curve.getTangentAt(u);
    const ring = mesh(new THREE.TorusGeometry(0.0075, 0.0025, 8, 20), mat(0xd8dbd8, { metalness: 1, roughness: 0.2 }), p.x, p.y, p.z);
    ring.lookAt(p.clone().add(d));
    g.add(ring);
  }
  // sterile tray under the coil
  const tray = rbox(0.34, 0.012, 0.3, 0.004, mat(0xd8dbd8, { metalness: 0.85, roughness: 0.35 }));
  tray.position.set(0.02, 0.006, 0.01);
  g.add(tray);
  g.position.set(-0.78, 0, 0.05);
  hotspot(g, "catheter", "Catheter · laterolog rings");
}

// Horn antenna over a tissue phantom -> microwave sensing
{
  const g = new THREE.Group();
  const phantom = rbox(0.32, 0.1, 0.24, 0.03, new THREE.MeshPhysicalMaterial({ color: C.tissue, roughness: 0.35, transmission: 0.25, thickness: 0.1, clearcoat: 0.6 }));
  phantom.position.y = 0.05;
  const metal = mat(0xc9ccd0, { metalness: 0.95, roughness: 0.28 });
  const horn = cyl(0.03, 0.09, 0.12, metal, 4);
  horn.rotation.y = Math.PI / 4; horn.position.y = 0.2;
  const guide = rbox(0.06, 0.08, 0.04, 0.004, metal);
  guide.position.y = 0.3;
  const sma = cyl(0.008, 0.008, 0.03, mat(C.brass, { metalness: 0.9, roughness: 0.3 }), 12);
  sma.position.set(0, 0.35, 0);
  const post = cyl(0.008, 0.008, 0.38, mat(0x2a2d2b, { metalness: 0.6, roughness: 0.35 }), 12);
  post.position.set(0.16, 0.19, -0.05);
  const arm = mesh(new THREE.BoxGeometry(0.17, 0.014, 0.014), mat(0x2a2d2b, { metalness: 0.6, roughness: 0.35 }), 0.08, 0.3, -0.05);
  const base = rbox(0.12, 0.016, 0.12, 0.004, enamel(C.enamel));
  base.position.set(0.16, 0.008, -0.05);
  const coax = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.36, 0), new THREE.Vector3(0.05, 0.45, -0.05), new THREE.Vector3(0.25, 0.2, -0.2), new THREE.Vector3(0.3, 0.01, -0.3)]), 40, 0.005, 8), mat(0x6b4a2a, { roughness: 0.5 }));
  g.add(phantom, horn, guide, sma, post, arm, base, coax);
  g.position.set(1.72, 0, 0.12);
  g.rotation.y = -0.35;
  hotspot(g, "microwave", "Horn antenna · microwave compression");
}

// Notebook -> method
{
  const g = new THREE.Group();
  const cloth = canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#1d2b45"; ctx.fillRect(0, 0, w, h);
    for (let n = 0; n < 3000; n++) { ctx.fillStyle = `rgba(255,255,255,${rand() * 0.05})`; ctx.fillRect(rand() * w, rand() * h, 3, 1); }
  });
  const cover = rbox(0.52, 0.016, 0.36, 0.006, mat(0xffffff, { map: cloth, bumpMap: dataTex(cloth), bumpScale: 0.5, roughness: 0.8 }));
  cover.position.y = 0.008;
  const pageTex = canvasTex(1024, 720, (ctx, w, h) => {
    ctx.fillStyle = "#f5f7f1"; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "rgba(0,0,0,0.06)"; ctx.fillRect(w / 2 - 14, 0, 28, h);
    ctx.strokeStyle = "rgba(90,120,170,0.3)"; ctx.lineWidth = 2;
    for (let y = 130; y < h; y += 46) { ctx.beginPath(); ctx.moveTo(28, y); ctx.lineTo(w - 28, y); ctx.stroke(); }
    ctx.fillStyle = "#14213a"; ctx.font = '500 52px "STIX Two Text", serif'; ctx.fillText("Method", 50, 96);
    ctx.font = `500 34px ${FONT}`;
    ["1  a limitation, in numbers", "2  a criterion that kills", "3  cheapest test first", "4  write it up either way"].forEach((s, i) => ctx.fillText(s, 50, 168 + i * 46));
    ctx.strokeStyle = "#14213a"; ctx.lineWidth = 3; ctx.beginPath();
    for (let x = 0; x < 400; x++) {
      const u = (x % 200) / 200, y = Math.exp(-(((u - 0.5) / 0.03) ** 2)) * 70 - Math.exp(-(((u - 0.55) / 0.02) ** 2)) * 18;
      ctx.lineTo(w / 2 + 60 + x, 380 - y);
    }
    ctx.stroke();
    ctx.setLineDash([10, 8]); ctx.beginPath(); ctx.moveTo(w / 2 + 60, 330); ctx.lineTo(w - 50, 330); ctx.stroke(); ctx.setLineDash([]);
    ctx.font = `500 26px ${FONT}`; ctx.fillText("pass line", w - 160, 318);
  });
  const pages = plane(0.5, 0.34, pageTex);
  pages.rotation.x = -Math.PI / 2; pages.position.y = 0.0175;
  const band = mesh(new THREE.BoxGeometry(0.008, 0.019, 0.362), mat(0x1c1f1d), 0.2, 0.009, 0);
  const pencil = cyl(0.006, 0.006, 0.28, mat(C.amber, { roughness: 0.5 }), 6);
  pencil.rotation.set(Math.PI / 2, 0, 0.9); pencil.position.set(0.18, 0.024, 0.02);
  const tip = mesh(new THREE.ConeGeometry(0.006, 0.02, 6), mat(0xe0c9a0), 0, 0, 0);
  tip.rotation.set(Math.PI / 2, 0, 0.9);
  tip.position.set(0.18 - Math.sin(0.9) * 0.15, 0.024, 0.02 + Math.cos(0.9) * 0.15);
  g.add(cover, pages, band, pencil, tip);
  g.position.set(-1.62, 0, 0.1);
  g.rotation.y = 0.18;
  hotspot(g, "method", "Notebook · method");
}

// Letters -> contact
{
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const env = canvasTex(256, 160, (ctx, w, h) => {
      ctx.fillStyle = i === 2 ? "#f5f7f1" : "#e4e6dd"; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "rgba(0,0,0,0.12)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(w / 2, h * 0.55); ctx.lineTo(w, 0); ctx.stroke();
      if (i === 2) { ctx.fillStyle = "#c3ccc0"; for (let k = 0; k < 3; k++) ctx.fillRect(70, 100 + k * 14, 120 - k * 20, 5); ctx.fillStyle = "#2c3b5a"; ctx.fillRect(w - 52, 14, 36, 44); }
    });
    const e = rbox(0.24, 0.006, 0.15, 0.002, mat(0xffffff, { map: env, roughness: 0.95 }));
    e.position.set(i * 0.012, 0.004 + i * 0.007, -i * 0.01);
    e.rotation.y = (i - 1) * 0.18;
    g.add(e);
  }
  const seal = cyl(0.022, 0.022, 0.006, mat(0xe9c646, { roughness: 0.4 }), 20);
  seal.position.set(0.024, 0.027, -0.02);
  g.add(seal);
  g.position.set(-1.12, 0, 0.45);
  g.rotation.y = 0.3;
  hotspot(g, "contact", "Letters · contact");
}

// Desk lamp, a wash bottle and a beaker (decoration)
{
  const lampMat = enamel(0x3d5a4a, { roughness: 0.35 });
  const base = cyl(0.09, 0.1, 0.03, lampMat);
  base.position.set(-2.05, 0.015, -0.55);
  const joint = mat(C.brass, { metalness: 0.9, roughness: 0.3 });
  const arm1 = cyl(0.009, 0.009, 0.55, mat(0x2a2d2b, { metalness: 0.6, roughness: 0.35 }), 12);
  arm1.position.set(-2.05, 0.29, -0.55);
  const k1 = mesh(new THREE.SphereGeometry(0.016, 16, 12), joint, -2.05, 0.57, -0.55);
  const arm2 = cyl(0.009, 0.009, 0.42, mat(0x2a2d2b, { metalness: 0.6, roughness: 0.35 }), 12);
  arm2.rotation.z = -1.1; arm2.position.set(-1.87, 0.65, -0.55);
  const shade = mesh(new THREE.CylinderGeometry(0.03, 0.11, 0.13, 40, 1, true), new THREE.MeshStandardMaterial({ color: 0x3d5a4a, map: hammer, bumpMap: hammerBump, bumpScale: 0.6, roughness: 0.35, metalness: 0.15, side: THREE.DoubleSide }));
  shade.rotation.z = -0.5; shade.position.set(-1.68, 0.68, -0.52);
  const bulb = mesh(new THREE.SphereGeometry(0.03, 16, 12), mat(0xfff4dc, { emissive: 0xffe2b0, emissiveIntensity: 2 }), -1.65, 0.64, -0.5);
  scene.add(base, arm1, k1, arm2, shade, bulb);
  const lamp = new THREE.SpotLight(0xffd9a0, 4, 2.6, 0.62, 0.75, 1.5);
  lamp.position.set(-1.66, 0.64, -0.5);
  lamp.target.position.set(-1.55, 0, 0.05);
  scene.add(lamp, lamp.target);
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, roughness: 0.03, clearcoat: 1 });
  const beaker = cyl(0.06, 0.06, 0.16, glassMat);
  beaker.position.set(-0.95, 0.08, -0.45); beaker.castShadow = false;
  const water = cyl(0.055, 0.055, 0.08, mat(0x9fc7d6, { transparent: true, opacity: 0.6, roughness: 0.1 }));
  water.position.set(-0.95, 0.042, -0.45);
  const grad = canvasTex(64, 256, (ctx, w, h) => { ctx.clearRect(0, 0, w, h); ctx.fillStyle = "#f5f7f1"; for (let i = 0; i < 8; i++) ctx.fillRect(0, 40 + i * 24, i % 2 ? 14 : 26, 3); });
  const marks = plane(0.02, 0.12, grad, { transparent: true, roughness: 0.5 });
  marks.position.set(-0.95, 0.09, -0.389);
  scene.add(beaker, water, marks);
}

// ---------- monitor trace ----------
const FS = 250, HR = 52, RR = 60 / HR;
function ecg(t) {
  const u = (t % RR) - 0.25, j = 0.08, dur = 0.36 * Math.sqrt(RR);
  let x = 0.12 * Math.exp(-(((u + 0.16) / 0.025) ** 2)) - 0.1 * Math.exp(-((u / 0.008) ** 2))
    + 1.2 * Math.exp(-(((u - 0.03) / 0.01) ** 2)) - 0.25 * Math.exp(-(((u - 0.06) / 0.01) ** 2))
    + 0.3 * Math.exp(-(((u - j - 0.6 * dur) / (0.12 * dur)) ** 2));
  x += 0.2 * Math.min(1, Math.max(0, (u - j) / 0.02)) * Math.min(1, Math.max(0, (j + dur - u) / (0.35 * dur)));
  return x;
}
const SPAN = 4, trace = new Float32Array(SPAN * FS);
let head = 0, t0 = performance.now();
function drawMonitor(now) {
  const { ctx, cv } = monTex.userData, w = cv.width, h = cv.height;
  const n = Math.floor((now - t0) / 1000 * FS);
  for (let k = 0; k < n; k++) { trace[head % trace.length] = ecg(head / FS); head++; }
  t0 += n * 1000 / FS;
  ctx.fillStyle = "#0f1626"; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#ff6f7d"; ctx.font = '500 22px "Barlow Semi Condensed", sans-serif';
  ctx.fillText("II  25 mm/s", 18, 34);
  ctx.textAlign = "right"; ctx.font = '600 64px "Barlow Semi Condensed", sans-serif'; ctx.fillText(String(HR), w - 20, 74);
  ctx.font = '500 20px "Barlow Semi Condensed", sans-serif'; ctx.fillText("ST +0.20 mV", w - 20, 106); ctx.textAlign = "left";
  const N = trace.length, cur = head % N, X = i => 10 + i / N * (w - 20), Y = v => h * 0.72 - v * h * 0.36;
  ctx.strokeStyle = "#ff6f7d"; ctx.lineWidth = 3; ctx.beginPath();
  for (let i = 0; i < N; i++) {
    if (i === cur) { ctx.stroke(); ctx.beginPath(); continue; }
    if (i > cur && i < cur + 18) continue;
    const v = Y(trace[i]);
    (i === 0 || i === cur + 18) ? ctx.moveTo(X(i), v) : ctx.lineTo(X(i), v);
  }
  ctx.stroke();
  monTex.needsUpdate = true;
}

// ---------- render on demand ----------
let raf = 0, visible = true;
function invalidate() { if (!raf) raf = requestAnimationFrame(render); }
const pointer = new THREE.Vector2(), aim = new THREE.Vector2(), aimNow = new THREE.Vector2();
// Camera move toward a clicked object: k goes 0 -> 1 on open and back to 0 on close.
const move = { k: 0, target: 0, to: new THREE.Vector3(), look: new THREE.Vector3(), last: 0, arrive: null };
const MOVE_MS = 650;

function render(now) {
  raf = 0;
  if (root.dataset.view !== "lab") return;
  aimNow.lerp(aim, 0.12);
  if (move.k !== move.target) {
    const step = (now - (move.last || now)) / MOVE_MS;
    move.k = move.target > move.k ? Math.min(move.target, move.k + step) : Math.max(move.target, move.k - step);
    if (move.k === move.target && move.arrive) { const f = move.arrive; move.arrive = null; f(); }
  }
  move.last = now;
  const e = move.k < 0.5 ? 2 * move.k * move.k : 1 - ((-2 * move.k + 2) ** 2) / 2;
  const pos = camHome.clone().add(new THREE.Vector3(aimNow.x * 0.14, aimNow.y * 0.06, 0)).lerp(move.to, e);
  camera.position.copy(pos);
  camera.lookAt(LOOK.clone().lerp(move.look, e));
  renderer.render(scene, camera);
  placeTags();
  if (move.k !== move.target || aimNow.distanceTo(aim) > 0.002) invalidate();
  else move.last = 0;
}

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  if (w > 760) camera.setViewOffset(w, h, -Math.min(0.12 * w, 220), 0.04 * h, w, h);
  else camera.clearViewOffset();
  const k = w > 760 ? 1.25 * Math.max(1, 1.75 / camera.aspect) : Math.min(3, Math.max(1, 2.1 / camera.aspect));
  camHome.copy(LOOK).add(BASE.clone().sub(LOOK).multiplyScalar(k));
  camera.updateProjectionMatrix();
  invalidate();
}
new ResizeObserver(resize).observe(stage);

new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(stage);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
function tick() {
  if (visible && !document.hidden && root.dataset.view === "lab" && !reader.open) { drawMonitor(performance.now()); invalidate(); }
}
drawMonitor(performance.now() + 4000);
setInterval(tick, reduced ? 1000 : 50);

// ---------- picking ----------
const ray = new THREE.Raycaster();
let hovered = null;
function pick(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  pointer.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(pointer, camera);
  const hit = ray.intersectObjects(hotspots, true)[0];
  let o = hit && hit.object;
  while (o && !o.userData.key) o = o.parent;
  return o || null;
}
function highlight(g, on) {
  g.traverse(o => { if (o.isMesh) o.material.emissive.setHex(on ? 0x2e2a0c : o.userData.base); });
}
const tags = [...tagBox.querySelectorAll(".tag")];
function hover(g) {
  if (g === hovered) return;
  if (hovered) highlight(hovered, false);
  hovered = g;
  if (g) { highlight(g, true); printResult(g.userData.key); }
  tags.forEach(t => t.classList.toggle("hot", !!g && t.dataset.key === g.userData.key));
  renderer.domElement.style.cursor = g ? "pointer" : "";
  invalidate();
}
renderer.domElement.addEventListener("pointermove", (ev) => {
  const r = renderer.domElement.getBoundingClientRect();
  aim.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  if (reduced) aim.set(0, 0);
  hover(move.target ? null : pick(ev));
  invalidate();
});
renderer.domElement.addEventListener("pointerleave", () => { aim.set(0, 0); hover(null); });
renderer.domElement.addEventListener("click", (ev) => { const g = pick(ev); if (g) openFrom(g); });

// ---------- calibration tags ----------
// Each tag is a real button pinned above its instrument; it follows the camera every frame.
const anchors = new Map();
for (const t of tags) {
  const g = hotspots.find(h => h.userData.key === t.dataset.key && !h.userData.tube);
  if (!g) { t.hidden = true; continue; }
  const box = new THREE.Box3().setFromObject(g);
  anchors.set(t, { g, p: new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y + 0.03, (box.min.z + box.max.z) / 2) });
  t.addEventListener("pointerenter", () => hover(g));
  t.addEventListener("focus", () => hover(g));
  t.addEventListener("pointerleave", () => hover(null));
  t.addEventListener("blur", () => hover(null));
  t.addEventListener("click", () => openFrom(g));
}
const v3 = new THREE.Vector3();
function placeTags() {
  const w = stage.clientWidth, h = stage.clientHeight;
  tagBox.classList.toggle("moving", move.k > 0.02);
  const placed = [];
  const list = [...anchors].map(([t, a]) => {
    v3.copy(a.p).project(camera);
    return { t, x: (v3.x + 1) / 2 * w, y: (1 - v3.y) / 2 * h, off: v3.z > 1 || Math.abs(v3.x) > 1.05 || Math.abs(v3.y) > 1.05 };
  }).sort((p, q) => q.y - p.y);
  for (const p of list) {
    const tw = p.t.offsetWidth, th = p.t.offsetHeight;
    if (!tw) continue;
    const half = tw / 2 + 4;
    let x = Math.min(w - half, Math.max(half, p.x)), y = p.y - 6;
    for (let n = 0; n < 6; n++) {
      const hit = placed.find(r => Math.abs(r.x - x) < (r.w + tw) / 2 + 4 && Math.abs(r.y - y) < (r.h + th) / 2 + 2);
      if (!hit) break;
      y = hit.y - hit.h / 2 - th / 2 - 4;
    }
    placed.push({ x, y, w: tw, h: th });
    p.t.style.visibility = p.off ? "hidden" : "";
    p.t.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
  }
}

// ---------- chart recorder ----------
// A pen on a strip of ECG paper. Hovering an instrument drives the pen toward its measured value,
// scaled so that the dashed line is the pass criterion. Red marks only the shortfall.
const rec = document.getElementById("recorder"), rctx = rec.getContext("2d");
const recLabel = document.getElementById("recorder-label");
const pen = { x: 0, v: 0, target: 0, gap: false };
let hist = new Float32Array(600), recRaf = 0;
function recSize() {
  const dpr = Math.min(devicePixelRatio, 2), w = Math.round(rec.clientWidth * dpr), h = Math.round(rec.clientHeight * dpr);
  if (!w || !h || (w === rec.width && h === rec.height)) return;
  rec.width = w; rec.height = h;
  hist = new Float32Array(Math.ceil(w / (2 * dpr))).fill(pen.x);
  drawRecorder();
}
function drawRecorder() {
  const w = rec.width, h = rec.height, dpr = Math.min(devicePixelRatio, 2), ctx = rctx;
  ctx.fillStyle = "#fbfcf8"; ctx.fillRect(0, 0, w, h);
  const s = 8 * dpr;
  for (let i = 0, x = 0; x <= w; i++, x += s) {
    ctx.fillStyle = i % 5 ? "#f4dcd6" : "#e9b9ae"; ctx.fillRect(Math.round(x), 0, i % 5 ? 1 : Math.max(1, dpr), h);
  }
  for (let i = 0, y = h; y >= 0; i++, y -= s) {
    ctx.fillStyle = i % 5 ? "#f4dcd6" : "#e9b9ae"; ctx.fillRect(0, Math.round(y), w, i % 5 ? 1 : Math.max(1, dpr));
  }
  const top = 40 * dpr, base = h - 12 * dpr, Y = v => base - v * (base - top);
  // pass line
  ctx.strokeStyle = "#14213a"; ctx.lineWidth = dpr; ctx.setLineDash([6 * dpr, 4 * dpr]);
  ctx.beginPath(); ctx.moveTo(0, Y(1)); ctx.lineTo(w, Y(1)); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = "#14213a"; ctx.font = `500 ${12 * dpr}px "Barlow Semi Condensed", sans-serif`;
  ctx.textAlign = "right"; ctx.fillText("PASS LINE", w - 10 * dpr, Y(1) - 5 * dpr); ctx.textAlign = "left";
  // trace, newest sample at the pen
  const penX = w * 0.82, step = 2 * dpr, n = hist.length;
  ctx.strokeStyle = "#14213a"; ctx.lineWidth = 1.6 * dpr; ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = penX - (n - 1 - i) * step;
    if (x < -step) continue;
    const y = Y(hist[i]);
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.stroke();
  // shortfall between the pen and the pass line
  if (pen.gap && pen.x < 1) {
    ctx.fillStyle = "#b8322b"; ctx.fillRect(penX - dpr, Y(1), 2 * dpr, Y(pen.x) - Y(1));
  }
  ctx.fillStyle = "#14213a"; ctx.beginPath(); ctx.arc(penX, Y(pen.x), 3.5 * dpr, 0, 7); ctx.fill();
}
function recStep() {
  recRaf = 0;
  pen.v = pen.v * 0.8 + (pen.target - pen.x) * 0.09;
  pen.x += pen.v;
  hist.copyWithin(0, 1); hist[hist.length - 1] = pen.x;
  drawRecorder();
  if (Math.abs(pen.v) > 1e-4 || Math.abs(pen.target - pen.x) > 1e-3) recRaf = requestAnimationFrame(recStep);
}
const esc = s => String(s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const PLACES = { method: "Notebook: how each test is chosen", contact: "Letters: write to me", register: "File box: the full test register" };
function printResult(key) {
  const r = DATA.REPORTS[key];
  let level = 0, html;
  if (r && r.kill) {
    level = Math.min(1.12, r.kill.got / r.kill.need);
    html = `<b>${r.no}</b> ${esc(r.title)} · measured ${esc(r.meas)}, ${esc(r.measSub)} · <span class="${r.stamp[0] === "fail" ? "f" : ""}">${r.stamp[1]}</span>`;
  } else if (r) {
    html = `<b>${r.no}</b> ${esc(r.title)} · ${r.stamp[1]}`;
  } else html = PLACES[key] || "";
  recLabel.innerHTML = html;
  pen.target = level; pen.gap = !!(r && r.kill);
  if (reduced) { pen.x = level; pen.v = 0; hist.fill(level); drawRecorder(); }
  else if (!recRaf) recRaf = requestAnimationFrame(recStep);
}
new ResizeObserver(recSize).observe(rec);
// Touch screens have no hover: the recorder prints each result in turn while it is on screen.
if (matchMedia("(hover: none)").matches) {
  recLabel.textContent = "Tap a tag to open its report.";
  const cycle = Object.keys(DATA.REPORTS).filter(k => !DATA.REPORTS[k].hidden);
  let ci = 0, recVisible = false;
  new IntersectionObserver(([e]) => { recVisible = e.isIntersecting; }).observe(rec);
  setInterval(() => {
    if (!recVisible || document.hidden || reader.open || root.dataset.view !== "lab") return;
    printResult(cycle[ci++ % cycle.length]);
  }, reduced ? 6000 : 3200);
}

// ---------- opening a report ----------
const SECTIONS = new Set(["method", "contact", "register"]);
function openFrom(g) {
  const { key } = g.userData;
  hover(null);
  if (SECTIONS.has(key)) { document.getElementById(key).scrollIntoView({ behavior: reduced ? "auto" : "smooth" }); return; }
  if (!DATA.REPORTS[key] || !window.openReport) return;
  const box = new THREE.Box3().setFromObject(g), c = box.getCenter(new THREE.Vector3());
  move.to.copy(camHome).lerp(c.clone().add(new THREE.Vector3(0, 0.25, 0.9)), 0.55);
  move.look.copy(LOOK).lerp(c, 0.6);
  const go = () => window.openReport(key);
  if (reduced) { move.k = move.target = 1; go(); invalidate(); return; }
  move.target = 1; move.arrive = go;
  invalidate();
}
reader.addEventListener("close", () => { move.target = 0; move.arrive = null; invalidate(); });

resize();
wrap.classList.add("ready");
invalidate();
