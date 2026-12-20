import paper from '@turbowarp/paper';
import Modes from '../lib/modes';
import {getPaintingLayer} from './store';
import {drawRun, texKey} from './texture';
const addSegments = (p2d, path) => {
    const segments = path._segments;
    const length = segments.length;
    if (!length) return;
    let prevX;
    let prevY;
    let outX;
    let outY;
    let first = true;
    const add = segment => {
        const point = segment._point;
        const curX = point._x;
        const curY = point._y;
        if (first) { p2d.moveTo(curX, curY); first = false; } else {
            const handleIn = segment._handleIn;
            const inX = curX + handleIn._x;
            const inY = curY + handleIn._y;
            if (inX === curX && inY === curY && outX === prevX && outY === prevY) { p2d.lineTo(curX, curY); } else { p2d.bezierCurveTo(outX, outY, inX, inY, curX, curY); }
        }
        prevX = curX;
        prevY = curY;
        const handleOut = segment._handleOut;
        outX = prevX + handleOut._x;
        outY = prevY + handleOut._y;
    };
    for (let i = 0; i < length; i++) add(segments[i]);
    if (path._closed) { add(segments[0]); p2d.closePath(); }
};
const pathFor = item => {
    let p2d = item.__dimodPath2D;
    if (p2d) return p2d;
    p2d = new Path2D();
    if (item instanceof paper.CompoundPath) {
        for (const child of item._children) {
            if (!child._matrix.isIdentity()) return null;
            addSegments(p2d, child);
        }
    } else { addSegments(p2d, item); }
    Object.defineProperty(item, '__dimodPath2D', {value: p2d, writable: true, configurable: true});
    return p2d;
};
const forget = item => {
    if (item.__dimodPath2D) item.__dimodPath2D = null;
};
const wrapChanged = Klass => {
    const original = Klass.prototype._changed;
    Klass.prototype._changed = function (flags, ...rest) {
        if (flags & 0xA) {
            forget(this);
            const parent = this._parent;
            if (parent instanceof paper.CompoundPath) forget(parent);
        }
        return original.call(this, flags, ...rest);
    };
};
wrapChanged(paper.Path);
wrapChanged(paper.CompoundPath);
const paint = (item, ctx, param, viewMatrix, strokeMatrix, p2d) => {
    const style = item.getStyle();
    const hasFill = style.hasFill();
    const hasStroke = style.hasStroke();
    if (!hasFill && !hasStroke) return;
    item._setStyles(ctx, param, viewMatrix, strokeMatrix);
    if (hasFill) { ctx.fill(p2d, style.getFillRule()); ctx.shadowColor = 'rgba(0,0,0,0)'; }
    if (hasStroke) ctx.stroke(p2d);
};
const usable = (item, param, strokeMatrix) => !param.clip && !param.dontStart && !param.dontFinish &&
    !strokeMatrix && !(item._data && (item._data.dimodProfile || (item._data.dimodLine && item._data.dimodLine.type === 'BRUSH'))) && !window.__dimodNoPath2D;
const wrapDraw = Klass => {
    const original = Klass.prototype._draw;
    Klass.prototype._draw = function (ctx, param, viewMatrix, strokeMatrix) {
        if (!usable(this, param, strokeMatrix)) return original.call(this, ctx, param, viewMatrix, strokeMatrix);
        if (this instanceof paper.CompoundPath ? !this._children.length : !this._segments.length) return;
        const p2d = pathFor(this);
        if (!p2d) return original.call(this, ctx, param, viewMatrix, strokeMatrix);
        paint(this, ctx, param, viewMatrix, strokeMatrix, p2d);
    };
};
wrapDraw(paper.Path);
wrapDraw(paper.CompoundPath);
const path2dDraw = null;
const MIN_STATIC = 24;
const GIVE_UP_AFTER = 2;
const VIEW_SETTLE_MS = 140;
const PARTIAL_LIMIT = 0.5;
const SLOW_LIVE_MS = 10;
let changeVersion = 0;
let mark = null;
let staticDirty = true;
let pressed = false;
let pressLength = null;
let liveFrom = null;
const rootIn = (item, layer) => {
    let node = item;
    while (node && node._parent !== layer) node = node._parent;
    return node;
};
const MARK_LIMIT = 4096;
const noteContentChange = (item, flags) => {
    if (item instanceof paper.Layer) {
        if (item === mark.layer && !(flags & 2)) mark.dirty = true;
        return;
    }
    let root = item;
    while (root._parent && !(root._parent instanceof paper.Layer)) root = root._parent;
    if (mark.roots.size >= MARK_LIMIT) mark.dirty = true;
    else mark.roots.add(root);
};
const originalChanged = paper.Project.prototype._changed;
paper.Project.prototype._changed = function (flags, item) {
    const layer = item ? (item instanceof paper.Layer ? item : item.getLayer()) : null;
    if (!item || !(item._guide || (layer && layer.data && layer.data.isGuideLayer))) changeVersion++;
    if (item && layer && layer.data && layer.data.isPaintingLayer) {
        if (item === layer) {
            if ((flags & 1) && !(flags & 2)) staticDirty = true;
        } else {
            const root = rootIn(item, layer);
            if (root) {
                root.__dimodBounds = null;
                if ((flags & 1) && cache$2.itemSet && cache$2.itemSet.has(root)) dirtyRoots.add(root);
            }
        }
    }
    if (mark && item && flags !== 256 && flags !== 257) noteContentChange(item, flags);
    return originalChanged.call(this, flags, item);
};
const onDown = event => {
    if (!paper.view || event.target !== paper.view.element) return;
    pressed = true;
    liveFrom = null;
    const layer = paintingLayer();
    pressLength = layer ? layer._children.length : 0;
};
const onUp = () => {
    pressed = false;
    live.slow = false;
    liveFrom = null;
    pressLength = null;
};
if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    window.addEventListener('blur', onUp);
}
const paintingLayer = () => {
    const project = paper.project;
    if (!project) return null;
    return project.layers.find(layer => layer.data && layer.data.isPaintingLayer) || null;
};
const firstLive = layer => {
    const children = layer._children;
    if (!pressed) return children.length;
    if (liveFrom === null) {
        let from = Math.min(pressLength === null ? children.length : pressLength, children.length);
        const selected = layer._project._selectionItems;
        for (const id in selected) {
            const root = rootIn(selected[id], layer);
            if (root && root._index < from) from = root._index;
        }
        liveFrom = from;
    }
    return liveFrom;
};
const cache$2 = {size: null, t: null, items: null, itemSet: null, bounds: null, misses: 0, settled: true,
    layer: null, inner: null};
