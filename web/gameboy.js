// Персональный 3D Game Boy Color: модель со страницы стрима Jev (миллиметры CGB-001),
// без эмулятора. Всё берётся из window.GAMEBOY: цвет корпуса, надписи, экран-дашборд,
// наклейки, картридж. Нужен контейнер <div id="gb"> и importmap на three@0.170.
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const CFG = window.GAMEBOY || {};
// wear 0..1: потёртость корпуса и печати; 0 — как с завода (лёгкий базовый шум)
const WEAR = Math.max(0, Math.min(1, Number(CFG.wear) || 0));
const host = document.getElementById("gb");

// ---------- цвета ----------
const PRESETS = {
  yellow: "#f7c600", red: "#d3262e", blue: "#2f5fd0", teal: "#12a39a", purple: "#6c3fa6",
  atomic: "#6a4bd1", black: "#2a2830", white: "#ecebe6",
};
// shell: "teal" | "#rrggbb" | "clear-teal" | "clear-#rrggbb" | "atomic" | {color, clear}
const SH = CFG.shell && typeof CFG.shell === "object" ? CFG.shell : { color: CFG.shell };
let shellName = String(SH.color || "yellow").toLowerCase();
let CLEAR = SH.clear === true;
if (shellName.startsWith("clear-")) { CLEAR = true; shellName = shellName.slice(6); }
if (shellName === "atomic" || shellName === "transparent") { CLEAR = true; shellName = "atomic"; }
const SHELL = PRESETS[shellName] || shellName;
const ACCENT = CFG.accent || "#e5322d";
const QS = new URLSearchParams(location.search);  // ?yaw=0.7&pitch=-0.2 — ракурс для скриншотов
const rgb = (hex) => { const h = hex.replace("#", ""); const f = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16)); };
const mix = (a, b, k, alpha = 1) => { const A = rgb(a), B = rgb(b);
  return `rgba(${A.map((v, i) => Math.round(v + (B[i] - v) * k)).join(",")},${alpha})`; };
