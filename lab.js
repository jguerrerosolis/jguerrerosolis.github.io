// The lab: a bench built from code with three.js. No model files.
// Every instrument on the bench carries a calibration tag; click one to open its test report.
// The scene renders only when something changes (the monitor trace, the camera, a hover).
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const root = document.documentElement;
const wrap = document.getElementById("lab");
const stage = document.getElementById("lab-stage");
const reader = document.getElementById("reader");
const tagBox = document.getElementById("lab-tags");
const DATA = window.LAB_DATA || { KILLS: [], REPORTS: {} };

// Canvas labels need the web fonts loaded first (wait at most 2 s).
if (document.fonts) {
  await Promise.race([
    Promise.all(['500 20px "Barlow Semi Condensed"', '600 20px "Barlow Semi Condensed"'].map(f => document.fonts.load(f))),
    new Promise(r => setTimeout(r, 2000)),
  ]).catch(() => {});
}

// Enamel room, epoxy bench, grey instrument casings. Red only where something fell short.
const C = {
  paper: 0xf5f7f1, paper2: 0x3a4842, ink: 0x14213a, ink2: 0x2a2f2c, accent: 0xb8322b,
  amber: 0xb08a2a, cream: 0xc9cec6, steel: 0x9aa3a0, kraft: 0xa89a7c, tissue: 0xd99b8f, epoxy: 0x1e2320,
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
renderer.toneMappingExposure = 1.05;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2f3b35);
const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 40);
const LOOK = new THREE.Vector3(0.1, 0.55, -0.3);
const BASE = new THREE.Vector3(0.1, 1.5, 3.4);
const camHome = BASE.clone();

// ---------- lights ----------
scene.add(new THREE.HemisphereLight(0xf2f6f0, 0x2a302c, 1.25));
const sun = new THREE.DirectionalLight(0xfffaf0, 2.1);
sun.position.set(-2.5, 4.2, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 2.5, bottom: -1.5, near: 0.5, far: 12 });
sun.shadow.bias = -0.0004;
sun.shadow.radius = 4;
scene.add(sun);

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

function canvasTex(w, h, draw) {
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d");
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.userData = { cv, ctx };
  return t;
}
function plane(w, h, tex, o = {}) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, ...o }));
  m.receiveShadow = true;
  return m;
}
function label(text, w, h, { bg = "#e9c646", fg = "#1a1a12", size = 0.62, font = "500" } = {}) {
  const px = 512, py = Math.round(512 * h / w);
  const t = canvasTex(px, py, (ctx) => {
    ctx.fillStyle = bg; ctx.fillRect(0, 0, px, py);
    ctx.fillStyle = fg;
    ctx.font = `${font} ${Math.round(py * size)}px "Barlow Semi Condensed", sans-serif`;
    ctx.textBaseline = "middle"; ctx.textAlign = "center";
    ctx.fillText(text, px / 2, py / 2 + 2);
  });
  return plane(w, h, t);
}

// ---------- room ----------
const wall = mesh(new THREE.PlaneGeometry(14, 7), mat(0x34423b, { roughness: 0.9 }), 0, 1.6, -1.05);
wall.castShadow = false;
scene.add(wall);
// a tiled splashback strip behind the bench
scene.add(mesh(new THREE.BoxGeometry(4.7, 0.5, 0.01), mat(0x3e4c45, { roughness: 0.5 }), 0, 0.25, -1.04));