const dirtyRoots = new Set();
let settleTimer = null;
const boundsOf = item => {
    let bounds = item.__dimodBounds;
    if (!bounds) {
        bounds = item.strokeBounds;
        Object.defineProperty(item, '__dimodBounds', {value: bounds, writable: true, configurable: true});
    }
    return bounds;
};
const sameTransform = (a, b) => a && b && a.a === b.a && a.b === b.b && a.c === b.c && a.d === b.d &&
    a.e === b.e && a.f === b.f;
const viewRect = () => { const view = paper.view; const pad = 4 / (view.zoom || 1); return view.bounds.expand(pad); };
const drawList = (ctx, inner, list, shown) => {
    for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const key = texKey(item);
        if (key) {
            const run = shown(item) ? [item] : [];
            while (i + 1 < list.length && texKey(list[i + 1]) === key) {
                i++;
                if (shown(list[i])) run.push(list[i]);
            }
            if (run.length > 1) drawRun(ctx, run, inner);
            else if (run.length) run[0].draw(ctx, inner);
            continue;
        }
        if (shown(item)) item.draw(ctx, inner);
    }
};
const drawItems = (ctx, layer, inner, list, area) => {
    const clipItem = layer._getClipItem();
    if (clipItem) clipItem.draw(ctx, inner.extend({clip: true}));
    drawList(ctx, inner, list, item => item !== clipItem && (!area || boundsOf(item).intersects(area)));
};
const shiftedParam = (param, t, ox, oy) => {
    const pr = param.pixelRatio || 1;
    const view = new paper.Matrix(t.a / pr, t.b / pr, t.c / pr, t.d / pr, t.e / pr, t.f / pr);
    return param.extend({offset: new paper.Point(ox / pr, oy / pr), viewMatrix: view.isIdentity() ? null : view});
};
const toDevice = (rect, t) => {
    const xs = [];
    const ys = [];
    for (const [x, y] of [[rect.left, rect.top], [rect.right, rect.top], [rect.left, rect.bottom], [rect.right, rect.bottom]]) {
        xs.push((t.a * x) + (t.c * y) + t.e);
        ys.push((t.b * x) + (t.d * y) + t.f);
    }
    const left = Math.floor(Math.min(...xs)) - 2;
    const top = Math.floor(Math.min(...ys)) - 2;
    return {x: left, y: top, w: Math.ceil(Math.max(...xs)) + 2 - left, h: Math.ceil(Math.max(...ys)) + 2 - top};
};
const remember = (list, from) => {
    cache$2.items = list;
    cache$2.itemSet = new Set(list);
    cache$2.bounds = new Map();
    for (const item of list) cache$2.bounds.set(item, boundsOf(item));
    dirtyRoots.clear();
};
const requestSettle = () => {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => { cache$2.settled = true; requestRedraw(); }, VIEW_SETTLE_MS);
};
const live = {canvas: null, slow: false};
const TILE = 512;
const worldOf = (t, x0, y0, x1, y1) => {
    const inv = t.inverse();
    const xs = [];
    const ys = [];
    for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
        xs.push((inv.a * x) + (inv.c * y) + inv.e);
        ys.push((inv.b * x) + (inv.d * y) + inv.f);
    }
    const pad = 4 / (paper.view.zoom || 1);
    return new paper.Rectangle(Math.min(...xs) - pad, Math.min(...ys) - pad,
        Math.max(...xs) - Math.min(...xs) + (2 * pad), Math.max(...ys) - Math.min(...ys) + (2 * pad));
};
const tiles = {map: new Map(), pool: [], gen: 0, timer: null, region: null};
const tileRange = (x0, y0, x1, y1) => {
    const r = tiles.region;
    const out = [];
    for (let j = Math.max(r.j0, Math.floor(y0 / TILE)); j <= Math.min(r.j1, Math.floor((y1 - 1) / TILE)); j++) {
        for (let i = Math.max(r.i0, Math.floor(x0 / TILE)); i <= Math.min(r.i1, Math.floor((x1 - 1) / TILE)); i++) out.push([i, j]);
    }
    return out;
};
const tileAt = (i, j) => {
    const key = `${i},${j}`;
    let tile = tiles.map.get(key);
    if (!tile) {
        const canvas = tiles.pool.pop() || document.createElement('canvas');
        canvas.width = TILE;
        canvas.height = TILE;
        tile = {i, j, canvas, ok: false};
        tiles.map.set(key, tile);
    }
    return tile;
};
const paintTile = (tile, list, area, part) => {
    const t = cache$2.t;
    const x = tile.canvas.getContext('2d');
    const ox = tile.i * TILE;
    const oy = tile.j * TILE;
    x.setTransform(1, 0, 0, 1, 0, 0);
    let box = area ? toDevice(area, t) : null;
    if (part) box = {x: part.x + ox, y: part.y + oy, w: part.r - part.x, h: part.b - part.y};
    if (box) {
        x.save();
        x.beginPath();
        x.rect(box.x - ox, box.y - oy, box.w, box.h);
        x.clip();
        x.clearRect(box.x - ox, box.y - oy, box.w, box.h);
    } else if (!list) x.clearRect(0, 0, TILE, TILE);
    x.setTransform(t.a, t.b, t.c, t.d, t.e - ox, t.f - oy);
    let own = worldOf(t, ox, oy, ox + TILE, oy + TILE);
    if (box) own = own.intersect(worldOf(t, box.x, box.y, box.x + box.w, box.y + box.h));
    drawItems(x, cache$2.layer, shiftedParam(cache$2.inner, t, ox, oy), list || cache$2.items, own);
    if (box) x.restore();
    if (part) tile.part = part;
    else if (!list && !area) tile.ok = true;
};
const resetTiles = t => {
    tiles.gen++;
    tiles.map.forEach(tile => tiles.pool.push(tile.canvas));
    tiles.map.clear();
    cache$2.t = t;
};
const fillTiles = () => {
    if (tiles.timer && tiles.timerGen === tiles.gen) return;
    clearTimeout(tiles.timer);
    const gen = tiles.gen;
    tiles.timerGen = gen;
    tiles.timer = setTimeout(() => {
        tiles.timer = null;
        if (gen !== tiles.gen || !cache$2.items || (pressed && !tiles.moving)) return;
        const r = tiles.region;
        const cx = (r.i0 + r.i1) / 2;
        const cy = (r.j0 + r.j1) / 2;
        const todo = [];
        for (let j = r.j0; j <= r.j1; j++) {
            for (let i = r.i0; i <= r.i1; i++) {
                const tile = tiles.map.get(`${i},${j}`);
                if (!tile || !tile.ok) todo.push([i, j]);
            }
        }
        todo.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy));
        const start = performance.now();
        while (todo.length && performance.now() - start < 8) paintTile(tileAt(...todo.shift()));
        if (todo.length) fillTiles();
    }, 16);
};
const drawLayer = function (ctx, param, viewMatrix, strokeMatrix) {
    if (param.clip || !(this.data && this.data.isPaintingLayer) || window.__dimodNoRenderCache ||
            typeof ctx.getTransform !== 'function') { return originalDraw.call(this, ctx, param, viewMatrix, strokeMatrix); }
    const layer = this;
    const children = this._children;
    const inner = param.extend({clipItem: this._getClipItem(), clip: false});
    const from = firstLive(this);
    if (from < MIN_STATIC) { drawItems(ctx, layer, inner, children, viewRect()); return; }
    const t = ctx.getTransform();
    const canvas = ctx.canvas;
    const W = canvas.width;
    const H = canvas.height;
    const size = `${W}x${H}`;
    const list = children.slice(0, from);
    const fresh = cache$2.items && cache$2.size === size && !staticDirty;
    let moving = false;
    cache$2.layer = layer;
    cache$2.inner = inner;
    const paintAll = () => {
        resetTiles(t);
        const mx = Math.round(Math.min(W, 1600) * 0.4);
        const my = Math.round(Math.min(H, 1200) * 0.4);
        tiles.region = {i0: Math.floor(-mx / TILE), j0: Math.floor(-my / TILE),
            i1: Math.floor((W + mx - 1) / TILE), j1: Math.floor((H + my - 1) / TILE)};
        cache$2.size = size;
        cache$2.settled = false;
        remember(list, from);
    };
    const covered = () => {
        const inv = cache$2.t.multiply(t.inverse());
        const r = tiles.region;
        return [[0, 0], [W, 0], [0, H], [W, H]].every(([x, y]) => {
            const px = (inv.a * x) + (inv.c * y) + inv.e;
            const py = (inv.b * x) + (inv.d * y) + inv.f;
            return px >= r.i0 * TILE && py >= r.j0 * TILE && px <= (r.i1 + 1) * TILE && py <= (r.j1 + 1) * TILE;
        });
    };
    if (fresh && !sameTransform(cache$2.t, t) && !cache$2.settled && !dirtyRoots.size &&
            cache$2.items.length === list.length && list.every((item, i) => item === cache$2.items[i])) {
        if (covered()) moving = true;
        else paintAll();
        requestSettle();
    } else if (fresh && sameTransform(cache$2.t, t)) {
        const cached = cache$2.items;
        const prefix = cached.length <= list.length && cached.every((item, i) => item === list[i]);
        if (!prefix || dirtyRoots.size || list.length > cached.length) tiles.map.forEach(tile => { if (!tile.ok) tile.part = null; });
        if (prefix && !dirtyRoots.size) {
            if (list.length > cached.length) {
                const added = list.slice(cached.length);
                tiles.map.forEach(tile => tile.ok && paintTile(tile, added));
                remember(list, from);
            }
        } else {
            const listSet = new Set(list);
            let rect = null;
            const add = r => {
                if (r) rect = rect ? rect.unite(r) : r;
            };
            for (const item of cached) {
                if (!listSet.has(item) || dirtyRoots.has(item)) add(cache$2.bounds.get(item));
            }
            for (const item of list) {
                if (!cache$2.itemSet.has(item) || dirtyRoots.has(item)) add(boundsOf(item));
            }
            remember(list, from);
            if (rect && rect.width > 0 && rect.height > 0) {
                const dirty = rect.expand(4 / (paper.view.zoom || 1));
                const box = toDevice(dirty, t);
                for (const [i, j] of tileRange(box.x, box.y, box.x + box.w, box.y + box.h)) {
                    const tile = tiles.map.get(`${i},${j}`);
                    if (tile && tile.ok) paintTile(tile, null, dirty);
                }
            }
        }
        cache$2.misses = 0;
    } else {
        const quiet = sameTransform(cache$2.lastT, t) && !dirtyRoots.size && !staticDirty &&
            cache$2.lastLength === children.length;
        cache$2.misses = quiet ? 0 : cache$2.misses + 1;
        cache$2.lastT = t;
        cache$2.lastLength = children.length;
        if (cache$2.misses > GIVE_UP_AFTER && !cache$2.settled) {
            cache$2.items = null;
            dirtyRoots.clear();
            staticDirty = false;
            drawItems(ctx, layer, inner, children, viewRect());
            return;
        }
        paintAll();
    }
    cache$2.lastT = t;
    cache$2.lastLength = children.length;
    staticDirty = false;
    if (!moving) {
        const version = this._project._updateVersion;
        const selected = this._project._selectionItems;
        for (const id in selected) {
            const item = selected[id];
            const root = rootIn(item, this);
            if (root && root._index < from) {
                for (let node = item; node && node !== this; node = node._parent) node._updateVersion = version;
            }
        }
    }
    tiles.moving = moving;
    const m = moving ? t.multiply(cache$2.t.inverse()) : new DOMMatrix();
    const inv = m.inverse();
    const xs = [];
    const ys = [];
    for (const [x, y] of [[0, 0], [W, 0], [0, H], [W, H]]) {
        xs.push((inv.a * x) + (inv.c * y) + inv.e);
        ys.push((inv.b * x) + (inv.d * y) + inv.f);
    }
    ctx.save();
    ctx.setTransform(m);
    const vx0 = Math.floor(Math.min(...xs));
    const vy0 = Math.floor(Math.min(...ys));
    const vx1 = Math.ceil(Math.max(...xs));
    const vy1 = Math.ceil(Math.max(...ys));
    for (const [i, j] of tileRange(vx0, vy0, vx1, vy1)) {
        const tile = tileAt(i, j);
        if (!tile.ok) {
            const need = {x: Math.max(0, vx0 - (i * TILE)), y: Math.max(0, vy0 - (j * TILE)),
                r: Math.min(TILE, vx1 - (i * TILE)), b: Math.min(TILE, vy1 - (j * TILE))};
            const had = tile.part;
            if (moving || (need.x === 0 && need.y === 0 && need.r === TILE && need.b === TILE)) paintTile(tile);
            else if (!had || need.x < had.x || need.y < had.y || need.r > had.r || need.b > had.b) {
                paintTile(tile, null, null, had ? {x: Math.min(had.x, need.x), y: Math.min(had.y, need.y),
                    r: Math.max(had.r, need.r), b: Math.max(had.b, need.b)} : need);
            }
        }
        ctx.drawImage(tile.canvas, i * TILE, j * TILE);
    }
    ctx.restore();
    fillTiles();
    if (from < children.length) drawLive(ctx, layer, inner, children.slice(from), viewRect(), t);
};
const drawLive = (ctx, layer, inner, list, area, t) => {
    const ratio = window.devicePixelRatio || 1;
    if (!live.slow || ratio <= 1 || !pressed) {
        const start = performance.now();
        drawItems(ctx, layer, inner, list, area);
        live.slow = pressed && ratio > 1 && performance.now() - start > SLOW_LIVE_MS;
        return;
    }
    const canvas = ctx.canvas;
    if (!live.canvas) live.canvas = document.createElement('canvas');
    const lc = live.canvas;
    const w = Math.ceil(canvas.width / ratio);
    const h = Math.ceil(canvas.height / ratio);
    if (lc.width !== w) lc.width = w;
    if (lc.height !== h) lc.height = h;
    const lctx = lc.getContext('2d');
    lctx.setTransform(1, 0, 0, 1, 0, 0);
    lctx.clearRect(0, 0, w, h);
    lctx.save();
    lctx.setTransform(t.a / ratio, t.b / ratio, t.c / ratio, t.d / ratio, t.e / ratio, t.f / ratio);
    drawItems(lctx, layer, inner, list, area);
    lctx.restore();
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(lc, 0, 0, canvas.width, canvas.height);
    ctx.restore();
};
let overlay = null;
const overlayState = {canvas: null, key: null, drawn: 0};
const requestRedraw = () => {
    const view = paper.view;
    if (!view) return;
    view._needsUpdate = true;
    view.requestUpdate();
};
const setLiveOverlay = next => {
    overlay = next;
    overlayState.key = null;
    overlayState.drawn = 0;
    requestRedraw();
};
const liveOverlayChanged = requestRedraw;
const drawOverlay = (layer, ctx, param) => {
    if (!overlay || typeof ctx.getTransform !== 'function') return;
    const t = ctx.getTransform();
    const canvas = ctx.canvas;
    if (!overlayState.canvas) overlayState.canvas = document.createElement('canvas');
    const off = overlayState.canvas;
    const octx = off.getContext('2d');
    const key = `${t.a},${t.b},${t.c},${t.d},${t.e},${t.f},${canvas.width},${canvas.height}`;
    if (overlayState.key !== key) {
        if (off.width !== canvas.width) off.width = canvas.width;
        if (off.height !== canvas.height) off.height = canvas.height;
        octx.setTransform(1, 0, 0, 1, 0, 0);
        octx.clearRect(0, 0, off.width, off.height);
        overlayState.key = key;
        overlayState.drawn = 0;
    }
    const count = overlay.count();
    if (overlayState.drawn < count) {
        octx.setTransform(t);
        overlay.drawRange(octx, overlayState.drawn, count);
        overlayState.drawn = count;
    }
    ctx.save();
    const clipItem = layer._getClipItem();
    if (clipItem) clipItem.draw(ctx, param.extend({clipItem, clip: true}));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(off, 0, 0);
    ctx.restore();
};
const originalDraw = paper.Layer.prototype._draw;
paper.Layer.prototype._draw = function (ctx, param, viewMatrix, strokeMatrix) {
    drawLayer.call(this, ctx, param, viewMatrix, strokeMatrix);
    if (overlay && !param.clip && this.data && this.data.isPaintingLayer) drawOverlay(this, ctx, param);
};
let memo = null;
const optionsKey = options => {
    let key = '';
    for (const name of Object.keys(options).sort()) {
        if (name === 'match') continue;
        const value = options[name];
        key += `${name}=${typeof value === 'function' ? 'f' : value};`;
    }
    return key;
};
const originalHitTestAll = paper.Project.prototype.hitTestAll;
paper.Project.prototype.hitTestAll = function (point, options) {
    if (!options || !point || options.class || options.match === undefined) {
        return originalHitTestAll.call(this, point, options);
    }
    const key = `${point.x},${point.y}|${optionsKey(options)}`;
    let all;
    if (memo && memo.key === key && memo.version === changeVersion && memo.project === this) { all = memo.results; } else {
        const unfiltered = Object.assign({}, options);
        delete unfiltered.match;
        all = originalHitTestAll.call(this, point, unfiltered);
        memo = {key, version: changeVersion, project: this, results: all};
        Promise.resolve().then(() => { memo = null; });
    }
    return all.filter(options.match);
};
const getChangeVersion = () => changeVersion;
const markContent = () => {
    const layer = paintingLayer();
    mark = {layer, children: layer ? layer._children.slice() : [], roots: new Set(), dirty: false};
    return mark;
};
const contentUnchanged = since => {
    if (!since || since !== mark || since.dirty || !since.layer) return false;
    const layer = paintingLayer();
    if (layer !== since.layer) return false;
    const children = layer._children;
    if (children.length !== since.children.length) return false;
    for (let i = 0; i < children.length; i++) {
        if (children[i] !== since.children[i]) return false;
    }
    for (const root of since.roots) {
        if (root._parent === layer) return false;
    }
    return true;
};
const isPressingCanvas = () => pressed;
const CACHE_MODES = [
    Modes.BRUSH, Modes.ERASER, Modes.LINE, Modes.RECT, Modes.OVAL, Modes.ROUNDED_RECT,
    Modes.TRIANGLE, Modes.ARROW, Modes.SUSSY, Modes.PEN, Modes.SELECT, Modes.RESHAPE,
    Modes.POLYGON, Modes.LASSO_SHAPE
];
const MIN_SEGMENTS$1 = 3000;
let getMode = () => null;
let armed = false;
let cache$1 = null;
let before = null;
const patched = new WeakSet();
const segmentCount = function (item) {
    if (item.segments) return item.segments.length;
    if (!item.children) return 4;
    let n = 0;
    for (const child of item.children) n += segmentCount(child);
    return n;
};
const newParam = function (view) {
    return new paper.Base({
        offset: new paper.Point(0, 0),
        pixelRatio: view.pixelRatio,
        viewMatrix: view.matrix.isIdentity() ? null : view.matrix,
        matrices: [new paper.Matrix()],
        updateMatrix: true
    });
};
const deviceBox = (rect, grow) => {
    const view = paper.view;
    const pr = view.pixelRatio;
    const pts = [rect.topLeft, rect.topRight, rect.bottomLeft, rect.bottomRight].map(p => view.projectToView(p));
    const xs = pts.map(p => p.x * pr);
    const ys = pts.map(p => p.y * pr);
    return {x: Math.floor(Math.min(...xs)) - grow, y: Math.floor(Math.min(...ys)) - grow,
        r: Math.ceil(Math.max(...xs)) + grow, b: Math.ceil(Math.max(...ys)) + grow};
};
const snapshot = function (items, box) {
    const view = paper.view;
    const element = view.element;
    const r = box || {x: 0, y: 0, r: element.width, b: element.height};
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, r.r - r.x);
    canvas.height = Math.max(1, r.b - r.y);
    const context = canvas.getContext('2d');
    context.translate(-r.x, -r.y);
    context.scale(view.pixelRatio, view.pixelRatio);
    view.matrix.applyToContext(context);
    const param = newParam(view).extend({offset: new paper.Point(r.x / view.pixelRatio, r.y / view.pixelRatio)});
    drawList(context, param, items, () => true);
    return {canvas, box: r};
};
const movingShot = items => {
    const element = paper.view.element;
    const W = element.width;
    const H = element.height;
    let rect = null;
    for (const item of items) rect = rect ? rect.unite(item.strokeBounds) : item.strokeBounds;
    const full = deviceBox(rect, 4);
    let k = 1;
    const clamp = () => ({x: Math.max(full.x, -W * k), y: Math.max(full.y, -H * k),
        r: Math.min(full.r, W * (1 + k)), b: Math.min(full.b, H * (1 + k))});
    let box = clamp();
    while (k > 0.1 && (box.r - box.x) * (box.b - box.y) > 16e6) {
        k -= 0.2;
        box = clamp();
    }
    return Object.assign(snapshot(items, box), {full});
};
const unionBounds = function (items) {
    let rect = null;
    for (const item of items) rect = rect ? rect.unite(item.bounds) : item.bounds;
    return rect;
};
const patch = function (layer) {
    if (patched.has(layer)) return;
    patched.add(layer);
    const original = layer._draw;
    layer._draw = function (context, param) {
        if (!cache$1 || cache$1.layer !== this || !cache$1.matrix.equals(paper.view.matrix)) {
            return original.call(this, context, param);
        }
        const clipItem = !param.clip && this._getClipItem();
        param = param.extend({clipItem, clip: false});
        if (clipItem) clipItem.draw(context, param.extend({clip: true}));
        const blit = (shot, x, y) => {
            context.save();
            context.setTransform(1, 0, 0, 1, 0, 0);
            context.drawImage(shot.canvas, shot.box.x + x, shot.box.y + y);
            context.restore();
        };
        if (cache$1.below) blit(cache$1.below, 0, 0);
        let shift = null;
        if (cache$1.shot) {
            const bounds = unionBounds(cache$1.moving);
            const start = cache$1.movingBounds;
            if (bounds && Math.abs(bounds.width - start.width) < 1e-6 &&
                Math.abs(bounds.height - start.height) < 1e-6) {
                const m = paper.view.matrix;
                const pr = paper.view.pixelRatio;
                const dx = bounds.x - start.x;
                const dy = bounds.y - start.y;
                shift = [((m.a * dx) + (m.c * dy)) * pr, ((m.b * dx) + (m.d * dy)) * pr];
                const {full, box} = cache$1.shot;
                const element = paper.view.element;
                const need = {x: Math.max(0, full.x + shift[0]), y: Math.max(0, full.y + shift[1]),
                    r: Math.min(element.width, full.r + shift[0]), b: Math.min(element.height, full.b + shift[1])};
                if (need.r > need.x && need.b > need.y && (need.x < box.x + shift[0] || need.y < box.y + shift[1] ||
                        need.r > box.r + shift[0] || need.b > box.b + shift[1])) {
                    cache$1.shot = movingShot(cache$1.moving);
                    cache$1.movingBounds = bounds;
                    shift = [0, 0];
                }
            }
        }
        let shown = false;
        for (const child of this._children) {
            if (child === clipItem || cache$1.static.has(child)) continue;
            if (shift && cache$1.movingSet.has(child)) {
                if (!shown) blit(cache$1.shot, shift[0], shift[1]);
                shown = true;
                continue;
            }
            child.draw(context, param);
        }
        if (cache$1.above) blit(cache$1.above, 0, 0);
        if (overlay && !param.clip) drawOverlay(this, context, param);
    };
};
const build = function () {
    const mode = getMode();
    if (CACHE_MODES.indexOf(mode) === -1) return;
    const layer = getPaintingLayer();
    if (!layer || !paper.view) return;
    const children = layer.children.filter(child => !child.isClipMask());
    if (segmentCount({children}) < MIN_SEGMENTS$1) return;
    const moving = children.filter(child => child.selected || child.fullySelected ||
        (child.children && child.getItems({selected: true}).length));
    const movingSet = new Set(moving);
    const at = moving.map(child => children.indexOf(child));
    const together = at.length && Math.max(...at) - Math.min(...at) === at.length - 1;
    const still = children.map(child => !movingSet.has(child) && before && before.get(child) === segmentCount(child));
    const first = still.indexOf(false);
    const last = still.lastIndexOf(false);
    const below = first < 0 ? children : children.slice(0, first);
    const above = first < 0 ? [] : children.slice(last + 1);
    patch(layer);
    cache$1 = {
        layer,
        matrix: paper.view.matrix.clone(),
        static: new Set(below.concat(above)),
        below: below.length ? snapshot(below) : null,
        above: above.length ? snapshot(above) : null,
        moving,
        movingSet,
        shot: mode === Modes.SELECT && together && segmentCount({children: moving}) >= MIN_SEGMENTS$1 ?
            movingShot(moving) : null,
        movingBounds: moving.length ? unionBounds(moving) : null
    };
};
const end = function () {
    armed = false;
    before = null;
    if (!cache$1) return;
    cache$1 = null;
    if (paper.view) paper.view.requestUpdate();
};
const onPointerDown = function (event) {
    if (event.button !== 0 || !paper.view || event.target !== paper.view.element) return;
    end();
    armed = true;
    const layer = CACHE_MODES.indexOf(getMode()) === -1 ? null : getPaintingLayer();
    if (layer) before = new Map(layer.children.map(child => [child, segmentCount(child)]));
};
const onPointerMove = function (event) {
    if (cache$1 && !(event.buttons & 1)) { end(); return; }
    if (!armed || cache$1 || !(event.buttons & 1)) return;
    armed = false;
    build();
};
const installRenderCache = function (modeGetter) {
    getMode = modeGetter;
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
    window.addEventListener('blur', end);
    return () => {
        end();
        window.removeEventListener('pointerdown', onPointerDown, true);
        window.removeEventListener('pointermove', onPointerMove, true);
        window.removeEventListener('pointerup', end, true);
        window.removeEventListener('pointercancel', end, true);
        window.removeEventListener('blur', end);
    };
};
const MIN_SEGMENTS = 250;
const TOLERANCE_PX = 0.6;
const DOT_PX = 3;
const cache = new WeakMap();
const simplifyPoints = function (points, tolerance, closed) {
    const n = points.length;
    if (n < 3) return points.slice();
    const keep = new Uint8Array(n);
    keep[0] = 1;
    keep[n - 1] = 1;
    const tol2 = tolerance * tolerance;
    const stack = [[0, n - 1]];
    while (stack.length) {
        const [a, b] = stack.pop();
        const ax = points[a].x;
        const ay = points[a].y;
        const dx = points[b].x - ax;
        const dy = points[b].y - ay;
        const len2 = (dx * dx) + (dy * dy) || 1e-12;
        let worst = -1;
        let worstD = tol2;
        for (let i = a + 1; i < b; i++) {
            const px = points[i].x - ax;
            const py = points[i].y - ay;
            const cross = (px * dy) - (py * dx);
            const d2 = (cross * cross) / len2;
            if (d2 > worstD) { worstD = d2; worst = i; }
        }
        if (worst !== -1) { keep[worst] = 1; stack.push([a, worst], [worst, b]); }
    }
    const out = [];
    for (let i = 0; i < n; i++) if (keep[i]) out.push(points[i]);
    if (closed && out.length < 3) return [points[0], points[Math.floor(n / 3)], points[Math.floor(2 * n / 3)]];
    return out;
};
const install = function () {
    const Path = paper.Path;
    if (Path.prototype.__dimodLod) return;
    Path.prototype.__dimodLod = true;
    const changed = Path.prototype._changed;
    Path.prototype._changed = function (flags) {
        this.__dimodRev = (this.__dimodRev || 0) + 1;
        return changed.call(this, flags);
    };
    const draw = Path.prototype._draw;
    Path.prototype._draw = function (ctx, param, viewMatrix, strokeMatrix) {
        const segments = this._segments;
        if (!segments || segments.length < MIN_SEGMENTS || param.clip || !ctx.getTransform) {
            return draw.call(this, ctx, param, viewMatrix, strokeMatrix);
        }
        const t = ctx.getTransform();
        const scale = Math.sqrt(Math.abs((t.a * t.d) - (t.b * t.c))) / (param.pixelRatio || 1);
        const bounds = this.getInternalBounds ? this.getInternalBounds() : this.bounds;
        const screenSize = Math.max(bounds.width, bounds.height) * scale;
        if (screenSize < DOT_PX && !param.dontStart && !param.dontFinish) {
            const color = this.getFillColor() || this.getStrokeColor();
            if (!color) return null;
            ctx.fillStyle = color.toCanvasStyle(ctx);
            ctx.fillRect(bounds.x, bounds.y, Math.max(bounds.width, 1 / scale), Math.max(bounds.height, 1 / scale));
            return null;
        }
        if (segments.length < screenSize * 1.5) return draw.call(this, ctx, param, viewMatrix, strokeMatrix);
        let entry = cache.get(this);
        const bucket = Math.round(Math.log2(scale));
        if (!entry || entry.rev !== this.__dimodRev || entry.bucket !== bucket) {
            const tolerance = TOLERANCE_PX / Math.pow(2, bucket);
            const points = simplifyPoints(segments.map(s => s._point), tolerance, this._closed);
            const proxy = new paper.Path({segments: points, closed: this._closed, insert: false});
            entry = {rev: this.__dimodRev, bucket, proxy};
            cache.set(this, entry);
        }
        const proxy = entry.proxy;
        proxy._style = this._style;
        return draw.call(proxy, ctx, param, viewMatrix, strokeMatrix);
    };
};
const STYLE_KEYS = ['fillColor', 'fillRule', 'strokeColor', 'strokeWidth', 'strokeCap', 'strokeJoin',
    'strokeScaling', 'miterLimit', 'dashOffset', 'dashArray', 'shadowColor', 'shadowBlur', 'shadowOffset',
    'selectedColor', 'fontFamily', 'fontWeight', 'fontSize', 'leading', 'justification'];