const lum = (hex) => { const [r, g, b] = rgb(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
const DARK_SHELL = lum(SHELL) < 0.4;
const SEAM = mix(SHELL, "#000000", 0.6), WELL = mix(SHELL, "#000000", 0.5);
const PRINT = DARK_SHELL ? "rgba(236,236,244,.82)" : "rgba(44,44,66,.82)";

// ---------- сцена ----------
const W = 78, H = 133, DEPTH = 22, BEVEL = 2.6;
const FRONT = DEPTH / 2 + BEVEL;
const at = (x, y) => [x - W / 2, H / 2 - y];
const ACC = new THREE.Color(ACCENT);
const canvas = document.createElement("canvas");
canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:pan-y;cursor:grab";
host.appendChild(canvas);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 0.92;
const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
const key = new THREE.DirectionalLight(0xffffff, 1.6);
key.position.set(-120, 160, 220);
const ambient = new THREE.AmbientLight(0xffffff, 0.25);
scene.add(key, ambient);
const camera = new THREE.PerspectiveCamera(26, 0.75, 10, 2000);
const device = new THREE.Group();
scene.add(device);

function rounded(w, h, rt, rb) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + rb, y);
  s.lineTo(x + w - rb, y); s.quadraticCurveTo(x + w, y, x + w, y + rb);
  s.lineTo(x + w, y + h - rt); s.quadraticCurveTo(x + w, y + h, x + w - rt, y + h);
  s.lineTo(x + rt, y + h); s.quadraticCurveTo(x, y + h, x, y + h - rt);
  s.lineTo(x, y + rb); s.quadraticCurveTo(x, y, x + rb, y);
  return s;
}
function slab(shape, depth, bevel, material) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel,
    bevelSize: bevel, bevelSegments: 5, curveSegments: 24 });
  g.translate(0, 0, -depth / 2);
  return new THREE.Mesh(g, material);
}
// потёртости с сидом: один и тот же узор при каждой загрузке
let seed = 0x6a3b;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
function scratches(g, n, x0, y0, w, h, light, dark, len = 3) {
  g.lineCap = "round";
  for (let i = 0; i < n; i++) {
    const x = x0 + rnd() * w, y = y0 + rnd() * h, a = rnd() * Math.PI, l = 0.4 + rnd() * rnd() * len;
    g.strokeStyle = rnd() < 0.7 ? light : dark; g.lineWidth = 0.05 + rnd() * 0.09;
    g.beginPath(); g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * l / 2 + (rnd() - 0.5) * 0.3, y + Math.sin(a) * l / 2, x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
}

// корпус: карта цвета белая с шумом, цвет даёт материал
const wear = document.createElement("canvas");
wear.width = W * 6; wear.height = H * 6;
{
  const g = wear.getContext("2d"); g.scale(6, 6);
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? "120,100,70" : "255,255,245"},${0.03 + rnd() * 0.05})`;
    g.fillRect(rnd() * W, rnd() * H, 0.3 + rnd() * 0.6, 0.3 + rnd() * 0.6);
  }
  const edge = (x, y, r, c) => { const e = g.createRadialGradient(x, y, 0, x, y, r);
    e.addColorStop(0, c); e.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = e; g.fillRect(x - r, y - r, 2 * r, 2 * r); };
  for (const [x, y, r] of [[17, 88, 16], [57, 88, 16], [37, 108, 9]]) edge(x, y, r, "rgba(90,80,60,.14)");
  scratches(g, 260, 0, 0, W, H, "rgba(255,255,245,.55)", "rgba(70,60,40,.3)");
  if (WEAR > 0) {
    // мелкие царапины и сетка потёртостей по всей лицевой стороне
    scratches(g, Math.round(1400 * WEAR), 0, 0, W, H, "rgba(255,255,245,.6)", "rgba(60,50,35,.35)", 4);
    scratches(g, Math.round(60 * WEAR), 4, 60, W - 8, H - 64, "rgba(255,255,250,.7)", "rgba(60,50,35,.4)", 12);
    for (let i = 0; i < 2200 * WEAR; i++) {
      g.fillStyle = `rgba(${rnd() < 0.55 ? "110,95,70" : "255,252,240"},${0.04 + rnd() * 0.08})`;
      g.fillRect(rnd() * W, rnd() * H, 0.15 + rnd() * 0.5, 0.15 + rnd() * 0.5);
    }
    // стёртые края и углы: светлые пятна вдоль контура, гуще на углах
    const edgePt = (t) => {  // точка на контуре прямоугольника с отступом 1.2 мм, t в 0..1
      const x0 = 1.2, y0 = 1.2, w = W - 2.4, h = H - 2.4, p = 2 * (w + h), s = t * p;
      if (s < w) return [x0 + s, y0]; if (s < w + h) return [x0 + w, y0 + s - w];
      if (s < 2 * w + h) return [x0 + w - (s - w - h), y0 + h]; return [x0, y0 + h - (s - 2 * w - h)];
    };
    for (let i = 0; i < 900 * WEAR; i++) {
      const [x, y] = edgePt(rnd());
      const corner = Math.min(Math.hypot(x, y), Math.hypot(W - x, y), Math.hypot(x, H - y), Math.hypot(W - x, H - y));
      const r = (0.4 + rnd() * 1.4) * (corner < 14 ? 1.8 : 1);
      edge(x, y, r, `rgba(255,252,238,${(corner < 14 ? 0.3 : 0.16) * WEAR})`);
    }
    // пыль в швах и лунках: тёмные крупинки по кромке и вокруг крестовины, A/B, SELECT/START
    const dust = (cx, cy, r, n) => { for (let i = 0; i < n; i++) { const a = rnd() * 6.283, d = r + Math.abs(rnd() - 0.5) * rnd() * 1.2;
      g.fillStyle = `rgba(55,45,35,${0.06 + rnd() * 0.18})`; g.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 0.08 + rnd() * 0.18, 0.08 + rnd() * 0.18); } };
    dust(17, 88, 13.5, 1400 * WEAR); dust(49.75, 90.25, 6.1, 600 * WEAR); dust(63.25, 84.75, 6.1, 600 * WEAR);
    for (let i = 0; i < 1200 * WEAR; i++) {
      const [x, y] = edgePt(rnd());
      g.fillStyle = `rgba(55,45,35,${0.1 + rnd() * 0.25})`; g.fillRect(x + (rnd() - 0.5) * 1.6, y + (rnd() - 0.5) * 1.6, 0.12 + rnd() * 0.3, 0.12 + rnd() * 0.3);
    }
  }
}
const wearTex = new THREE.CanvasTexture(wear);
wearTex.colorSpace = THREE.SRGBColorSpace; wearTex.wrapS = wearTex.wrapT = THREE.RepeatWrapping;
wearTex.repeat.set(1 / W, 1 / H); wearTex.offset.set(0.5, 0.5); wearTex.anisotropy = 4;
const shellShape = rounded(W - 2 * BEVEL, H - 2 * BEVEL, 6, 9);
const shell = new THREE.MeshPhysicalMaterial({ color: SHELL, map: wearTex, roughness: CLEAR ? 0.12 : 0.5,
  clearcoat: CLEAR ? 1 : 0.25, clearcoatRoughness: CLEAR ? 0.06 : 0.5, envMapIntensity: CLEAR ? 0.55 : 0.7,
  transparent: CLEAR, opacity: CLEAR ? 0.42 : 1, depthWrite: !CLEAR });
const shellMesh = slab(shellShape, DEPTH, BEVEL, shell);
device.add(shellMesh);
if (CLEAR) {
  // прозрачный корпус: сначала внутренние стенки (задняя сторона), потом лицевая; плата непрозрачная — до них
  const inner = slab(shellShape, DEPTH, BEVEL, shell.clone());
  inner.material.side = THREE.BackSide; inner.material.opacity = 0.3; inner.material.map = null;
  inner.renderOrder = -2; shellMesh.renderOrder = -1;
  device.add(inner);
  buildBoard();
}

// плата, которую видно сквозь прозрачный корпус (Atomic Purple): текстура дорожек + детали объёмом
function buildBoard() {
  const BW = W - 8, BH = H - 10, BZ = 3.2, BT = 1.2, top = BZ + BT / 2;  // плата 70×123 мм
  const bx = (x) => x - (W - BW) / 2, by = (y) => y - (H - BH) / 2;  // мм корпуса -> мм платы
  const pcb = document.createElement("canvas");
  const P = 8; pcb.width = BW * P; pcb.height = BH * P;
  const g = pcb.getContext("2d"); g.scale(P, P);
  seed = 0x2b1d;
  const base = g.createLinearGradient(0, 0, BW, BH);
  base.addColorStop(0, "#1f8a45"); base.addColorStop(1, "#18733a");
  g.fillStyle = base; g.fillRect(0, 0, BW, BH);
  // дорожки: ортогональные с изломом 45°, светлее маски
  g.lineCap = "round"; g.lineJoin = "round";
  for (let i = 0; i < 150; i++) {
    let x = rnd() * BW, y = rnd() * BH;
    g.strokeStyle = rnd() < 0.8 ? "rgba(120,200,120,.34)" : "rgba(214,176,92,.5)";
    g.lineWidth = rnd() < 0.8 ? 0.22 : 0.45;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 3; k++) {
      const l = 3 + rnd() * 16, d = Math.floor(rnd() * 4);
      if (d === 0) x += l; else if (d === 1) x -= l; else if (d === 2) y += l; else y -= l;
      const s = (rnd() - 0.5) * 4; x += s; y += s;
      g.lineTo(x, y);
    }
    g.stroke();
    g.fillStyle = "#d8b25c"; g.beginPath(); g.arc(x, y, 0.35, 0, 7); g.fill();
    g.fillStyle = "#123a22"; g.beginPath(); g.arc(x, y, 0.15, 0, 7); g.fill();
  }
  // шина от процессора к шлейфу и памяти: пучки параллельных дорожек
  g.strokeStyle = "rgba(140,215,135,.42)"; g.lineWidth = 0.2;
  for (let k = 0; k < 12; k++) {
    g.beginPath(); g.moveTo(bx(32) + k * 0.9, by(72)); g.lineTo(bx(32) + k * 0.9, by(68)); g.lineTo(bx(30) + k * 1.4, by(64)); g.stroke();
    g.beginPath(); g.moveTo(bx(43), by(75) + k * 0.8); g.lineTo(bx(52), by(75) + k * 0.8); g.lineTo(bx(55), by(72) + k * 0.6); g.stroke();
  }
  // контакты кнопок: графитовые кольца под крестовиной, A/B, SELECT/START
  const pad = (x, y, r) => {
    g.fillStyle = "#1c1c20"; g.beginPath(); g.arc(bx(x), by(y), r, 0, 7); g.fill();
    g.strokeStyle = "#d8b25c"; g.lineWidth = 0.35; g.beginPath(); g.arc(bx(x), by(y), r + 0.4, 0, 7); g.stroke();
    g.strokeStyle = "rgba(216,178,92,.8)"; g.lineWidth = 0.25;
    for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(bx(x) - r * 0.7, by(y) + k * r / 3.2); g.lineTo(bx(x) + r * 0.7, by(y) + k * r / 3.2); g.stroke(); }
  };
  for (const [x, y] of [[17, 79.5], [17, 96.5], [8.5, 88], [25.5, 88]]) pad(x, y, 3.2);
  pad(49.75, 90.25, 4.6); pad(63.25, 84.75, 4.6); pad(29.5, 107.4, 2.4); pad(44, 107.4, 2.4);
  // шелкография
  g.fillStyle = "rgba(240,240,232,.8)"; g.font = "bold 1.6px 'Helvetica Neue',Arial,sans-serif";
  for (const [t, x, y] of [["CPU CGB", 31, 86.5], ["U2", 53, 66.2], ["U3", 8, 66.2], ["C12", 66, 57.5], ["X1", 51, 79],
    ["SP1", 57, 106], ["CN1", 30.5, 59.5], ["CGB-CPU-01", 5, 128], ["© 1998", 57, 128], ["R4", 24, 101.5], ["C7", 9, 104]])
    g.fillText(t, bx(x), by(y));
  g.strokeStyle = "rgba(240,240,232,.55)"; g.lineWidth = 0.2;
  g.strokeRect(bx(29.5), by(71.5), 14, 14); g.strokeRect(bx(52.5), by(66.8), 14, 8); g.strokeRect(bx(7.5), by(66.8), 14, 8);
  // отверстия под винты
  for (const [x, y] of [[7.5, 64], [70.5, 64], [9, 127], [69, 127], [39, 101]]) {
    g.fillStyle = "#d8b25c"; g.beginPath(); g.arc(bx(x), by(y), 2.4, 0, 7); g.fill();
  }
  const pcbTex = new THREE.CanvasTexture(pcb);
  pcbTex.colorSpace = THREE.SRGBColorSpace; pcbTex.anisotropy = 8;
  const edge = new THREE.MeshStandardMaterial({ color: "#1a5a33", roughness: 0.7 });
  const face = new THREE.MeshStandardMaterial({ map: pcbTex, roughness: 0.45, metalness: 0.05 });
  const board = new THREE.Mesh(new THREE.BoxGeometry(BW, BH, BT), [edge, edge, edge, edge, face, face]);
  board.position.set(0, 0, BZ);
  device.add(board);

  const place = (m, x, y, z) => { m.position.set(...at(x, y), top + z); device.add(m); return m; };
  const label = (w, h, text, sub) => {  // крышка микросхемы с маркировкой
    const c = document.createElement("canvas"); const k = 24;
    c.width = w * k; c.height = h * k;
    const q = c.getContext("2d"); q.scale(k, k);
    q.fillStyle = "#17161b"; q.fillRect(0, 0, w, h);
    q.fillStyle = "rgba(210,210,220,.55)"; q.textAlign = "center"; q.textBaseline = "middle";
    q.font = `bold ${Math.min(h * 0.22, 2)}px 'Helvetica Neue',Arial,sans-serif`; q.fillText(text, w / 2, h * 0.42);
    if (sub) { q.font = `${Math.min(h * 0.15, 1.3)}px 'Helvetica Neue',Arial,sans-serif`; q.fillText(sub, w / 2, h * 0.68); }
    q.beginPath(); q.arc(1.1, h - 1.1, 0.45, 0, 7); q.fillStyle = "rgba(0,0,0,.6)"; q.fill();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  };
  const body = new THREE.MeshStandardMaterial({ color: "#17161b", roughness: 0.45 });
  const pinMat = new THREE.MeshStandardMaterial({ color: "#c9c9cf", metalness: 0.9, roughness: 0.3 });
  function chip(x, y, w, h, text, sub, pinsX, pinsY) {  // корпус QFP/SOP с ножками
    const lid = new THREE.MeshStandardMaterial({ map: label(w, h, text, sub), roughness: 0.4 });
    place(new THREE.Mesh(new THREE.BoxGeometry(w, h, 1.2), [body, body, body, body, lid, body]), x, y, 0.6);
    const pin = new THREE.BoxGeometry(0.28, 1.1, 0.25), pinH = new THREE.BoxGeometry(1.1, 0.28, 0.25);
    for (let i = 0; i < pinsX; i++) {
      const px = x - w / 2 + (i + 0.5) * w / pinsX;
      place(new THREE.Mesh(pin, pinMat), px, y - h / 2 - 0.5, 0.12);
      place(new THREE.Mesh(pin, pinMat), px, y + h / 2 + 0.5, 0.12);
    }
    for (let i = 0; i < pinsY; i++) {
      const py = y - h / 2 + (i + 0.5) * h / pinsY;
      place(new THREE.Mesh(pinH, pinMat), x - w / 2 - 0.5, py, 0.12);
      place(new THREE.Mesh(pinH, pinMat), x + w / 2 + 0.5, py, 0.12);
    }
  }
  chip(36.5, 78.5, 12, 12, "CPU CGB", "Nintendo 1998", 20, 20);  // процессор
  chip(59.5, 70.8, 12, 6.5, "LH52256", "SRAM 32K", 14, 0);       // память
  chip(14.5, 70.8, 12, 6.5, "BU3083", "VRAM", 14, 0);
  chip(22.5, 113.5, 7, 4.5, "AMP", "", 6, 0);                     // усилитель звука
  // кварц: серебристый овал
  const xtal = new THREE.Mesh(new THREE.CapsuleGeometry(1.4, 4.2, 4, 16), new THREE.MeshStandardMaterial({ color: "#d4d4da", metalness: 0.95, roughness: 0.25 }));
  xtal.rotation.z = Math.PI / 2; xtal.scale.set(1, 1, 0.6); place(xtal, 54, 81, 0.8);
  // электролитические конденсаторы: цилиндр с серебристой крышкой
  const capBody = new THREE.MeshStandardMaterial({ color: "#1f3fa0", roughness: 0.35 });
  const capTop = new THREE.MeshStandardMaterial({ color: "#bfc2c9", metalness: 0.8, roughness: 0.3 });
  for (const [x, y, r, h] of [[69, 58, 2.6, 5], [8.5, 104, 2.2, 4.2], [45, 101, 1.8, 3.6], [70, 98, 1.8, 3.6]]) {
    const cg = new THREE.CylinderGeometry(r, r, h, 24); cg.rotateX(Math.PI / 2);
    const m = new THREE.Mesh(cg, [capBody, capTop, capBody]);
    place(m, x, y, h / 2);
  }
  // мелочь SMD: резисторы и конденсаторы
  const smdR = new THREE.MeshStandardMaterial({ color: "#18181b", roughness: 0.5 });
  const smdC = new THREE.MeshStandardMaterial({ color: "#a88a5c", roughness: 0.6 });
  const smd = new THREE.BoxGeometry(1.6, 0.8, 0.5), end = new THREE.BoxGeometry(0.3, 0.82, 0.52);
  for (const [x, y, turn, cap] of [[26, 101, 0, 0], [26, 103, 0, 1], [30, 99, 1, 0], [47, 76, 1, 1], [47, 79, 1, 0], [50, 70.5, 0, 1],
    [30, 116, 0, 0], [33, 118, 0, 1], [36, 116, 1, 0], [50, 116, 0, 1], [52, 112, 1, 0], [6, 76, 1, 1], [6, 81, 1, 0],
    [72, 76, 1, 0], [72, 79, 1, 1], [40, 96, 0, 0], [42, 98, 0, 1], [58, 99, 1, 0], [26, 123, 0, 1], [48, 124, 0, 0]]) {
    const grp = new THREE.Group();
    grp.add(new THREE.Mesh(smd, cap ? smdC : smdR));
    for (const s of [-0.8, 0.8]) { const e = new THREE.Mesh(end, pinMat); e.position.x = s; grp.add(e); }
    grp.rotation.z = turn * Math.PI / 2;
    place(grp, x, y, 0.25);
  }
  // шлейф к экрану: оранжевая гибкая лента с дорожками уходит под стекло
  const flex = canvasPlane(18, 12, 12, (q) => {
    q.fillStyle = "#d98a1c"; q.fillRect(0, 0, 18, 12);
    q.strokeStyle = "rgba(120,60,0,.55)"; q.lineWidth = 0.18;
    for (let k = 0; k < 22; k++) { q.beginPath(); q.moveTo(1.2 + k * 0.74, 0); q.lineTo(1.2 + k * 0.74, 12); q.stroke(); }
    q.fillStyle = "#e8e2d0"; q.fillRect(0, 9.5, 18, 2.5);
  }, { roughness: 0.35, metalness: 0.1, transparent: false, depthWrite: true, polygonOffset: false });
  place(flex, 39, 64, 0.08);
  const conn = new THREE.Mesh(new THREE.BoxGeometry(20, 2.2, 1.6), new THREE.MeshStandardMaterial({ color: "#efe9d8", roughness: 0.6 }));
  place(conn, 39, 69.5, 0.8);
  // динамик под решёткой: чёрный диффузор, серебристое кольцо, магнит
  const spk = new THREE.Group();
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 8.2, 1.2, 40).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#121216", roughness: 0.8 }));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(8.4, 0.5, 10, 48), capTop);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(2.4, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#2a2a30", roughness: 0.4 }));
  ring.position.z = 0.6; dome.position.z = 0.6;
  spk.add(cone, ring, dome);
  place(spk, 63, 117, 0.6);
  // винты с крестом
  const screwMat = new THREE.MeshStandardMaterial({ color: "#c3c5cc", metalness: 0.95, roughness: 0.28 });
  const slot = new THREE.MeshStandardMaterial({ color: "#2a2a30", roughness: 0.6 });
  for (const [x, y] of [[7.5, 64], [70.5, 64], [9, 127], [69, 127], [39, 101]]) {
    const hd = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 2, 1.2, 24).rotateX(Math.PI / 2), screwMat);
    place(hd, x, y, 0.6);
    for (const t of [0, Math.PI / 2]) { const sl = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.45, 0.2), slot); sl.rotation.z = t + 0.4; place(sl, x, y, 1.22); }
  }
}
const seamGeo = CLEAR ? (() => {  // у прозрачного корпуса шов — только кольцо по краю, чтобы не закрывать плату
  const s = rounded(W + 0.3, H + 0.3, 6 + BEVEL, 9 + BEVEL);
  s.holes.push(rounded(W - 3, H - 3, 5, 8));
  return new THREE.ExtrudeGeometry(s, { depth: 0.5, bevelEnabled: false, curveSegments: 24 });
})() : new THREE.ExtrudeGeometry(rounded(W + 0.3, H + 0.3, 6 + BEVEL, 9 + BEVEL),
  { depth: 0.5, bevelEnabled: false, curveSegments: 24 });
seamGeo.translate(0, 0, -0.25);
device.add(new THREE.Mesh(seamGeo, new THREE.MeshStandardMaterial({ color: new THREE.Color().setStyle(SEAM), roughness: 0.8 })));
const darkMat = new THREE.MeshStandardMaterial({ color: "#1c1826", roughness: 0.5 });
const sw = new THREE.Mesh(new THREE.BoxGeometry(9, 2, 5), darkMat);
sw.position.set(...at(20, -0.6), 2);
const ir = new THREE.Mesh(new THREE.BoxGeometry(10, 1.2, 7), new THREE.MeshPhysicalMaterial({ color: "#3a0d18", roughness: 0.1, clearcoat: 1 }));
ir.position.set(...at(58, -0.2), 0);
device.add(sw, ir);

// затёртая печать: шелк надписей стирается точками и царапинами, сильнее по краям букв
function rubPrint(g, wmm, hmm, key) {
  if (WEAR <= 0) return;
  seed = 0x7e11 + key * 131;
  g.save(); g.globalCompositeOperation = "destination-out";
  for (let i = 0; i < wmm * hmm * 0.9 * WEAR; i++) {
    g.fillStyle = `rgba(0,0,0,${0.25 + rnd() * 0.6})`;
    g.fillRect(rnd() * wmm, rnd() * hmm, 0.08 + rnd() * 0.25, 0.08 + rnd() * 0.2);
  }
  scratches(g, Math.round(wmm * hmm * 0.12 * WEAR), 0, 0, wmm, hmm, "rgba(0,0,0,.7)", "rgba(0,0,0,.45)", 3);
  for (let i = 0; i < 2 + 4 * WEAR; i++) {  // пятна, где палец стёр краску
    const x = rnd() * wmm, y = rnd() * hmm, r = 0.6 + rnd() * 1.8 * WEAR;
    const e = g.createRadialGradient(x, y, 0, x, y, r);
    e.addColorStop(0, `rgba(0,0,0,${0.35 * WEAR})`); e.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = e; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  g.restore();
}
let printKey = 0;
function canvasPlane(wmm, hmm, ppm, draw, material = {}, print = false) {
  const c = document.createElement("canvas");
  c.width = Math.round(wmm * ppm); c.height = Math.round(hmm * ppm);
  const g = c.getContext("2d"); g.scale(ppm, ppm); draw(g);
  if (print) rubPrint(g, wmm, hmm, ++printKey);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const m = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false,
    roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, ...material });
  return new THREE.Mesh(new THREE.PlaneGeometry(wmm, hmm), m);
}
const BRAND = CFG.brand === undefined ? "Nintendo" : String(CFG.brand);
const face = canvasPlane(W, H, 8, (g) => {
  g.textAlign = "center"; g.textBaseline = "middle";
  if (BRAND) {  // выдавленный логотип
    let size = 4.6;
    g.font = `bold ${size}px 'Arial Rounded MT Bold','Helvetica Neue',Arial,sans-serif`;
    const w = g.measureText(BRAND).width;
    if (w > 40) { size *= 40 / w; g.font = `bold ${size}px 'Arial Rounded MT Bold','Helvetica Neue',Arial,sans-serif`; }
    g.fillStyle = mix(SHELL, "#ffffff", 0.6, 0.55); g.fillText(BRAND, 39, 67.3);
    g.fillStyle = mix(SHELL, "#000000", DARK_SHELL ? 0.5 : 0.38, 0.8); g.fillText(BRAND, 39, 67);
  }
  const grad = g.createRadialGradient(17, 88, 9, 17, 88, 13.5);
  grad.addColorStop(0, mix(SHELL, "#000000", 0.6, 0.26)); grad.addColorStop(0.92, mix(SHELL, "#000000", 0.6, 0.12));
  grad.addColorStop(1, "rgba(255,255,255,.12)");
  g.fillStyle = grad; g.beginPath(); g.arc(17, 88, 13.5, 0, Math.PI * 2); g.fill();
  g.fillStyle = PRINT;
  g.font = "italic bold 2.8px 'Helvetica Neue',Arial,sans-serif";
  g.fillText("B", 54.5, 97.8); g.fillText("A", 68, 92.3);
  g.font = "bold 1.55px 'Helvetica Neue',Arial,sans-serif";
  g.fillText("S E L E C T", 29.5, 111.8); g.fillText("S T A R T", 44, 111.8);
  g.save(); g.translate(63, 117); g.rotate(-Math.PI / 6);
  for (let r = -2; r <= 2; r++) for (let q = -4; q <= 4; q++) {
    const x = q * 2.25 + (r % 2 ? 1.1 : 0), y = r * 2.1;
    if ((x * x) / 110 + (y * y) / 26 > 1) continue;
    g.fillStyle = "rgba(255,255,255,.18)"; g.beginPath(); g.arc(x, y + 0.2, 0.72, 0, 7); g.fill();
    g.fillStyle = "#1a1612"; g.beginPath(); g.arc(x, y, 0.66, 0, 7); g.fill();
  }
  g.restore();
  g.globalCompositeOperation = "destination-out";
  scratches(g, 60, 26, 105, 22, 9, "rgba(0,0,0,.5)", "rgba(0,0,0,.3)", 2);
  scratches(g, 40, 50, 88, 22, 12, "rgba(0,0,0,.5)", "rgba(0,0,0,.3)", 2);
  g.globalCompositeOperation = "source-over";
}, {}, true);
face.position.z = FRONT + 0.02;
device.add(face);

// стекло, надпись под экраном, лампа
const lensShape = rounded(62, 55, 4, 4);
const lens = slab(lensShape, 0.5, 0.35, new THREE.MeshPhysicalMaterial({ color: "#26262e", roughness: 0.12,
  clearcoat: 1, clearcoatRoughness: 0.05 }));
lens.position.set(...at(39, 34.5), FRONT + 0.25);
device.add(lens);
const lensZ = FRONT + 0.25 + 0.6;
const LABEL = CFG.label === undefined ? "GAME BOY COLOR" : String(CFG.label);
const RAINBOW = ["#e8312e", "#8a4cc4", "#3cae4b", "#f3c61a", "#2c78d6"];
const lensArt = canvasPlane(62, 55, 10, (g) => {
  g.textBaseline = "middle";
  // последнее слово — по буквам в цветах GBC, остальное светло-серым
  const words = LABEL.trim().split(/\s+/).filter(Boolean);
  const parts = [];
  if (words.length > 1) parts.push([words.slice(0, -1).join(" ") + " ", "#cfcfd8"]);
  if (words.length) [...words[words.length - 1]].forEach((ch, i) => parts.push([ch, RAINBOW[i % RAINBOW.length]]));
  let size = 4;
  const setFont = () => { g.font = `italic 900 ${size}px 'Arial Black','Helvetica Neue',Arial,sans-serif`; };
  setFont();
  let total = parts.reduce((s, [t]) => s + g.measureText(t).width, 0);
  if (total > 54) { size *= 54 / total; setFont(); total = parts.reduce((s, [t]) => s + g.measureText(t).width, 0); }
  let x = 31 - total / 2;
  g.textAlign = "left";
  for (const [t, color] of parts) { g.fillStyle = color; g.fillText(t, x, 50.3); x += g.measureText(t).width; }
  g.save(); g.translate(3.6, 23.5); g.rotate(-Math.PI / 2);
  g.textAlign = "center"; g.fillStyle = "#9c9cab"; g.font = "bold 1.4px 'Helvetica Neue',Arial,sans-serif";
  g.fillText("POWER", 0, 0); g.restore();
}, { roughness: 0.2 }, true);
lensArt.position.set(...at(39, 34.5), lensZ + 0.01);
device.add(lensArt);
const led = new THREE.Mesh(new THREE.CircleGeometry(1, 24), new THREE.MeshBasicMaterial({ color: "#ff3030", toneMapped: false }));
led.position.set(...at(8 + 3.6, 7 + 15 + 1), lensZ + 0.03);
const glow = new THREE.Mesh(new THREE.CircleGeometry(2.6, 24), new THREE.MeshBasicMaterial({
  color: "#ff2020", transparent: true, opacity: 0.25, depthWrite: false, toneMapped: false }));
glow.position.copy(led.position); glow.position.z -= 0.005;
device.add(glow, led);

// экран: канвас 160x144, пиксели без сглаживания; режим nothing — 640x576, точки круглые
const SC = CFG.screen || {};
const MODE = SC.mode || (SC.image ? "image" : (SC.lines || SC.bars) ? "lines" : "nothing");
const frame = document.createElement("canvas");
const FS = MODE === "nothing" ? 4 : 1;
frame.width = 160 * FS; frame.height = 144 * FS;
const fctx = frame.getContext("2d");
fctx.fillStyle = "#0b0f0a"; fctx.fillRect(0, 0, frame.width, frame.height);
const screenTex = new THREE.CanvasTexture(frame);
screenTex.colorSpace = THREE.SRGBColorSpace;
screenTex.magFilter = FS > 1 ? THREE.LinearFilter : THREE.NearestFilter; screenTex.minFilter = THREE.LinearFilter;
screenTex.generateMipmaps = false;
const border = new THREE.Mesh(new THREE.PlaneGeometry(45.2, 40.8), new THREE.MeshBasicMaterial({ color: "#121216" }));
border.position.set(...at(39, 32.3), lensZ + 0.02);
const screen = new THREE.Mesh(new THREE.PlaneGeometry(44, 39.6), new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false }));
screen.position.set(...at(39, 32.3), lensZ + 0.03);
const glass = new THREE.Mesh(new THREE.ShapeGeometry(lensShape, 12), new THREE.MeshPhysicalMaterial({
  color: "#ffffff", transparent: true, opacity: 0.06, roughness: 0.02, metalness: 0, clearcoat: 1, depthWrite: false }));
glass.position.set(...at(39, 34.5), lensZ + 0.08);
const lensWear = canvasPlane(62, 55, 10, (g) => scratches(g, 140, 0, 0, 62, 55,
  "rgba(255,255,255,.22)", "rgba(255,255,255,.12)", 5), { roughness: 0.3 });
lensWear.position.set(...at(39, 34.5), lensZ + 0.1);
device.add(lensWear, border, screen, glass);

// кнопки
const btnMat = (color, rough) => new THREE.MeshPhysicalMaterial({ color, roughness: rough, clearcoat: 0.4, clearcoatRoughness: 0.4 });
const buttons = {};
const arm = 7.6, span = 22.6;
const cross = new THREE.Shape();
const a = arm / 2, s2 = span / 2, rr = 1.1;
cross.moveTo(-a + rr, s2); cross.lineTo(a - rr, s2); cross.quadraticCurveTo(a, s2, a, s2 - rr);
cross.lineTo(a, a); cross.lineTo(s2 - rr, a); cross.quadraticCurveTo(s2, a, s2, a - rr);
cross.lineTo(s2, -a + rr); cross.quadraticCurveTo(s2, -a, s2 - rr, -a); cross.lineTo(a, -a);
cross.lineTo(a, -s2 + rr); cross.quadraticCurveTo(a, -s2, a - rr, -s2); cross.lineTo(-a + rr, -s2);
cross.quadraticCurveTo(-a, -s2, -a, -s2 + rr); cross.lineTo(-a, -a); cross.lineTo(-s2 + rr, -a);
cross.quadraticCurveTo(-s2, -a, -s2, -a + rr); cross.lineTo(-s2, a - rr); cross.quadraticCurveTo(-s2, a, -s2 + rr, a);
cross.lineTo(-a, a); cross.lineTo(-a, s2 - rr); cross.quadraticCurveTo(-a, s2, -a + rr, s2);
const dpad = new THREE.Group();
const dmesh = slab(cross, 2.2, 0.7, btnMat("#26222e", 0.42));
dmesh.position.z = 1.6;
const hub = new THREE.Mesh(new THREE.CircleGeometry(1.6, 24), new THREE.MeshStandardMaterial({ color: "#14121a", roughness: 0.7 }));
hub.position.z = 1.6 + 1.1 + 0.72;
dpad.add(dmesh, hub);
dpad.position.set(...at(17, 88), FRONT);
device.add(dpad);
const arrowGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-1.2, 0, 0), new THREE.Vector3(1.2, 0, 0), new THREE.Vector3(0, 1.4, 0)]);
for (const [name, angle, x, y] of [["UP", 0, 0, 8.3], ["DOWN", Math.PI, 0, -8.3], ["LEFT", Math.PI / 2, -8.3, 0], ["RIGHT", -Math.PI / 2, 8.3, 0]]) {
  const m = new THREE.Mesh(arrowGeo, new THREE.MeshStandardMaterial({ color: "#0f0d14", roughness: 0.8, emissive: ACC, emissiveIntensity: 0 }));
  m.position.set(x, y, 1.6 + 1.1 + 0.73); m.rotation.z = angle;
  dpad.add(m);
  buttons[name] = { kind: "dpad", arrow: m, tilt: [x, y], until: 0 };
}
const domeProfile = [new THREE.Vector2(0, 0), new THREE.Vector2(5.2, 0), new THREE.Vector2(5.2, 1.3)];
for (let i = 1; i <= 14; i++) {
  const t = (i / 14) * Math.PI / 2;
  domeProfile.push(new THREE.Vector2(5.2 * Math.cos(t), 1.3 + 1.7 * Math.sin(t)));
}
const domeGeo = new THREE.LatheGeometry(domeProfile, 48); domeGeo.rotateX(Math.PI / 2);
const hitMeshes = [dmesh, hub];
for (const [name, x, y] of [["B", 49.75, 90.25], ["A", 63.25, 84.75]]) {
  const well = new THREE.Mesh(new THREE.RingGeometry(5.2, 6.1, 48), new THREE.MeshStandardMaterial({
    color: new THREE.Color().setStyle(WELL), roughness: 0.6, transparent: true, opacity: 0.55 }));
  well.position.set(...at(x, y), FRONT + 0.04);
  const mesh = new THREE.Mesh(domeGeo, btnMat("#2b2733", 0.36));
  mesh.material.emissive = ACC.clone(); mesh.material.emissiveIntensity = 0;
  mesh.position.set(...at(x, y), FRONT);
  mesh.userData.button = name; hitMeshes.push(mesh);
  device.add(well, mesh);
  buttons[name] = { kind: "round", mesh, rest: FRONT, until: 0 };
}
const pillGeo = new THREE.CapsuleGeometry(1.8, 6.4, 6, 20); pillGeo.rotateZ(Math.PI / 2); pillGeo.scale(1, 1, 0.55);
for (const [name, x, y] of [["SELECT", 29.5, 107.4], ["START", 44, 107.4]]) {
  const mesh = new THREE.Mesh(pillGeo, new THREE.MeshStandardMaterial({ color: "#8f8b97", roughness: 0.85, emissive: ACC.clone(), emissiveIntensity: 0 }));
  mesh.rotation.z = 0.22;
  mesh.position.set(...at(x, y), FRONT + 0.4);
  mesh.userData.button = name; hitMeshes.push(mesh);
  device.add(mesh);
  buttons[name] = { kind: "pill", mesh, rest: FRONT + 0.4, until: 0 };
}

// картридж: торчит из слота сверху; полоска с названием спереди, большая наклейка сзади
const CART = typeof CFG.cartridge === "string" ? { title: CFG.cartridge } : (CFG.cartridge || {});
const CART_W = 57, CART_H = 65, CART_D = 7, CART_OUT = Math.max(8, Math.min(30, Number(CART.out) || 14));  // out: сколько мм торчит из слота
const cartPlastic = new THREE.MeshStandardMaterial({ color: CART.plastic || "#a4a4ab", roughness: 0.62 });
const cart = new THREE.Group();
cart.add(slab(rounded(CART_W, CART_H, 3.2, 1.2), CART_D - 1.2, 0.6, cartPlastic));
for (let i = 0; i < 2; i++) {
  const rib = new THREE.Mesh(new THREE.BoxGeometry(CART_W - 12, 0.9, 0.7), cartPlastic);
  rib.position.set(0, CART_H / 2 - 2.2 - i * 2, CART_D / 2 + 0.2);
  cart.add(rib);
}
const cartTitle = CART.title === undefined ? "POKéMON" : String(CART.title);
const cartSub = CART.subtitle === undefined ? (CART.title === undefined ? "RED VERSION" : "") : String(CART.subtitle);
const cartBg = CART.color || "#c8261c", cartInk = CART.ink || "#ffd54a";
const fitText = (g, text, maxW, size, weight, family) => {
  g.font = `${weight} ${size}px ${family}`;
  const w = g.measureText(text).width;
  if (w > maxW) g.font = `${weight} ${size * maxW / w}px ${family}`;
};
const BLACK = "'Arial Black','Helvetica Neue',Arial,sans-serif", SANS = "'Helvetica Neue',Arial,sans-serif";
const strip = canvasPlane(46, 8, 12, (g) => {
  g.fillStyle = cartBg; g.fillRect(0, 0, 46, 8);
  g.fillStyle = cartInk; g.textAlign = "center"; g.textBaseline = "middle";
  fitText(g, cartTitle, 42, 5, 900, BLACK); g.fillText(cartTitle, 23, 4.3);
}, { roughness: 0.4 }, true);
strip.position.set(0, CART_H / 2 - 9.5, CART_D / 2 + 0.05);
const back = canvasPlane(46, 40, 10, (g) => {
  g.fillStyle = cartBg; g.fillRect(0, 0, 46, 40);
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillStyle = cartInk; fitText(g, cartTitle, 42, 7, 900, BLACK); g.fillText(cartTitle, 23, 14);
  g.fillStyle = "#fff"; fitText(g, cartSub, 42, 5, 700, SANS); g.fillText(cartSub, 23, 24);
}, { roughness: 0.4 }, true);
back.position.set(0, 6, -CART_D / 2 - 0.05); back.rotation.y = Math.PI;
cart.add(strip, back);
cart.position.set(0, H / 2 - CART_H / 2 + CART_OUT, -DEPTH / 2 + 2);
device.add(cart);

// ---------- наклейки ----------
// свободные места лицевой стороны: центр x, y (мм от левого верхнего угла), размер (мм), поворот (рад)
const SPOTS = [[15, 118, 14, 0.22], [39, 122, 11.5, -0.16], [69, 101, 9.5, 0.3],
               [15, 70, 9, -0.25], [64, 70, 9, 0.14], [47, 128.3, 7.5, -0.08],
               [36.5, 93, 7.5, -0.18], [27, 128, 7, 0.14]];
const PPM = 24, CUT = 0.75;
// загнутый уголок: треугольник у угла отрывается и ложится изнанкой наружу, под ним тень
function curlCorner(c, corner, F) {
  const w = c.width, h = c.height, sx = corner & 1 ? -1 : 1, sy = corner & 2 ? -1 : 1;
  const cx = corner & 1 ? w : 0, cy = corner & 2 ? h : 0;
  const L = [sx, 0, 0, sy, cx, cy], Li = [sx, 0, 0, sy, -sx * cx, -sy * cy];
  const tri = (q) => { q.beginPath(); q.moveTo(0, 0); q.lineTo(F, 0); q.lineTo(0, F); q.closePath(); };
  const mk = () => { const k = document.createElement("canvas"); k.width = w; k.height = h; return [k, k.getContext("2d")]; };
  const [part, pg] = mk(); pg.setTransform(...L); tri(pg); pg.clip(); pg.setTransform(1, 0, 0, 1, 0, 0); pg.drawImage(c, 0, 0);
  const [fold, fg] = mk(); fg.setTransform(...L); fg.transform(0, -1, -1, 0, F, F); fg.transform(...Li); fg.drawImage(part, 0, 0);
  fg.setTransform(1, 0, 0, 1, 0, 0); fg.globalCompositeOperation = "source-in";
  const p0 = [cx + sx * F / 2, cy + sy * F / 2], p1 = [cx + sx * F, cy + sy * F];
  const gr = fg.createLinearGradient(...p0, ...p1); gr.addColorStop(0, "#d9d3c4"); gr.addColorStop(1, "#f4f1e8");
  fg.fillStyle = gr; fg.fillRect(0, 0, w, h);
  const [shade, sg] = mk(); sg.drawImage(fold, 0, 0); sg.globalCompositeOperation = "source-in";
  sg.fillStyle = "rgba(0,0,0,.45)"; sg.fillRect(0, 0, w, h);
  const g = c.getContext("2d"); g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  g.save(); g.setTransform(...L); tri(g); g.clip(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h); g.restore();
  g.filter = `blur(${Math.max(2, F / 10)}px)`; g.drawImage(shade, sx * F * 0.08, sy * F * 0.1); g.filter = "none";
  g.drawImage(fold, 0, 0);
  g.restore();
}
function stickerMesh(img, spot, i, worn) {
  // worn: не задан — лёгкие царапины как раньше; false/0 — новенькая; true или 0..1 — выцветшая, потёртая, уголок отклеен
  const W8 = worn === true ? 0.7 : (worn === undefined || worn === false) ? 0 : Math.max(0, Math.min(1, Number(worn) || 0));
  const fresh = worn === false || worn === 0;
  const [x, y, size, turn] = spot;
  const [sx, sy, sw, sh] = img.box || [0, 0, img.width, img.height];
  const k = (size - 2 * CUT) / Math.max(sw, sh), wmm = sw * k + 2 * CUT, hmm = sh * k + 2 * CUT;
  const c = document.createElement("canvas");
  c.width = Math.ceil(wmm * PPM); c.height = Math.ceil(hmm * PPM);
  const g = c.getContext("2d"); g.imageSmoothingEnabled = !img.pixel; g.scale(PPM, PPM);
  // белая вырубка: силуэт, размноженный по кругу радиусом CUT
  const mask = document.createElement("canvas");
  mask.width = c.width; mask.height = c.height;
  const m = mask.getContext("2d"); m.imageSmoothingEnabled = !img.pixel; m.scale(PPM, PPM);
  m.drawImage(img, sx, sy, sw, sh, CUT, CUT, sw * k, sh * k);
  m.globalCompositeOperation = "source-in"; m.fillStyle = W8 ? mix("#fbfaf4", "#d8ccb0", W8 * 0.45, 1) : "#fbfaf4";
  m.fillRect(0, 0, wmm, hmm);
  for (let q = 0; q < 16; q++) g.drawImage(mask, Math.cos(q * Math.PI / 8) * CUT, Math.sin(q * Math.PI / 8) * CUT, wmm, hmm);
  g.drawImage(mask, 0, 0, wmm, hmm);
  if (W8) g.filter = `saturate(${1 - 0.45 * W8}) sepia(${0.18 * W8}) contrast(${1 - 0.12 * W8})`;
  g.drawImage(img, sx, sy, sw, sh, CUT, CUT, sw * k, sh * k);
  g.filter = "none";
  seed = 0x51c3 + i * 977;
  g.globalCompositeOperation = "source-atop";
  if (!fresh) {
    scratches(g, Math.round(wmm * hmm / 5 * (1 + 1.2 * W8)), 0, 0, wmm, hmm, "rgba(255,255,255,.55)", "rgba(80,70,60,.3)", 2.5 + W8);
    for (let n = 0; n < 3 + 3 * W8; n++) {
      const rx = rnd() * wmm, ry = rnd() * hmm, r = 0.6 + rnd() * (1.2 + 0.8 * W8);
      const rub = g.createRadialGradient(rx, ry, 0, rx, ry, r);
      rub.addColorStop(0, `rgba(250,248,238,${0.4 + 0.15 * W8})`); rub.addColorStop(1, "rgba(250,248,238,0)");
      g.fillStyle = rub; g.fillRect(rx - r, ry - r, 2 * r, 2 * r);
    }
    if (W8) {  // грязь к краям: тёмный налёт от центра к кромке
      const e =g.createRadialGradient(wmm / 2, hmm / 2, Math.min(wmm, hmm) * 0.3, wmm / 2, hmm / 2, Math.max(wmm, hmm) * 0.75);
      e.addColorStop(0, "rgba(120,100,70,0)"); e.addColorStop(1, `rgba(120,100,70,${0.35 * W8})`);
      g.fillStyle = e; g.fillRect(0, 0, wmm, hmm);
    }
  }
  g.globalCompositeOperation = "source-over";
  if (W8 >= 0.3) curlCorner(c, Math.floor(rnd() * 4), Math.min(c.width, c.height) * (0.16 + 0.12 * W8));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(wmm, hmm), new THREE.MeshPhysicalMaterial({
    map: tex, transparent: true, alphaTest: 0.02, depthWrite: false, roughness: 0.32, metalness: 0.08,
    iridescence: 0.55, iridescenceIOR: 1.4, iridescenceThicknessRange: [200, 600], clearcoat: 0.4,
    clearcoatRoughness: 0.35, polygonOffset: true, polygonOffsetFactor: -3 - i }));
  mesh.position.set(...at(x, y), FRONT + 0.06 + i * 0.005);
  mesh.rotation.z = turn;
  return mesh;
}
const loadImg = (src) => new Promise((ok) => { const im = new Image(); im.crossOrigin = "anonymous";
  im.onload = () => ok(im); im.onerror = () => { console.warn("gameboy: не загрузилась картинка", src); ok(null); }; im.src = src; });
// обрезка прозрачных полей, чтобы вырубка шла по силуэту
function trimmed(img) {
  const c = document.createElement("canvas"), w = c.width = img.naturalWidth || img.width, h = c.height = img.naturalHeight || img.height;
  const g = c.getContext("2d"); g.drawImage(img, 0, 0);
  try {
    const px = g.getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 16) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (x1 >= x0) c.box = [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
  } catch (e) { /* чужой домен без CORS: без обрезки */ }
  c.pixel = Math.max(w, h) <= 128;  // мелкие спрайты — без сглаживания
  return c;
}
function emojiCanvas(ch) {
  const c = document.createElement("canvas"); c.width = c.height = 200;
  const g = c.getContext("2d");
  g.font = "150px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif";
  g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(ch, 100, 108);
  return c;
}
function textCanvas(text, bg, ink) {
  const c = document.createElement("canvas"), g = c.getContext("2d");
  const font = "900 64px 'Arial Black','Helvetica Neue',Arial,sans-serif";
  g.font = font;
  const tw = Math.ceil(g.measureText(text).width);
  c.width = Math.max(tw + 56, 120); c.height = 104;
  const g2 = c.getContext("2d");
  g2.fillStyle = bg; g2.beginPath(); g2.roundRect(0, 0, c.width, c.height, 22); g2.fill();
  g2.font = font; g2.fillStyle = ink || (lum(bg) < 0.55 ? "#ffffff" : "#1c1b18");
  g2.textAlign = "center"; g2.textBaseline = "middle"; g2.fillText(text, c.width / 2, 56);
  return c;
}

// ---------- экран-дашборд ----------
const PALETTES = {
  // фон, чернила, приглушённые чернила, акцент
  dmg: ["#9bbc0f", "#0f380f", "#306230", "#306230"],
  gbc: ["#f8f8f0", "#1c1c3a", "#6a6a8a", "#e8312e"],
  mono: ["#0b0b0f", "#f2f2f2", "#8a8a92", "#f2f2f2"],
};
const FONT = "'Press Start 2P', monospace";
// текст без сглаживания: рисуем обычным шрифтом и режем альфу по порогу
function pixelText(ctx, text, x, y, size, color) {
  const t = document.createElement("canvas"); t.width = 160; t.height = size + 6;
  const g = t.getContext("2d");
  g.font = `${size}px ${FONT}`; g.textBaseline = "top"; g.fillStyle = "#000"; g.fillText(text, 0, 2);
  const d = g.getImageData(0, 0, t.width, t.height), p = d.data;
  const [r, gg, b] = rgb(color);
  for (let i = 0; i < p.length; i += 4) { const on = p[i + 3] >= 110; p[i] = r; p[i + 1] = gg; p[i + 2] = b; p[i + 3] = on ? 255 : 0; }
  g.putImageData(d, 0, 0);
  ctx.drawImage(t, x, y - 2);
  return Math.min(160, Math.ceil(g.measureText(text).width));
}
function drawDashboard(sc) {
  const [bg, ink, dim, acc] = PALETTES[sc.palette] || PALETTES.dmg;
  const g = fctx;
  g.imageSmoothingEnabled = false;
  g.fillStyle = bg; g.fillRect(0, 0, 160, 144);
  const lines = (sc.lines || []).map(String);
  const bars = sc.bars || [];
  let y = 6;
  if (lines.length) {  // шапка: инверсная плашка; короткая — двойным размером
    const big = [...lines[0]].length <= 9;
    const hh = big ? 28 : 18;
    g.fillStyle = ink; g.fillRect(0, 0, 160, hh);
    pixelText(g, lines[0], 6, big ? 6 : 5, big ? 16 : 8, bg);
    y = hh + 8;
  }
  const rest = lines.slice(1);
  const room = 144 - y - 6 - bars.length * 24;
  const step = Math.max(10, Math.min(14, Math.floor(room / Math.max(1, rest.length))));
  for (const line of rest) { pixelText(g, line, 6, y, 8, ink); y += step; }
  if (rest.length && bars.length) y += 2;
  for (const [label, value] of bars) {
    const v = Math.max(0, Math.min(100, Number(value) || 0));
    pixelText(g, String(label), 6, y, 8, dim);
    const num = `${Math.round(v)}`;
    pixelText(g, num, 154 - num.length * 8, y, 8, dim);
    y += 11;
    g.fillStyle = ink; g.fillRect(6, y, 148, 7);
    g.fillStyle = bg; g.fillRect(7, y + 1, 146, 5);
    g.fillStyle = sc.palette === "gbc" ? acc : ink; g.fillRect(8, y + 2, Math.round(144 * v / 100), 3);
    y += 13;
  }
  // мигающий курсор в конце списка — единственная анимация экрана
  return { x: 6, y: Math.min(y, 136), ink, bg };
}
// режим nothing: монохромная точечная матрица 80x72, имя точками, метры, доля и точка-статус
const NOTHING = {  // фон, сетка погасших точек, горящие, погасшие у метров
  dark: ["#060606", "#151515", "#f2f2f0", "#3a3a38"],
  light: ["#f3f2ee", "#e1e0db", "#111111", "#c9c8c3"],
};
const RED = "#e5322d", CELL = 8, COLS = 80, ROWS = 72, NFONT = "'JetBrains Mono', ui-monospace, monospace";
const HFONT = "'Tiny5', 'JetBrains Mono', ui-monospace, monospace";  // хендл: пиксельный 5×5
function drawNothing(sc) {
  const [bg, grid, ink, dim] = NOTHING[sc.palette] || NOTHING.dark;
  const g = fctx, FW = frame.width, FH = frame.height;
  g.fillStyle = bg; g.fillRect(0, 0, FW, FH);
  const disc = (x, y, r, color) => { g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  // имя: рисуем шрифтом в офскрин-канвасе и переводим в сетку точек по заполненности клетки
  const name = String(sc.name ?? CFG.title ?? "").toUpperCase().trim();
  const handle = String(sc.handle ?? "").trim();
  const meters = (sc.meters || []).slice(0, handle ? 3 : 4).map((v) => Math.max(0, Math.min(100, Number(v) || 0)));
  const compact = !!handle && !meters.length;  // имя и крупный хендл сверху, низ экрана свободен (игра, overlay)
  const lit = new Set();
  if (name) {
    const off = document.createElement("canvas"); off.width = FW; off.height = FH;
    const o = off.getContext("2d");
    let size = 170;
    const setF = () => { o.font = `800 ${size}px ${NFONT}`; };
    setF();
    let m = o.measureText(name);
    const maxW = 560, maxH = compact ? 104 : handle ? 128 : meters.length ? 150 : 190;
    size *= Math.min(1, maxW / m.width, maxH / (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent));
    setF(); m = o.measureText(name);
    const hTxt = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    const top = compact ? 40 : handle ? 72 : meters.length ? 96 : (FH - hTxt) / 2 - 8;
    o.fillStyle = "#000"; o.textBaseline = "alphabetic";
    o.fillText(name, 40 + m.actualBoundingBoxLeft, top + m.actualBoundingBoxAscent);
    const px = o.getImageData(0, 0, FW, FH).data;
    for (let cy = 0; cy < ROWS; cy++) for (let cx = 0; cx < COLS; cx++) {
      let on = 0;
      for (let y = 1; y < CELL; y += 2) for (let x = 1; x < CELL; x += 2) if (px[((cy * CELL + y) * FW + cx * CELL + x) * 4 + 3] > 127) on++;
      if (on >= 6) lit.add(cy * COLS + cx);  // из 16 проб
    }
  }
  // handle: точки заранее, рисует paint
  const hdots = [];
  let hC2 = 4;
  if (handle && compact) {
    // компактный экран (хендл без метров): хендл крупно, шаг точек до 8 px; длинный — в две строки
    const o = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    o.canvas.width = FW * 2; o.canvas.height = 80;
    const unitW = (s) => { o.font = `8px ${HFONT}`; return o.measureText(s).width || 1; };  // ширина в пикселях шрифта
    let lines = [handle], C2 = Math.max(3, Math.min(8, Math.floor(560 / unitW(handle))));
    if (C2 < 7 && handle.length > 12) {  // перенос у «_» ближе к середине, иначе по середине
      const mid = handle.length / 2;
      let cut = [...handle].map((c, k) => (c === "_" || c === "." ? k + 1 : -1)).filter((k) => k > 3 && k < handle.length - 3)
        .sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0] ?? Math.ceil(mid);
      const two = [handle.slice(0, cut), handle.slice(cut)];
      const c2 = Math.min(8, Math.floor(560 / Math.max(...two.map(unitW))));
      if (c2 > C2) { lines = two; C2 = c2; }
    }
    hC2 = C2;
    const rows = 9, y0 = compact ? 176 : 232;
    lines.forEach((ln, li) => {
      o.clearRect(0, 0, o.canvas.width, o.canvas.height);
      o.font = `${C2 * 8}px ${HFONT}`; o.fillStyle = "#000"; o.textBaseline = "alphabetic";
      o.fillText(ln, 0, C2 * 7);
      const px = o.getImageData(0, 0, o.canvas.width, o.canvas.height).data, cols = Math.floor(568 / C2);
      for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
        const sx = cx * C2 + (C2 >> 1), sy = cy * C2 + (C2 >> 1) - C2;
        const on = sy >= 0 && sy < 80 && px[(sy * o.canvas.width + sx) * 4 + 3] > 127;
        hdots.push([40 + cx * C2 + C2 / 2, y0 + li * rows * C2 + cy * C2 + C2 / 2, on, (cx + cy) % 2 === 0]);
      }
    });
  } else if (handle) {
    // пиксельный Tiny5: один пиксель шрифта = одна точка; шаг 4 px, для длинного хендла 3 px, дальше ужимаем
    const o = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    o.canvas.width = FW; o.canvas.height = 64;
    let C2 = 4;
    o.font = `${C2 * 8}px ${HFONT}`;
    if (o.measureText(handle).width > 560) { C2 = 3; o.font = `${C2 * 8}px ${HFONT}`; }
    const w = o.measureText(handle).width, sq = w > 560 ? 560 / w : 1;
    const cols = Math.floor(568 / C2), rows = Math.round(48 / C2), y0 = 232;
    o.fillStyle = "#000"; o.textBaseline = "alphabetic";
    o.save(); o.scale(sq, 1); o.fillText(handle, 0, C2 * 7); o.restore();
    const px = o.getImageData(0, 0, FW, 64).data;
    hC2 = C2;
    for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
      const sx = cx * C2 + (C2 >> 1), sy = cy * C2 + (C2 >> 1) - C2;  // проба в центре клетки
      const on = sy >= 0 && px[(sy * FW + sx) * 4 + 3] > 127;
      hdots.push([40 + cx * C2 + C2 / 2, y0 + cy * C2 + C2 / 2, on, (cx + cy) % 2 === 0]);
    }
  }
  const N = 24, pitch = 560 / N, my = (i) => (handle ? 330 : 300) + i * 46;
  const ramp = (x) => Math.max(0, Math.min(1, x));
  // paint(st): кадр экрана по состоянию. on — питание 0..1, name/handle — доля проявления слева направо,
  // meters — доля заполнения каждого, beat — номер точки «доли», overlay(g, FW, FH) — своя графика поверх
  function paint(st = {}) {
    const on = st.on ?? 1, nameP = st.name ?? 1, handleP = st.handle ?? 1, mp = st.meters, b = st.beat ?? 0;
    g.globalAlpha = 1; g.fillStyle = bg; g.fillRect(0, 0, FW, FH);
    if (on <= 0) { screenTex.needsUpdate = true; return; }
    g.globalAlpha = on;
    const edge = nameP * (COLS + 6);  // фронт проявления по колонкам, с мягким краем в 6 колонок
    for (let cy = 0; cy < ROWS; cy++) for (let cx = 0; cx < COLS; cx++) {
      const lk = lit.has(cy * COLS + cx) ? ramp((edge - cx) / 6) : 0;
      if (lk > 0.5) disc(cx * CELL + CELL / 2, cy * CELL + CELL / 2, 1.3 + 2 * lk, ink);
      else disc(cx * CELL + CELL / 2, cy * CELL + CELL / 2, 1.3 + 2 * lk, grid);
    }
    if (handle) {
      const hy0 = hdots.length ? hdots[0][1] - hC2 : 228, hy1 = hdots.length ? hdots[hdots.length - 1][1] + hC2 : 284;
      g.fillStyle = bg; g.fillRect(36, hy0 - 2, 572, hy1 - hy0 + 4);
      const shift = (1 - handleP) * -80, lim = 40 + handleP * 580;
      for (const [x, y, lt, gr] of hdots) {
        if (lt && x + shift < lim) disc(x + shift, y, hC2 * 0.46, ink);
        else if (gr) disc(x, y, 0.6, grid);
      }
    }
    meters.forEach((v, i) => {
      const n = Math.round(v / 100 * N * (mp ? ramp(mp[i] ?? 1) : 1));
      g.fillStyle = bg; g.fillRect(32, my(i) - 12, 576, 24);
      for (let k = 0; k < N; k++) disc(40 + pitch * (k + 0.5), my(i), 6, k < n ? ink : dim);
    });
    if (!st.minimal) {  // minimal: только сетка, имя и хендл — без точки-статуса и «доли»
      g.fillStyle = bg; g.fillRect(588, 28, 24, 24);
      disc(600, 40, 7, RED);  // точка-статус
      g.fillStyle = bg; g.fillRect(28, 522, 110, 28);
      for (let k = 0; k < 4; k++) disc(46 + k * 26, 536, 7, k === b ? (k === 0 ? RED : ink) : dim);  // доля
    }
    if (st.overlay) st.overlay(g, FW, FH, { bg, grid, ink, dim, red: RED, disc });
    g.globalAlpha = 1;
    screenTex.needsUpdate = true;
  }
  paint();
  let last = 0;
  const anim = (t) => { const b = still ? 0 : Math.floor(t * 2) % 4; if (b !== last) { last = b; paint({ beat: b }); } };
  anim.paint = paint;
  return anim;
}
async function drawScreen() {
  const sc = SC;
  if (MODE === "nothing") {
    try { await document.fonts.load(`800 40px ${NFONT}`, "AБЯЁ0"); await document.fonts.load(`32px ${HFONT}`, "@a_0"); } catch (e) { /* без веб-шрифта — системный моноширинный */ }
    const anim = drawNothing(sc);
    screenTex.needsUpdate = true;
    return anim;
  }
  if (MODE === "image" && sc.image) {
    const img = await loadImg(sc.image);
    fctx.fillStyle = "#0b0f0a"; fctx.fillRect(0, 0, 160, 144);
    if (img) {
      const fit = sc.fit === "contain" ? Math.min : Math.max;
      const k = fit(160 / img.naturalWidth, 144 / img.naturalHeight);
      const w = img.naturalWidth * k, h = img.naturalHeight * k;
      fctx.imageSmoothingEnabled = false;
      fctx.drawImage(img, (160 - w) / 2, (144 - h) / 2, w, h);
    }
    screenTex.needsUpdate = true;
    return null;
  }
  try { await document.fonts.load(`8px ${FONT}`, "AБЯЁ0"); } catch (e) { /* без веб-шрифта — системный моноширинный */ }
  const cur = drawDashboard(sc);
  screenTex.needsUpdate = true;
  return (t) => {  // мигающий курсор под последней строкой
    const show = Math.floor(t * 2) % 2 === 0;
    fctx.fillStyle = show ? cur.ink : cur.bg; fctx.fillRect(cur.x, cur.y, 6, 2);
    screenTex.needsUpdate = true;
  };
}

// ---------- управление ----------
let yaw = Number(QS.get("yaw")) || 0, pitch = Number(QS.get("pitch")) || 0, drag = null;
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function press(name) {
  const b = buttons[name]; if (!b) return;
  b.until = performance.now() + 240;
  host.dispatchEvent(new CustomEvent("gameboy-press", { detail: { button: name }, bubbles: true }));
}
canvas.addEventListener("pointerdown", (e) => {
  drag = { x: e.clientX, y: e.clientY, yaw, pitch, moved: 0, id: e.pointerId };
  canvas.setPointerCapture(e.pointerId); canvas.style.cursor = "grabbing";
});
canvas.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
  yaw = drag.yaw + dx * 0.01;
  if (e.pointerType === "mouse") pitch = Math.max(-0.9, Math.min(0.9, drag.pitch + dy * 0.01));
});
const release = (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  canvas.style.cursor = "grab";
  if (drag.moved < 6) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(hitMeshes, false)[0];
    if (hit) {
      if (hit.object.userData.button) press(hit.object.userData.button);
      else {
        const p = dpad.worldToLocal(hit.point.clone());
        if (Math.hypot(p.x, p.y) > 2) press(Math.abs(p.x) > Math.abs(p.y) ? (p.x > 0 ? "RIGHT" : "LEFT") : (p.y > 0 ? "UP" : "DOWN"));
      }
    }
  }
  drag = null;
};
canvas.addEventListener("pointerup", release);
canvas.addEventListener("pointercancel", release);
const KEYS = { ArrowUp: "UP", ArrowDown: "DOWN", ArrowLeft: "LEFT", ArrowRight: "RIGHT", z: "B", x: "A", Enter: "START", Shift: "SELECT" };
window.addEventListener("keydown", (e) => { if (KEYS[e.key]) press(KEYS[e.key]); });

// ---------- кадр ----------
function fit() {
  const w = host.clientWidth || 300, h = host.clientHeight || 400;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  camera.position.set(0, 0, Math.max(170 / (2 * half), 104 / (2 * half * camera.aspect)));
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
}
new ResizeObserver(fit).observe(host);
fit();
const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches || CFG.motion === false || QS.has("still");
let cursor = null;
function render(now) {
  const t = now / 1000;
  const sway = still ? 0 : 1;
  device.rotation.set(pitch - 0.06 + Math.sin(t * 0.45 + 1) * 0.05 * sway, yaw - 0.18 + Math.sin(t * 0.6) * 0.2 * sway, 0);
  device.position.y = -6 + Math.sin(t * 0.8) * 1.2 * sway;
  let tiltX = 0, tiltY = 0;
  for (const b of Object.values(buttons)) {
    const on = now < b.until;
    if (b.kind === "dpad") {
      b.arrow.material.emissiveIntensity = on ? 1.4 : 0;
      if (on) { tiltX = -Math.sign(b.tilt[1]) * 0.1; tiltY = Math.sign(b.tilt[0]) * 0.1; }
    } else {
      b.mesh.material.emissiveIntensity = on ? 0.55 : 0;
      b.mesh.position.z = b.rest - (on ? 1.1 : 0);
    }
  }
  dpad.rotation.set(tiltX, tiltY, 0);
  if (cursor) cursor(t);  // единственная анимация экрана: курсор строк или доля nothing
  renderer.render(scene, camera);
  requestAnimationFrame(render);
}

// управляемое время (time: "external"): без requestAnimationFrame, кадр рисуется только по запросу.
// Время приходит событием hf-seek (HyperFrames) или вызовом GAMEBOY_API.renderAt(t); режиссёр —
// window.GAMEBOY_DIRECTOR(t, api): ставит корпус, камеру, свет и экран (api.screen.paint) по времени.
const EXTERNAL = CFG.time === "external";
const api = { THREE, scene, camera, renderer, device, key, ambient, led, glow, dpad, buttons, W, H, FRONT, at, fit,
  screen: { paint: null, texture: screenTex }, renderAt: null };
function renderAt(t) {
  const dir = window.GAMEBOY_DIRECTOR;
  if (dir) dir(t, api);
  else { device.rotation.set(pitch - 0.06, yaw - 0.18, 0); device.position.y = -6; }
  renderer.render(scene, camera);
}
api.renderAt = renderAt;
window.GAMEBOY_API = api;

const ready = (async () => {
  const list = (CFG.stickers || []).slice(0, 8);
  const imgs = await Promise.all(list.map(async (s) => {
    if (s.image) { const im = await loadImg(s.image); return im && trimmed(im); }
    if (s.emoji) return trimmed(emojiCanvas(s.emoji));
    if (s.text) return textCanvas(String(s.text), s.bg || ACCENT, s.ink);
    return null;
  }));
  imgs.forEach((img, i) => { if (img) device.add(stickerMesh(img, list[i].spot || SPOTS[i], i, list[i].worn)); });
  cursor = await drawScreen();
  api.screen.paint = cursor && cursor.paint ? cursor.paint : null;
  window.GAMEBOY_READY = true;
  document.documentElement.dataset.gameboy = "ready";
})();
if (EXTERNAL) {
  window.__hf = window.__hf || {}; window.__hf.buildReady = window.__hf.buildReady || {};
  let isReady = false;
  window.__hf.buildReady["gameboy"] = ready.then(() => { isReady = true; renderAt(window.__hfThreeTime || 0); });
  // после готовности кадр рисуется синхронно в обработчике — захват видит уже нарисованный кадр
  window.addEventListener("hf-seek", (e) => { if (isReady) renderAt(e.detail.time); else ready.then(() => renderAt(e.detail.time)); });
} else requestAnimationFrame(render);
