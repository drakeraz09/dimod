import { TD, SLOT, NUM_SLOTS, bindingEpoch, bumpBindingEpoch } from "./core.js";
const BUILTIN_FONTS = ["Sans Serif", "Serif", "Handwriting", "Marker", "Curly", "Pixel", "Scratch", "Technological", "Bubbly", "Bits and Bytes", "Playful", "Arcade", "Archivo", "Archivo Black"];
const SHAPES = ["circle", "square", "star", "ring", "spark"];
const changes = new EventTarget();
let fontsRev = 0;
const changed = () => { bumpBindingEpoch(); changes.dispatchEvent(new Event("change")); };
const states = new Map();
const faces = new Set();

function stateFor(renderer, key) {
  let s = states.get(key);
  if (s && s.renderer === renderer && renderer._allSkins[s.skinId]) return s;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  canvas.reusable = false;
  s = { renderer, canvas, ctx: canvas.getContext("2d"), skinId: renderer.createBitmapSkin(canvas, 1, [0.5, 0.5]), key: "", rev: 0 };
  states.set(key, s);
  return s;
}
function upload(s, res, rc) {
  s.renderer.updateBitmapSkin(s.skinId, s.canvas, res, rc);
  s.rev++;
}
function resize(s, w, h) {
  const c = s.canvas;
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } else s.ctx.clearRect(0, 0, w, h);
}
function blank(s) {
  resize(s, 1, 1);
  upload(s, 1, [0.5, 0.5]);
}
const numOf = (pose, gi) => (k) => pose.num[gi * NUM_SLOTS + SLOT[k]];
const strOf = (compiled, pose, gi) => (k) => {
  const ov = pose.ovs && pose.ovs[gi];
  if (ov && ov.has(k)) return String(ov.get(k));
  const sm = compiled.groups[gi].str[k];
  const v = sm ? sm.sampleAny(pose.t) : null;
  return v === null || v === undefined ? TD[k].def : String(v);
};
const rgb = (n, a = 1) => `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
const mixColor = (a, b, k) => {
  const ch = (sh) => Math.round(((a >> sh) & 255) + ((((b >> sh) & 255) - ((a >> sh) & 255)) * k));
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
};
const hash = (n) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453123; return v - Math.floor(v); };

function projectFonts(runtime) {
  const out = BUILTIN_FONTS.map((name) => ({ name, family: `"${name}", sans-serif`, builtin: true }));
  const fm = runtime && runtime.fontManager;
  for (const f of fm ? fm.getFonts() : []) {
    if (f.data && !faces.has(f.data)) {
      faces.add(f.data);
      const face = new FontFace(f.name, f.data);
      document.fonts.add(face);
      face.load().then(() => { fontsRev++; changed(); }, () => {});
    }
    if (!out.some((o) => o.name === f.name)) out.push({ name: f.name, family: f.family });
  }
  const assets = runtime && runtime.dimodAssets;
  for (const a of assets ? assets.ofKind("font") : []) {
    const bytes = assets.bytes(a);
    if (!faces.has(bytes)) {
      faces.add(bytes);
      const face = new FontFace(a.name, bytes);
      document.fonts.add(face);
      face.load().then(() => { fontsRev++; changed(); }, () => {});
    }
    if (!out.some((o) => o.name === a.name)) out.push({ name: a.name, family: `"${a.name}", sans-serif` });
  }
  return out;
}

function wrapLines(ctx, text, max) {
  const lines = [];
  for (const para of text.split("\n")) {
    if (!(max > 0)) { lines.push(para); continue; }
    let line = "";
    for (const word of para.split(" ")) {
      const next = line ? line + " " + word : word;
      if (line && ctx.measureText(next).width > max) { lines.push(line); line = word; } else line = next;
    }
    lines.push(line);
  }
  return lines;
}
function drawText(s, runtime, compiled, pose, gi) {
  const n = numOf(pose, gi), str = strOf(compiled, pose, gi);
  const text = str("text"), align = str("textAlign"), fontName = str("font");
  const f = projectFonts(runtime).find((o) => o.name === fontName);
  const size = Math.max(1, n("fontSize"));
  const scale = Math.max(Math.abs(pose.world[gi * 5 + 3]), Math.abs(pose.world[gi * 5 + 4])) / 100;
  let res = Math.min(4, Math.max(2, Math.ceil(scale * 2)));
  const style = `${n("textItalic") ? "italic " : ""}${n("textBold") ? "bold " : ""}`;
  const family = f ? f.family : `"${fontName}", sans-serif`;
  const key = [text, style, family, size, align, n("textColor"), n("lineHeight"), n("letterSpacing"), n("textWrap"), res, fontsRev].join("|");
  if (s.key === key) return;
  s.key = key;
  const ctx = s.ctx;
  for (let tries = 0; tries < 2; tries++) {
    const font = `${style}${size * res}px ${family}`;
    ctx.font = font;
    ctx.letterSpacing = `${n("letterSpacing") * res}px`;
    const lines = wrapLines(ctx, text, n("textWrap") * res);
    const lh = size * res * Math.max(0, n("lineHeight")) / 100;
    const pad = Math.ceil(size * res * 0.35);
    const w = Math.ceil(Math.max(1, ...lines.map((l) => ctx.measureText(l).width))) + pad * 2;
    const h = Math.ceil(lh * (lines.length - 1) + size * res) + pad * 2;
    if (Math.max(w, h) > 4096 && tries === 0) { res *= 4096 / Math.max(w, h); continue; }
    resize(s, Math.min(4096, w), Math.min(4096, h));
    ctx.font = font;
    ctx.letterSpacing = `${n("letterSpacing") * res}px`;
    ctx.fillStyle = rgb(n("textColor"));
    ctx.textBaseline = "middle";
    ctx.textAlign = align === "left" || align === "right" ? align : "center";
    const x = align === "left" ? pad : align === "right" ? w - pad : w / 2;
    lines.forEach((l, i) => ctx.fillText(l, x, pad + size * res / 2 + lh * i));
    upload(s, res, [x / res, h / 2 / res]);
    return;
  }
}

function star(ctx, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(Math.sin(a) * rr, -Math.cos(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
}
function drawParticles(s, runtime, compiled, pose, gi) {
  const n = numOf(pose, gi), str = strOf(compiled, pose, gi);
  const t = pose.t, rate = Math.max(0, n("pRate")), life = Math.max(0.01, n("pLife"));
  const keys = ["pSpeed", "pDir", "pSpread", "pGravity", "pSize", "pSizeEnd", "pColor", "pColorEnd", "pAlphaEnd", "pSpin", "pAreaW", "pAreaH", "pSeed", "pPrewarm"];
  const shape = str("pShape");
  const key = `${t}|${rate}|${life}|${shape}|${keys.map(n).join(",")}`;
  if (s.key === key) return;
  s.key = key;
  const [speed, dir, spread, grav, size0, size1, col0, col1, alpha1, spin, aw, ah, seed, prewarm] = keys.map(n);
  const parts = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  if (rate > 0 && Number.isFinite(t)) {
    const last = Math.floor(t * rate);
    let first = Math.ceil((t - life) * rate);
    if (!prewarm) first = Math.max(0, first);
    for (let i = Math.max(first, last - 3000); i <= last; i++) {
      const r = (k) => hash(i * 7.31 + k * 13.7 + seed * 101.3);
      const age = t - i / rate, lf = life * (0.7 + 0.3 * r(1));
      if (age < 0 || age >= lf) continue;
      const k = age / lf, a = ((dir + (r(2) - 0.5) * spread) * Math.PI) / 180, v = speed * (0.6 + 0.8 * r(3));
      const x = (r(4) - 0.5) * aw + Math.sin(a) * v * age;
      const y = (r(5) - 0.5) * ah - Math.cos(a) * v * age + 0.5 * grav * age * age;
      const sz = Math.max(0, size0 + (size1 - size0) * k);
      const alpha = Math.max(0, Math.min(1, 1 + (alpha1 / 100 - 1) * k));
      if (sz <= 0 || alpha <= 0) continue;
      const vx = Math.sin(a) * v, vy = -Math.cos(a) * v + grav * age;
      parts.push({ x, y, sz, alpha, color: mixColor(col0, col1, k), rot: ((r(6) * 360 + spin * age) * Math.PI) / 180, dir: Math.atan2(vy, vx) });
      const ext = shape === "spark" ? sz * 1.5 : sz;
      x0 = Math.min(x0, x - ext); y0 = Math.min(y0, y - ext); x1 = Math.max(x1, x + ext); y1 = Math.max(y1, y + ext);
    }
  }
  if (!parts.length) return blank(s);
  const res = Math.min(2, 4096 / Math.max(x1 - x0 + 4, y1 - y0 + 4));
  resize(s, Math.ceil((x1 - x0) * res) + 4, Math.ceil((y1 - y0) * res) + 4);
  const ctx = s.ctx;
  for (const p of parts) {
    ctx.setTransform(res, 0, 0, res, (p.x - x0) * res + 2, (p.y - y0) * res + 2);
    ctx.globalAlpha = p.alpha;
    ctx.fillStyle = ctx.strokeStyle = rgb(p.color);
    const r = p.sz / 2;
    if (shape === "square") { ctx.rotate(p.rot); ctx.fillRect(-r, -r, p.sz, p.sz); } else if (shape === "star") { ctx.rotate(p.rot); star(ctx, r * 1.3); } else if (shape === "ring") {
      ctx.lineWidth = Math.max(0.5, p.sz * 0.18);
      ctx.beginPath(); ctx.arc(0, 0, Math.max(0.1, r - ctx.lineWidth / 2), 0, Math.PI * 2); ctx.stroke();
    } else if (shape === "spark") {
      ctx.rotate(p.dir);
      ctx.lineWidth = Math.max(0.5, p.sz * 0.3);
      ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(-p.sz * 1.5, 0); ctx.lineTo(p.sz * 0.5, 0); ctx.stroke();
    } else { ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  upload(s, res, [-x0 + 2 / res, -y0 + 2 / res]);
}

let sleeper = 0;
function paintMedia(s, src, w, h, compiled) {
  if (!(w > 0 && h > 0)) return;
  const f = Math.min(1, 2048 / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * f)), ch = Math.max(1, Math.round(h * f));
  resize(s, cw, ch);
  s.ctx.drawImage(src, 0, 0, cw, ch);
  const res = Math.max(1, w / compiled.width, h / compiled.height) * f;
  upload(s, res, [cw / res / 2, ch / res / 2]);
}
function drawMedia(s, runtime, compiled, pose, gi) {
  const n = numOf(pose, gi), str = strOf(compiled, pose, gi);
  const assets = runtime.dimodAssets;
  const name = str("mediaAsset");
  const a = name && assets ? assets.byRef(name) : null;
  if (!a || (a.kind !== "image" && a.kind !== "video")) {
    if (s.key !== "none") { s.key = "none"; blank(s); }
    return;
  }
  const id = `${a.id}|${a.size}`;
  if (s.elFor !== id) {
    if (s.el && s.el.pause) s.el.pause();
    const el = (s.el = document.createElement(a.kind === "video" ? "video" : "img"));
    s.elFor = id;
    s.key = "";
    if (a.kind === "video") {
      el.muted = true;
      el.playsInline = true;
      el.preload = "auto";
      el.addEventListener("loadeddata", changed);
      el.addEventListener("seeked", changed);
    } else el.onload = changed;
    el.src = assets.url(a);
  }
  const el = s.el;
  if (a.kind === "image") {
    if (!el.complete || !el.naturalWidth || s.key === id) return;
    s.key = id;
    return paintMedia(s, el, el.naturalWidth, el.naturalHeight, compiled);
  }
  const speed = n("mediaSpeed") / 100, dur = el.duration;
  let want = n("mediaTime") + pose.t * speed;
  if (Number.isFinite(dur) && dur > 0) want = n("mediaLoop") ? ((want % dur) + dur) % dur : Math.min(Math.max(0, want), dur - 0.001);
  const now = performance.now();
  const moving = s.lastWant !== undefined && Math.abs(want - s.lastWant) > 1e-6 && now - s.lastAt < 250 && speed > 0;
  s.lastWant = want;
  s.lastAt = now;
  if (el.readyState >= 1 && Number.isFinite(want)) {
    if (moving) {
      const rate = Math.min(16, Math.max(0.0625, speed));
      if (Math.abs(el.playbackRate - rate) > 1e-3) el.playbackRate = rate;
      if (el.paused) el.play().catch(() => {});
      if (Math.abs(el.currentTime - want) > 0.3) el.currentTime = want;
    } else {
      if (!el.paused) el.pause();
      if (Math.abs(el.currentTime - want) > 0.02 && !el.seeking) el.currentTime = want;
    }
  }
  sleeper ||= setInterval(() => {
    const t = performance.now();
    for (const st of states.values()) if (st.el && st.el.pause && !st.el.paused && t - st.lastAt > 500) st.el.pause();
  }, 1000);
  if (el.readyState < 2) return;
  const key = `${id}|${el.currentTime}`;
  if (s.key === key) return;
  s.key = key;
  paintMedia(s, el, el.videoWidth, el.videoHeight, compiled);
}

const drawers = { text: drawText, particles: drawParticles, media: drawMedia };
function kindBinding(runtime, compiled, g) {
  const renderer = runtime && runtime.renderer;
  if (!renderer || !drawers[g.kind]) return null;
  const s = stateFor(renderer, `${compiled.id}|${g.name}|${g.kind}`);
  const costume = { name: g.kind, skinId: s.skinId, dataFormat: "svg", bitmapResolution: 1, assetId: "", get rev() { return s.rev; }, dyn: (c, pose, gi) => drawers[g.kind](s, runtime, c, pose, gi) };
  return { epoch: bindingEpoch(), sprite: { name: g.name, costumes: [costume] }, costumes: [costume], count: 1, byName: new Map([[g.kind, 0]]), byLowerName: new Map([[g.kind, 0]]), byAsset: new Map(), names: [g.kind], assetIds: [""], drawn: true };
}

async function toWoff(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sig = v.getUint32(0);
  if (sig === 0x774f4646) return { data: bytes, format: "woff" };
  if (sig === 0x774f4632) return { data: bytes, format: "woff2" };
  if (sig !== 0x00010000 && sig !== 0x4f54544f && sig !== 0x74727565) throw new Error("That's not a TTF, OTF or WOFF font");
  const count = v.getUint16(4);
  const tables = [];
  for (let i = 0; i < count; i++) {
    const o = 12 + i * 16, off = v.getUint32(o + 8), len = v.getUint32(o + 12);
    const raw = bytes.subarray(off, off + len);
    const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
    tables.push({ tag: v.getUint32(o), sum: v.getUint32(o + 4), len, data: z.length < len ? z : raw });
  }
  tables.sort((a, b) => a.tag - b.tag);
  const pad4 = (x) => Math.ceil(x / 4) * 4;
  let size = 44 + 20 * count, sfnt = 12 + 16 * count;
  for (const t of tables) { t.off = size = pad4(size); size += t.data.length; sfnt += pad4(t.len); }
  size = pad4(size);
  const out = new Uint8Array(size), w = new DataView(out.buffer);
  w.setUint32(0, 0x774f4646); w.setUint32(4, sig); w.setUint32(8, size); w.setUint16(12, count); w.setUint32(16, sfnt); w.setUint16(20, 1);
  tables.forEach((t, i) => {
    const o = 44 + i * 20;
    w.setUint32(o, t.tag); w.setUint32(o + 4, t.off); w.setUint32(o + 8, t.data.length); w.setUint32(o + 12, t.len); w.setUint32(o + 16, t.sum);
    out.set(t.data, t.off);
  });
  return { data: out, format: "woff" };
}
async function addFontFiles(runtime, files) {
  const fm = runtime.fontManager, storage = runtime.storage;
  const added = [];
  for (const f of files) {
    const { data, format } = await toWoff(new Uint8Array(await f.arrayBuffer()));
    const name = fm.getSafeName(f.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim() || "Font");
    fm.addCustomFont(name, "sans-serif", storage.createAsset(storage.AssetType.Font, format, data, null, true));
    added.push(name);
  }
  runtime.emitProjectChanged();
  return added;
}
const icon = (body) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">${body}</svg>`)}`;
const KIND_ICONS = {
  text: icon('<text x="20" y="30" font-size="28" font-family="serif" font-weight="bold" text-anchor="middle" fill="#855cd6">T</text>'),
  particles: icon('<g fill="#ff9f1a"><circle cx="12" cy="26" r="5"/><circle cx="24" cy="14" r="4"/><circle cx="30" cy="27" r="3"/><circle cx="17" cy="9" r="2.5"/><circle cx="31" cy="8" r="2"/></g>'),
  media: icon('<rect x="5" y="9" width="30" height="22" rx="3" fill="none" stroke="#3eb0eb" stroke-width="3"/><path d="M17 14l9 6-9 6z" fill="#3eb0eb"/>'),
};
const PARTS_MIME = "application/x-dimod-anim-parts";
export { PARTS_MIME, BUILTIN_FONTS, KIND_ICONS, SHAPES, addFontFiles, changes, kindBinding, projectFonts, toWoff };