const getters = STYLE_KEYS.map(key => `get${key[0].toUpperCase()}${key.slice(1)}`);
let depth = 0;
const unmerged = () => {
    if (depth++ > 0) return;
    for (const get of getters) { paper.Group.prototype[get] = function () { return this._style[get](true); }; }
};
const merged = () => {
    if (--depth > 0) return;
    for (const get of getters) delete paper.Group.prototype[get];
};
const wrap = proto => {
    const original = proto.exportSVG;
    proto.exportSVG = function (...args) {
        unmerged();
        try { return original.apply(this, args); } finally { merged(); }
    };
};
wrap(paper.Project.prototype);
wrap(paper.Item.prototype);
const enabled = () => !(typeof window !== 'undefined' && window.__dimodNoFastUndo);
const REFERENCE = /\["(#\d+)"\]/g;
const SELECTED_COLOR = /,?"selectedColor":\[[^\]]*\]/g;
const keyOf = (json, dictionary) => {
    let key = JSON.stringify(json).replace(SELECTED_COLOR, '');
    if (!dictionary) return key;
    for (let depth = 0; depth < 8 && key.indexOf('["#') !== -1; depth++) {
        const next = key.replace(REFERENCE, (match, id) => {
            if (!Object.prototype.hasOwnProperty.call(dictionary, id)) return match;
            return JSON.stringify(dictionary[id]).replace(SELECTED_COLOR, '');
        });
        if (next === key) break;
        key = next;
    }
    return key;
};
const unwrap = json => {
    if (Array.isArray(json) && json.length === 2 && Array.isArray(json[0]) && json[0][0] === 'dictionary') {
        return {dictionary: json[0][1], content: json[1]};
    }
    return {dictionary: null, content: json};
};
const describe = (content, dictionary) => {
    if (!Array.isArray(content) || content[0] !== 'Layer' || !content[1]) return null;
    const props = Object.assign({}, content[1]);
    const children = props.children || [];
    delete props.children;
    delete props.selected;
    return {dictionary, children, layerKey: keyOf(props, dictionary), keys: children.map(child => keyOf(child, dictionary))};
};
const _described = new WeakMap();
const describeEntry = entry => {
    if (_described.has(entry)) return _described.get(entry);
    let result = null;
    const {dictionary, content} = unwrap(entry.json);
    if (Array.isArray(content)) {
        const painting = content.filter(layer => Array.isArray(layer) && layer[0] === 'Layer' && layer[1] &&
            layer[1].data && layer[1].data.isPaintingLayer);
        if (painting.length === 1) result = describe(painting[0], dictionary);
    }
    _described.set(entry, result);
    return result;
};
const restoreInPlace = function (entry) {
    if (!enabled()) return false;
    const layer = getPaintingLayer();
    if (!layer) return false;
    const target = describeEntry(entry);
    if (!target) return false;
    const exported = unwrap(layer.exportJSON({asString: false}));
    const now = describe(exported.content, exported.dictionary);
    if (!now || now.layerKey !== target.layerKey) return false;
    const children = layer.children;
    if (children.length !== now.keys.length) return false;
    const available = new Map();
    for (let i = now.keys.length - 1; i >= 0; i--) {
        const list = available.get(now.keys[i]);
        if (list) list.push(children[i]);
        else available.set(now.keys[i], [children[i]]);
    }
    const final = new Array(target.keys.length);
    const missing = [];
    const missingAt = [];
    for (let i = 0; i < target.keys.length; i++) {
        const list = available.get(target.keys[i]);
        if (list && list.length) { final[i] = list.pop(); } else { missing.push(target.children[i]); missingAt.push(i); }
    }
    if (missing.length) {
        const made = paper.Base.importJSON(target.dictionary ? [['dictionary', target.dictionary], missing] : missing);
        if (!Array.isArray(made) || made.length !== missing.length) return false;
        for (let i = 0; i < made.length; i++) {
            if (!(made[i] instanceof paper.Item)) return false;
            final[missingAt[i]] = made[i];
        }
    }
    available.forEach(list => {
        for (const item of list) item.remove();
    });
    for (let i = 0; i < final.length; i++) {
        if (children[i] !== final[i]) layer.insertChild(i, final[i]);
    }
    return true;
};
const _exports = new WeakMap();
let _restored = null;
const noteRestored = function (entry) { _restored = entry && enabled() ? {entry, mark: markContent()} : null; };
const takeRestored = function () {
    const restored = _restored;
    _restored = null;
    return restored && contentUnchanged(restored.mark) ? restored.entry : null;
};
const rememberExport = function (entry, exported) {
    if (enabled()) _exports.set(entry, exported);
};
const recallExport = function (entry, docKey) {
    if (!enabled()) return null;
    const exported = _exports.get(entry);
    return exported && exported.docKey === docKey ? exported : null;
};
const reported = new Set();
const report = error => {
    const key = String(error && (error.stack || error.message || error));
    if (reported.has(key)) return;
    reported.add(key);
    console.error('paint editor: a redraw failed (the editor keeps drawing)', error);
};
const installRafGuard = function () {
    const DomEvent = paper.DomEvent;
    if (!DomEvent || !DomEvent.requestAnimationFrame || DomEvent.requestAnimationFrame.dimodGuarded) return;
    const native = typeof window !== 'undefined' && window.requestAnimationFrame ?
        window.requestAnimationFrame.bind(window) :
        fn => setTimeout(fn, 1000 / 60);
    let callbacks = [];
    let requested = false;
    const run = function () {
        requested = false;
        const functions = callbacks;
        callbacks = [];
        for (let i = 0; i < functions.length; i++) {
            try { functions[i](); } catch (e) { report(e); }
        }
        if (callbacks.length && !requested) { requested = true; native(run); }
    };
    const requestAnimationFrame = function (callback) {
        callbacks.push(callback);
        if (!requested) { requested = true; native(run); }
    };
    requestAnimationFrame.dimodGuarded = true;
    DomEvent.requestAnimationFrame = requestAnimationFrame;
};
export {contentUnchanged, getChangeVersion, install as installLevelOfDetail, installRafGuard, installRenderCache, isPressingCanvas, liveOverlayChanged, markContent, noteRestored, path2dDraw, recallExport, rememberExport, restoreInPlace, setLiveOverlay, simplifyPoints, takeRestored};
