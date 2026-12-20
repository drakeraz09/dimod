import paper from '@turbowarp/paper';

const SVG_NS = 'http://www.w3.org/2000/svg';
const mulberry = seed => {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
};
const lattice = (rand, n) => {
    const g = Array.from({length: n * n}, () => (rand() * 2) - 1);
    const at = (i, j) => g[(((j % n) + n) % n * n) + (((i % n) + n) % n)];
    const s = t => t * t * (3 - (2 * t));
    return (u, v) => {
        const x = u * n;
        const y = v * n;
        const i = Math.floor(x);
        const j = Math.floor(y);
        const fx = s(x - i);
        const fy = s(y - j);
        return (((at(i, j) * (1 - fx)) + (at(i + 1, j) * fx)) * (1 - fy)) +
            (((at(i, j + 1) * (1 - fx)) + (at(i + 1, j + 1) * fx)) * fy);
    };
};
const n1 = v => String(Math.round(v * 10) / 10).replace(/^(-?)0\./, '$1.');
const pair = (x, y) => `${n1(x)}${n1(y)[0] === '-' ? '' : ' '}${n1(y)}`;

const GRAINS = {
    chalk: {name: 'Chalk', T: 96, base: 1, amp: 0.22, field: 5, ang: 12, rough: 0.35,
        sets: [[0, 1.3, 430, 0.9, 1.6], [0, 2.2, 150, 1.5, 1.6], [0, 3.2, 34, 2, 1.6]]},
    pencil: {name: 'Pencil', T: 64, base: 0.55, amp: 0.1, field: 6, ang: 25, tilt: 35, rough: 0.12,
        sets: [[1, 1.1, 280, 0.9, 1], [0, 1, 330, 1.4, 1], [1, 1.7, 50, 1.6, 1]]},
    charcoal: {name: 'Charcoal', T: 112, base: 1, amp: 0.3, field: 4, ang: 180, rough: 0.5,
        sets: [[0, 1.5, 360, 1.2, 2], [0, 2.8, 130, 2.6, 2], [0, 4.6, 36, 3.4, 2]]},
    crayon: {name: 'Crayon', T: 104, base: 1, amp: 0.25, field: 5, ang: 4, rough: 0.3,
        sets: [[0, 1.1, 300, 4.5, 1.6], [0, 1.9, 120, 7, 1.6], [0, 0.8, 200, 2.5, 1]]},
    sponge: {name: 'Sponge', T: 96, base: 1, amp: 0.15, field: 4, ang: 180, rough: 0.25,
        sets: [[0, 2.4, 130, 0, 1], [0, 4.2, 60, 0.4, 1], [0, 6.5, 18, 0.6, 1]]},
    grain: {name: 'Grain', T: 48, base: 0.75, amp: 0.1, field: 4, ang: 0, rough: 0.08,
        sets: [[0, 0.9, 380, 0, 1], [1, 0.9, 180, 0, 1]]}
};
const SECOND = [-1.31, 0, 0, 1.17, 37.3, 19.1];
const built = new Map();
const grainOf = key => {
    let out = built.get(key);
    if (out) return out;
    const g = GRAINS[key];
    const T = g.T;
    const rand = mulberry(key.split('').reduce((h, c) => ((h * 31) + c.charCodeAt(0)) >>> 0, 9));
    const f1 = lattice(rand, g.field);
    const f2 = lattice(rand, g.field * 2);
    const field = (u, v) => Math.max(0, Math.min(1, 0.6 + (g.amp * (f1(u, v) + (0.5 * f2(u, v))))));
    const layers = g.sets.map(([ink, w, count, len, pow]) => {
        let d = 'M0 0';
        let cx = 0;
        let cy = 0;
        let made = 0;
        let tries = 0;
        const want = Math.round(count * 0.55);
        while (made < want && tries++ < want * 60) {
            const x = rand() * T;
            const y = rand() * T;
            if (rand() > Math.pow(field(x / T, y / T), pow)) continue;
            made++;
            const a = ((g.tilt || 0) + (((rand() * 2) - 1) * g.ang)) * Math.PI / 180;
            const l = len * (0.4 + (rand() * 0.9));
            const dx = Math.round(Math.cos(a) * l * 10);
            const dy = Math.round(Math.sin(a) * l * 10);
            const r = w + ((Math.abs(dx) + Math.abs(dy)) / 10);
            for (const ox of [0, -T, T]) {
                for (const oy of [0, -T, T]) {
                    const px = x + ox;
                    const py = y + oy;
                    if ((ox || oy) && !(px > -r && py > -r && px < T + r && py < T + r)) continue;
                    const rx = Math.round(px * 10);
                    const ry = Math.round(py * 10);
                    d += `m${pair((rx - cx) / 10, (ry - cy) / 10)}${dx || dy ? `l${pair(dx / 10, dy / 10)}` : 'h0'}`;
                    cx = rx + dx;
                    cy = ry + dy;
                }
            }
        }
        return {ink, w, d};
    });
    out = {T, base: Math.sqrt(g.base), rough: g.rough, layers};
    built.set(key, out);
    return out;
};
const getGrains = () => Object.keys(GRAINS).map(key => ({key, name: GRAINS[key].name}));
const isGrain = key => Object.prototype.hasOwnProperty.call(GRAINS, key);