const top = rbox(4.7, 0.07, 1.75, 0.02, mat(C.epoxy, { roughness: 0.55 }));
top.position.set(0, -0.035, -0.2);
scene.add(top);
const cabinet = mesh(new THREE.BoxGeometry(4.5, 0.95, 1.55), mat(C.paper2, { roughness: 0.8 }), 0, -0.55, -0.25);
scene.add(cabinet);
for (const x of [-1.5, 0, 1.5]) {
  scene.add(mesh(new THREE.BoxGeometry(1.42, 0.003, 0.003), mat(C.ink2), x, -0.25, 0.505));
  scene.add(mesh(new THREE.BoxGeometry(0.22, 0.025, 0.02), mat(C.steel, { metalness: 0.6, roughness: 0.35 }), x, -0.33, 0.52));
}
const floor = mesh(new THREE.PlaneGeometry(14, 8), mat(0x232a26, { roughness: 1 }), 0, -1.03, 0);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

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
  const body = rbox(0.92, 0.62, 0.3, 0.04, mat(C.cream));
  body.position.y = 0.43;
  const bezel = rbox(0.84, 0.5, 0.02, 0.015, mat(C.ink));
  bezel.position.set(-0.0, 0.45, 0.15);
  const scr = plane(0.78, 0.44, monTex, { emissive: 0xffffff, emissiveMap: monTex, emissiveIntensity: 0.9, roughness: 0.3 });
  scr.position.set(0, 0.45, 0.162);
  const stand = cyl(0.05, 0.07, 0.12, mat(C.ink2));
  stand.position.y = 0.06;
  const foot = rbox(0.4, 0.03, 0.26, 0.012, mat(C.ink2));
  foot.position.y = 0.015;
  const tag = label("ST · LEAD V3", 0.3, 0.035, {});
  tag.position.set(-0.26, 0.715, 0.152);
  const led = mesh(new THREE.SphereGeometry(0.009, 12, 8), mat(C.accent, { emissive: C.accent, emissiveIntensity: 1.5 }), 0.4, 0.71, 0.152);
  g.add(body, bezel, scr, stand, foot, tag, led);
  g.position.set(-0.35, 0, -0.55);
  hotspot(g, "st", "Patient monitor · ST fidelity");
}

// Signal generator -> impulse test
{
  const g = new THREE.Group();
  g.add(at(rbox(0.5, 0.2, 0.36, 0.025, mat(C.cream)), 0, 0.1, 0));
  const lcdTex = canvasTex(256, 96, (ctx, w, h) => {
    ctx.fillStyle = "#1b2a24"; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#9ff0b8"; ctx.font = '500 44px "Barlow Semi Condensed", sans-serif';
    ctx.textBaseline = "middle"; ctx.fillText("0.050 Hz", 18, h / 2 + 2);
  });
  const lcd = plane(0.2, 0.075, lcdTex, { emissive: 0xffffff, emissiveMap: lcdTex, emissiveIntensity: 0.7 });
  lcd.position.set(-0.11, 0.12, 0.181);
  const knob = cyl(0.045, 0.05, 0.035, mat(C.ink));
  knob.rotation.x = Math.PI / 2; knob.position.set(0.12, 0.11, 0.195);
  const ring = mesh(new THREE.TorusGeometry(0.05, 0.005, 8, 40), mat(C.ink), 0.12, 0.11, 0.182);
  const bnc = cyl(0.012, 0.012, 0.03, mat(C.steel, { metalness: 0.8, roughness: 0.3 }), 16);
  bnc.rotation.x = Math.PI / 2; bnc.position.set(-0.19, 0.045, 0.19);
  const tag = label("IMPULSE 3 mV · 100 ms", 0.28, 0.03, {});
  tag.position.set(-0.08, 0.042, 0.181);
  g.add(lcd, knob, ring, bnc, tag);
  g.position.set(0.88, 0, -0.5);
  g.rotation.y = -0.18;
  hotspot(g, "impulse", "Signal generator · impulse test");
  // cable from generator to monitor
  const pts = [new THREE.Vector3(0.7, 0.045, -0.3), new THREE.Vector3(0.62, 0.01, -0.2), new THREE.Vector3(0.2, 0.01, -0.3), new THREE.Vector3(0.05, 0.2, -0.62)];
  scene.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.007, 8), mat(C.ink)));
}

// Oscilloscope -> overload recovery
{
  const g = new THREE.Group();
  g.add(at(rbox(0.62, 0.4, 0.42, 0.03, mat(0xb9beb6)), 0, 0.2, 0));
  const scopeTex = canvasTex(320, 240, (ctx, w, h) => {
    ctx.fillStyle = "#0e1a17"; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(160,220,190,0.18)"; ctx.lineWidth = 1;
    for (let i = 1; i < 10; i++) { ctx.beginPath(); ctx.moveTo(i * w / 10, 0); ctx.lineTo(i * w / 10, h); ctx.stroke(); }
    for (let i = 1; i < 8; i++) { ctx.beginPath(); ctx.moveTo(0, i * h / 8); ctx.lineTo(w, i * h / 8); ctx.stroke(); }
    ctx.strokeStyle = "#8ff5c0"; ctx.lineWidth = 3; ctx.beginPath();
    for (let x = 0; x <= w; x++) {
      const s = x / w * 3, tau = 0.33, y = (1 + 2.2 * s / tau) * Math.exp(-s / tau);
      ctx.lineTo(x, h * 0.88 - y * h * 0.36);
    }
    ctx.stroke();
  });
  const scr = plane(0.3, 0.225, scopeTex, { emissive: 0xffffff, emissiveMap: scopeTex, emissiveIntensity: 0.8 });
  scr.position.set(-0.1, 0.23, 0.211);
  for (let i = 0; i < 4; i++) {
    const k = cyl(0.022, 0.024, 0.025, mat(C.ink));
    k.rotation.x = Math.PI / 2; k.position.set(0.16 + (i % 2) * 0.08, 0.3 - Math.floor(i / 2) * 0.1, 0.22);
    g.add(k);
  }
  const tag = label("RECOVERY · 3.3 V", 0.24, 0.03, {});
  tag.position.set(-0.1, 0.075, 0.211);
  g.add(scr, tag);
  g.position.set(-1.5, 0, -0.55);
  g.rotation.y = 0.2;
  hotspot(g, "overload", "Oscilloscope · overload recovery");
}

// Project file box -> catalogue
{
  const g = new THREE.Group();
  g.add(at(rbox(0.46, 0.3, 0.34, 0.012, mat(C.kraft, { roughness: 0.9 })), 0, 0.15, 0));
  for (let i = 0; i < 5; i++) {
    const s = mesh(new THREE.BoxGeometry(0.4, 0.004, 0.3), mat(i % 2 ? C.paper : 0xf4dcd6), 0, 0.31 + i * 0.012, (i - 2) * 0.012);
    s.rotation.set(-1.25, 0, (i - 2) * 0.04);
    s.position.set((i - 2) * 0.01, 0.34, -0.06 + i * 0.035);
    g.add(s);
  }
  const tag = label("TEST REGISTER", 0.3, 0.06, { size: 0.5, font: "600" });
  tag.position.set(0, 0.16, 0.171);
  g.add(tag);
  g.position.set(1.75, 0, -0.55);
  g.rotation.y = -0.25;
  hotspot(g, "register", "File box · the test register");
}

// Test tube rack -> the kill tests, one tube per idea
{
  const g = new THREE.Group();
  const n = Math.max(DATA.KILLS.length, 10), dx = 0.085, w = n * dx + 0.06;
  const wood = mat(0xc9cec6, { roughness: 0.5 });
  g.add(at(rbox(w, 0.025, 0.15, 0.008, wood), 0, 0.0125, 0));
  g.add(at(rbox(w, 0.02, 0.15, 0.008, wood), 0, 0.15, 0));
  for (const s of [-1, 1]) g.add(at(rbox(0.02, 0.15, 0.15, 0.006, wood), s * (w / 2 - 0.01), 0.08, 0));
  g.position.set(0.1, 0, 0.14);
  hotspot(g, "kill-tests", "Tube rack · ten kill tests");
  for (let i = 0; i < n; i++) {
    const k = DATA.KILLS[i] || {};
    const t = new THREE.Group();
    const glass = cyl(0.026, 0.026, 0.27, new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.28, roughness: 0.08 }), 24);
    glass.position.y = 0.155; glass.castShadow = false;
    const frac = k.need ? Math.max(0.08, Math.min(1, k.got / k.need)) : 0.5;
    const hl = 0.2 * frac;
    const liquid = cyl(0.022, 0.022, hl, mat(k.inconclusive ? C.amber : C.accent, { roughness: 0.3 }), 20);
    liquid.position.y = 0.035 + hl / 2;
    const line = mesh(new THREE.TorusGeometry(0.027, 0.0025, 6, 28), mat(C.ink), 0, 0.235, 0);
    line.rotation.x = Math.PI / 2;
    const cap = cyl(0.029, 0.029, 0.02, mat(C.ink2), 20);
    cap.position.y = 0.3;
    t.add(glass, liquid, line, cap);
    t.position.set(0.1 + (i - (n - 1) / 2) * dx, 0, 0.14);
    if (k.id) hotspot(t, k.id, k.name, { tube: true });
  }
}