const texOf = item => {
    const x = item && item._data && item._data.dimodTex;
    return x && isGrain(x.t) && Array.isArray(x.m) && x.m.length === 6 ? x : null;
};
const sizeOf = m => Math.sqrt(Math.abs((m[0] * m[3]) - (m[1] * m[2]))) || 1;
const setTexture = (item, key, size) => {
    if (!item) return;
    if (!item.data) item.data = {};
    const old = texOf(item);
    if (!key || !isGrain(key)) {
        if (!old) return;
        delete item.data.dimodTex;
    } else if (old && !size) {
        item.data.dimodTex = {t: key, m: old.m.slice()};
    } else {
        const k = (size || 1) / (old ? sizeOf(old.m) : 1);
        const m = old ? old.m.map((v, i) => (i < 4 ? v * k : v)) : [size || 1, 0, 0, size || 1, 0, 0];
        item.data.dimodTex = {t: key, m};
    }
    item._changed(65);
};
const textureSize = item => {
    const x = texOf(item);
    return x ? sizeOf(x.m) : null;
};

const originalTransform = paper.Item.prototype.transform;
paper.Item.prototype.transform = function (matrix, applyRecursively, setApplyMatrix) {
    const x = texOf(this);
    if (x && this._canApplyMatrix) {
        const turn = matrix && !matrix.isIdentity() ? matrix : null;
        const applies = setApplyMatrix || (this._applyMatrix && (turn || !this._matrix.isIdentity()));
        const full = applies && (turn ? this._matrix.clone().prepend(turn) : this._matrix);
        if (full && !full.isIdentity()) {
            const [a, b, c, d, e, f] = x.m;
            x.m = [
                (full.a * a) + (full.c * b), (full.b * a) + (full.d * b),
                (full.a * c) + (full.c * d), (full.b * c) + (full.d * d),
                (full.a * e) + (full.c * f) + full.tx, (full.b * e) + (full.d * f) + full.ty
            ];
        }
    }
    return originalTransform.call(this, matrix, applyRecursively, setApplyMatrix);
};