// Bandage roll with a strip unrolled -> bandage kill test
{
  const g = new THREE.Group();
  const fabric = mat(0xe8e2d2, { roughness: 1 });
  const roll = cyl(0.075, 0.075, 0.1, fabric, 40);
  roll.rotation.z = Math.PI / 2; roll.position.y = 0.075;
  const core = cyl(0.025, 0.025, 0.102, mat(0xcbb796), 24);
  core.rotation.z = Math.PI / 2; core.position.y = 0.075;
  const strip = mesh(new THREE.BoxGeometry(0.1, 0.003, 0.32), fabric, 0, 0.0015, 0.16);
  const stripe = mesh(new THREE.BoxGeometry(0.1, 0.004, 0.012), mat(C.ink), 0, 0.002, 0.26);
  g.add(roll, core, strip, stripe);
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
    pts.push(new THREE.Vector3(Math.cos(a) * r, 0.008, Math.sin(a) * r));
  }
  for (let i = 1; i <= 12; i++) pts.push(new THREE.Vector3(pts[pts.length - 1].x + 0.02, 0.008, pts[pts.length - 1].z + 0.006));
  const curve = new THREE.CatmullRomCurve3(pts);
  g.add(mesh(new THREE.TubeGeometry(curve, 400, 0.007, 10), mat(0xf1ece2, { roughness: 0.4 })));
  for (const u of [0.95, 0.965, 0.98, 0.995]) {
    const p = curve.getPointAt(u), d = curve.getTangentAt(u);
    const ring = mesh(new THREE.TorusGeometry(0.0075, 0.0025, 8, 20), mat(C.steel, { metalness: 0.9, roughness: 0.25 }), p.x, p.y, p.z);
    ring.lookAt(p.clone().add(d));
    g.add(ring);
  }
  g.position.set(-0.78, 0, 0.05);
  hotspot(g, "catheter", "Catheter · laterolog rings");
}

// Horn antenna over a tissue phantom -> microwave sensing
{
  const g = new THREE.Group();
  const phantom = rbox(0.32, 0.1, 0.24, 0.03, mat(C.tissue, { roughness: 0.5, transparent: true, opacity: 0.92 }));
  phantom.position.y = 0.05;
  const metal = mat(0xb9bec8, { metalness: 0.85, roughness: 0.3 });
  const horn = cyl(0.03, 0.09, 0.12, metal, 4);
  horn.rotation.y = Math.PI / 4; horn.position.y = 0.2;
  const guide = rbox(0.06, 0.08, 0.04, 0.004, metal);
  guide.position.y = 0.3;
  const post = cyl(0.008, 0.008, 0.3, mat(C.ink2), 12);
  post.position.set(0.16, 0.15, -0.05);
  const arm = mesh(new THREE.BoxGeometry(0.16, 0.012, 0.012), mat(C.ink2), 0.08, 0.3, -0.05);
  g.add(phantom, horn, guide, post, arm);
  g.position.set(1.72, 0, 0.12);
  g.rotation.y = -0.35;
  hotspot(g, "microwave", "Horn antenna · microwave compression");
}