const tiles = new Map();
const tileFor = (key, scale) => {
    const g = grainOf(key);
    const bucket = Math.pow(2, Math.round(Math.log2(Math.max(scale, 1e-3)) * 2) / 2);
    const N = Math.max(16, Math.min(2048, Math.round(g.T * bucket)));
    const id = `${key}:${N}`;
    let tile = tiles.get(id);
    if (tile) return tile;
    const canvas = document.createElement('canvas');
    canvas.width = N;
    canvas.height = N;
    const x = canvas.getContext('2d');
    x.scale(N / g.T, N / g.T);
    x.fillStyle = `rgba(255,255,255,${g.base})`;
    x.fillRect(0, 0, g.T, g.T);
    x.lineCap = 'round';
    for (const layer of g.layers) {
        x.strokeStyle = layer.ink ? '#fff' : '#000';
        x.lineWidth = layer.w;
        x.stroke(new Path2D(layer.d));
    }
    const image = x.getImageData(0, 0, N, N);
    const p = image.data;
    for (let i = 0; i < p.length; i += 4) {
        p[i + 3] = p[i] * p[i + 3] / 255;
        p[i] = 0;
        p[i + 1] = 0;
        p[i + 2] = 0;
    }
    x.putImageData(image, 0, 0);
    if (tiles.size > 24) tiles.delete(tiles.keys().next().value);
    tile = {canvas, N, T: g.T};
    tiles.set(id, tile);
    return tile;
};
let suspended = 0;
const scratches = new Map();
const scratchFor = (w, h) => {
    const bw = Math.max(64, 1 << Math.ceil(Math.log2(w)));
    const bh = Math.max(64, 1 << Math.ceil(Math.log2(h)));
    const key = `${bw}x${bh}`;
    let canvas = scratches.get(key);
    if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.width = bw;
        canvas.height = bh;
        if (scratches.size > 10) scratches.clear();
        scratches.set(key, canvas);
    }
    return canvas;
};
const masked = (ctx, x, draw) => {
    const t = ctx.getTransform();
    const canvas = ctx.canvas;
    const b = x.bounds;
    let x0 = 0;
    let y0 = 0;
    let x1 = canvas.width;
    let y1 = canvas.height;
    if (b) {
        const xs = [];
        const ys = [];
        for (const [px, py] of [[b.left, b.top], [b.right, b.top], [b.left, b.bottom], [b.right, b.bottom]]) {
            xs.push((t.a * px) + (t.c * py) + t.e);
            ys.push((t.b * px) + (t.d * py) + t.f);
        }
        x0 = Math.max(x0, Math.floor(Math.min(...xs)) - 2);
        y0 = Math.max(y0, Math.floor(Math.min(...ys)) - 2);
        x1 = Math.min(x1, Math.ceil(Math.max(...xs)) + 2);
        y1 = Math.min(y1, Math.ceil(Math.max(...ys)) + 2);
    }
    const w = x1 - x0;
    const h = y1 - y0;
    if (w <= 0 || h <= 0) return;
    const scratch = scratchFor(w, h);
    const s = scratch.getContext('2d');
    s.setTransform(1, 0, 0, 1, 0, 0);
    s.globalCompositeOperation = 'source-over';
    s.globalAlpha = 1;
    s.clearRect(0, 0, w, h);
    s.setTransform(t.a, t.b, t.c, t.d, t.e - x0, t.f - y0);
    suspended++;
    try {
        draw(s, x0, y0);
    } finally { suspended--; }
    const m = new DOMMatrix([t.a, t.b, t.c, t.d, t.e - x0, t.f - y0]).multiply(new DOMMatrix(x.tex.m));
    const tile = tileFor(x.tex.t, Math.sqrt(Math.abs((m.a * m.d) - (m.b * m.c))));
    s.setTransform(1, 0, 0, 1, 0, 0);
    s.globalCompositeOperation = 'destination-in';
    if (!tile.pattern) tile.pattern = s.createPattern(tile.canvas, 'repeat');
    const pattern = tile.pattern;
    for (const layer of [m, m.multiply(new DOMMatrix(SECOND))]) {
        pattern.setTransform(layer.scale(tile.T / tile.N));
        s.fillStyle = pattern;
        s.fillRect(0, 0, w, h);
    }
    s.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(scratch, 0, 0, w, h, x0, y0, w, h);
    ctx.restore();
};
const texKey = item => {
    const x = !(item instanceof paper.Group) && (!item._blendMode || item._blendMode === 'normal') && texOf(item);
    return x ? `${x.t}|${x.m.join(',')}` : null;
};
const drawRun = (ctx, items, param) => {
    let bounds = null;
    for (const item of items) bounds = bounds ? bounds.unite(item.strokeBounds) : item.strokeBounds;
    masked(ctx, {tex: texOf(items[0]), bounds}, (s, x0, y0) => {
        const pr = param.pixelRatio || 1;
        const inner = param.extend({offset: (param.offset || new paper.Point(0, 0)).add(x0 / pr, y0 / pr)});
        for (const item of items) item.draw(s, inner);
    });
};
const wrapDraw = Klass => {
    const original = Klass.prototype._draw;
    Klass.prototype._draw = function (ctx, param, viewMatrix, strokeMatrix) {
        const tex = !suspended && !param.clip && !param.dontStart && !param.dontFinish && texOf(this);
        if (!tex || strokeMatrix || typeof ctx.getTransform !== 'function') {
            return original.call(this, ctx, param, viewMatrix, strokeMatrix);
        }
        const plain = this._matrix.isIdentity() && !(this instanceof paper.Shape);
        masked(ctx, {tex, bounds: plain ? this.getStrokeBounds() :
            this.getInternalBounds().expand((this.getStrokeWidth() * 2) + 2)},
        s => original.call(this, s, param, viewMatrix, strokeMatrix));
    };
};
let installed = false;
const installTextures = () => {
    if (installed) return;
    installed = true;
    wrapDraw(paper.Path);
    wrapDraw(paper.CompoundPath);
    wrapDraw(paper.Shape);
};

const num = v => String(Math.round(v * 1000) / 1000);
const pending = new Map();
const maskId = x => {
    const m = x.m.map(num);
    const key = `${x.t}|${m.join(',')}`;
    let id = pending.get(key);
    if (!id) {
        id = `dtm-${x.t}-${pending.size}`;
        pending.set(key, id);
    }
    return id;
};
const textureOnExport = (item, node) => {
    const x = texOf(item);
    if (!x || !node.setAttribute) return node;
    node.setAttribute('data-dimod-tex', JSON.stringify({t: x.t, m: x.m.map(v => Math.round(v * 1000) / 1000)}));
    node.setAttribute('mask', `url(#${maskId(x)})`);
    return node;
};
const textureOnImport = (node, item) => {
    const raw = node.getAttribute && node.getAttribute('data-dimod-tex');
    if (!raw || !item) return item;
    try {
        const x = JSON.parse(raw);
        if (isGrain(x.t) && Array.isArray(x.m) && x.m.length === 6 && x.m.every(isFinite)) {
            if (!item.data) item.data = {};
            item.data.dimodTex = {t: x.t, m: x.m.map(Number)};
        }
    } catch (e) {
    }
    return item;
};
const huge = el => {
    el.setAttribute('x', '-99999');
    el.setAttribute('y', '-99999');
    el.setAttribute('width', '199998');
    el.setAttribute('height', '199998');
    return el;
};
const el = (name, attrs) => {
    const node = document.createElementNS(SVG_NS, name);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    return node;
};
const grainPattern = key => {
    const g = grainOf(key);
    const pattern = el('pattern', {id: `dtg-${key}`, patternUnits: 'userSpaceOnUse', width: g.T, height: g.T});
    pattern.appendChild(el('rect', Object.assign({width: g.T, height: g.T, fill: '#fff'},
        g.base < 1 ? {'fill-opacity': g.base} : {})));
    for (const layer of g.layers) {
        pattern.appendChild(el('path', {'fill': 'none', 'stroke': layer.ink ? '#fff' : '#000', 'stroke-width': layer.w,
            'stroke-linecap': 'round', 'd': layer.d}));
    }
    return pattern;
};
const extraDefs = new Map();
const addDef = (id, make) => { if (!extraDefs.has(id)) extraDefs.set(id, make()); };
const injectDefs = root => {
    if (!pending.size && !extraDefs.size) return;
    let defs = null;
    for (const child of root.childNodes) if (child.nodeName === 'defs') defs = child;
    if (!defs) {
        defs = el('defs', {});
        root.insertBefore(defs, root.firstChild);
    }
    const grains = new Set();
    pending.forEach((id, key) => {
        const [t, m] = key.split('|');
        grains.add(t);
        const mask = huge(el('mask', {'id': id, 'maskUnits': 'userSpaceOnUse', 'color-interpolation': 'sRGB'}));
        mask.appendChild(huge(el('rect', {fill: `url(#dtg-${t})`, mask: `url(#dtl-${t})`, transform: `matrix(${m.split(',').join(' ')})`})));
        defs.appendChild(mask);
    });
    grains.forEach(t => {
        defs.appendChild(grainPattern(t));
        const second = huge(el('mask', {'id': `dtl-${t}`, 'maskUnits': 'userSpaceOnUse', 'color-interpolation': 'sRGB'}));
        second.appendChild(huge(el('rect', {fill: `url(#dtg-${t})`, transform: `matrix(${SECOND.join(' ')})`})));
        defs.appendChild(second);
    });
    extraDefs.forEach(node => defs.appendChild(node));
    pending.clear();
    extraDefs.clear();
};
const wrapProject = paper.Project.prototype.exportSVG;
paper.Project.prototype.exportSVG = function (options) {
    pending.clear();
    extraDefs.clear();
    const node = wrapProject.call(this, Object.assign({}, options, {asString: false}));
    injectDefs(node);
    return options && options.asString ? new XMLSerializer().serializeToString(node) : node;
};
const wrapItem = paper.Item.prototype.exportSVG;
paper.Item.prototype.exportSVG = function (options) {
    pending.clear();
    extraDefs.clear();
    const node = wrapItem.call(this, Object.assign({}, options, {asString: false}));
    if (extraDefs.size && node && node.nodeName === 'g') {
        const defs = el('defs', {});
        extraDefs.forEach(def => defs.appendChild(def));
        node.insertBefore(defs, node.firstChild);
    }
    if (node && node.querySelectorAll) {
        const all = [node, ...node.querySelectorAll('[mask]')];
        all.forEach(n => n.getAttribute && /^url\(#dt/.test(n.getAttribute('mask') || '') && n.removeAttribute('mask'));
    }
    pending.clear();
    extraDefs.clear();
    return options && options.asString ? new XMLSerializer().serializeToString(node) : node;
};
const grainIcon = key => {
    const g = grainOf(key);
    const T = g.T;
    const s = 40 / T;
    const holes = g.layers.map(l => `<path fill="none" stroke="${l.ink ? '#fff' : '#000'}" stroke-width="${l.w}" ` +
        `stroke-linecap="round" d="${l.d}"/>`).join('');
    return `data:image/svg+xml,${encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><defs><pattern id="p" patternUnits="userSpaceOnUse" ` +
        `width="${T}" height="${T}" patternTransform="scale(${s * 4})"><rect width="${T}" height="${T}" fill="#fff" ` +
        `fill-opacity="${g.base}"/>${holes}</pattern><mask id="m"><rect width="40" height="40" fill="url(#p)"/></mask></defs>` +
        `<circle cx="20" cy="20" r="19" fill="#575e75" mask="url(#m)"/></svg>`)}`;
};
const roughness = key => (isGrain(key) ? GRAINS[key].rough : 0);

export {addDef, drawRun, getGrains, grainIcon, installTextures, isGrain, masked, roughness, setTexture, texOf, textureOnExport,
    textureOnImport, textureSize, texKey};