// Notebook -> about
{
  const g = new THREE.Group();
  const cover = rbox(0.52, 0.016, 0.36, 0.006, mat(C.ink, { roughness: 0.7 }));
  cover.position.y = 0.008;
  const pageTex = canvasTex(512, 360, (ctx, w, h) => {
    ctx.fillStyle = "#f5f7f1"; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(120,140,190,0.35)"; ctx.lineWidth = 1.5;
    for (let y = 70; y < h; y += 26) { ctx.beginPath(); ctx.moveTo(14, y); ctx.lineTo(w - 14, y); ctx.stroke(); }
    ctx.strokeStyle = "rgba(20,33,58,0.2)"; ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.stroke();
    ctx.fillStyle = "#14213a"; ctx.font = '600 32px "Barlow Semi Condensed", sans-serif';
    ctx.fillText("Notebook", 26, 48);
    ctx.font = '500 21px "Barlow Semi Condensed", sans-serif';
    ["1. a limitation, in numbers", "2. a criterion that kills", "3. cheapest test first", "4. write it up either way"]
      .forEach((s, i) => ctx.fillText(s, 26, 92 + i * 26));
    ctx.strokeStyle = "#14213a"; ctx.lineWidth = 2.5; ctx.beginPath();
    for (let x = 0; x < 200; x++) {
      const u = (x % 100) / 100, y = Math.exp(-(((u - 0.5) / 0.03) ** 2)) * 40 - Math.exp(-(((u - 0.55) / 0.02) ** 2)) * 10;
      ctx.lineTo(w / 2 + 30 + x, 200 - y);
    }
    ctx.stroke();
  });
  const pages = plane(0.5, 0.34, pageTex);
  pages.rotation.x = -Math.PI / 2; pages.position.y = 0.0175;
  const pencil = cyl(0.006, 0.006, 0.28, mat(C.amber), 6);
  pencil.rotation.set(Math.PI / 2, 0, 0.9); pencil.position.set(0.18, 0.024, 0.02);
  g.add(cover, pages, pencil);
  g.position.set(-1.62, 0, 0.1);
  g.rotation.y = 0.18;
  hotspot(g, "method", "Notebook · method");
}

// Letters -> contact
{
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const e = rbox(0.24, 0.006, 0.15, 0.002, mat(i === 2 ? 0xf5f7f1 : 0xdfe4dc, { roughness: 0.95 }));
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

// Desk lamp and a beaker (decoration)
{
  const lampMat = mat(C.ink, { roughness: 0.4 });
  const base = cyl(0.09, 0.1, 0.03, lampMat);
  base.position.set(-2.05, 0.015, -0.55);
  const arm1 = cyl(0.01, 0.01, 0.55, lampMat, 12);
  arm1.position.set(-2.05, 0.29, -0.55);
  const arm2 = cyl(0.01, 0.01, 0.42, lampMat, 12);
  arm2.rotation.z = -1.1; arm2.position.set(-1.87, 0.65, -0.55);
  const head = cyl(0.03, 0.1, 0.12, mat(C.cream, { roughness: 0.4, side: THREE.DoubleSide }), 32);
  head.rotation.z = -0.5; head.position.set(-1.68, 0.68, -0.52);
  scene.add(base, arm1, arm2, head);
  const lamp = new THREE.SpotLight(0xffe2b8, 3, 2.5, 0.6, 0.7, 1.6);
  lamp.position.set(-1.66, 0.64, -0.5);
  lamp.target.position.set(-1.55, 0, 0.05);
  scene.add(lamp, lamp.target);
  const beaker = cyl(0.06, 0.06, 0.16, new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, roughness: 0.05 }));
  beaker.position.set(-0.95, 0.08, -0.45); beaker.castShadow = false;
  const water = cyl(0.055, 0.055, 0.08, mat(0x9fc7d6, { transparent: true, opacity: 0.7 }));
  water.position.set(-0.95, 0.042, -0.45);
  scene.add(beaker, water);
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
