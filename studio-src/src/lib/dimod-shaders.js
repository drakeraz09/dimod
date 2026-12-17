const VERT = `attribute vec2 a_position;
varying vec2 v_uv;
void main() { v_uv = vec2(a_position.x * 0.5 + 0.5, 0.5 - a_position.y * 0.5); gl_Position = vec4(a_position, 0.0, 1.0); }`;
const HEAD = `precision highp float;
uniform sampler2D u_scene, u_layer, u_front, u_prev;
uniform vec4 u_rect;
uniform vec2 motion;
uniform float fresh;
uniform float time;
uniform vec2 size, mouse;
varying vec2 v_uv;
vec2 dimodFlip(vec2 uv) { return vec2(uv.x, 1.0 - uv.y); }
vec4 dimodStraight(vec4 c) { return c.a > 0.0 ? vec4(c.rgb / c.a, c.a) : vec4(0.0); }
vec4 screen(vec2 uv) { return dimodStraight(texture2D(u_scene, dimodFlip(clamp(uv, 0.0, 1.0)))); }
vec4 previous(vec2 uv) { return dimodStraight(texture2D(u_prev, dimodFlip(clamp(uv, 0.0, 1.0)))); }
vec2 local(vec2 uv) { return (uv - u_rect.xy) / max(u_rect.zw - u_rect.xy, vec2(1e-5)); }
vec2 global(vec2 p) { return u_rect.xy + p * (u_rect.zw - u_rect.xy); }
float rand(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(rand(i), rand(i + vec2(1.0, 0.0)), f.x), mix(rand(i + vec2(0.0, 1.0)), rand(i + vec2(1.0, 1.0)), f.x), f.y); }
`;
const SPRITE_HEAD = `vec4 pixel(vec2 uv) { if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0); return dimodStraight(texture2D(u_layer, dimodFlip(uv))); }
`;
const SCREEN_HEAD = `vec4 pixel(vec2 uv) { return screen(uv); }
`;
const SPRITE_MAIN = `
void main() {
    vec4 c = clamp(effect(pixel(v_uv), v_uv), 0.0, 1.0);
    vec4 p = vec4(c.rgb * c.a, c.a), s = texture2D(u_scene, dimodFlip(v_uv)), f = texture2D(u_front, dimodFlip(v_uv));
    vec4 o = p + s * (1.0 - p.a);
    gl_FragColor = f + o * (1.0 - f.a);
}`;
const SCREEN_MAIN = `
void main() { vec4 c = clamp(effect(screen(v_uv), v_uv), 0.0, 1.0); gl_FragColor = vec4(c.rgb * c.a, c.a); }`;
const COPY = `precision highp float;
uniform sampler2D u_scene;
varying vec2 v_uv;
void main() { gl_FragColor = texture2D(u_scene, vec2(v_uv.x, 1.0 - v_uv.y)); }`;

const PRESETS = {
    wobble: `uniform float amount;
vec4 effect(vec4 color, vec2 uv) {
    float a = amount == 0.0 ? 1.0 : amount;
    vec2 p = local(uv);
    return pixel(uv + vec2(sin(p.y * 12.0 + time * 6.0), cos(p.x * 12.0 + time * 5.0)) * 0.004 * a);
}`,
    wave: `uniform float amount;
vec4 effect(vec4 color, vec2 uv) {
    float a = amount == 0.0 ? 1.0 : amount;
    return pixel(uv + vec2(sin(uv.y * 40.0 + time * 4.0) * 0.006 * a, 0.0));
}`,
    glow: `uniform vec3 tint;
uniform float amount;
vec4 effect(vec4 color, vec2 uv) {
    float a = amount == 0.0 ? 1.0 : amount;
    vec3 t = tint == vec3(0.0) ? vec3(1.0, 0.85, 0.4) : tint;
    float g = 0.0;
    for (int i = 0; i < 12; i++) {
        float r = 6.2831 * float(i) / 12.0;
        g += pixel(uv + vec2(cos(r), sin(r)) * 0.012 * a).a + pixel(uv + vec2(cos(r), sin(r)) * 0.024 * a).a * 0.5;
    }
    g = clamp(g / 12.0, 0.0, 1.0) * (0.75 + 0.25 * sin(time * 4.0));
    return mix(vec4(t, g), color, color.a);
}`,
    outline: `uniform vec3 tint;
uniform float amount;
vec4 effect(vec4 color, vec2 uv) {
    float w = (amount == 0.0 ? 3.0 : amount) / size.y;
    float o = 0.0;
    for (int i = 0; i < 8; i++) { float r = 6.2831 * float(i) / 8.0; o = max(o, pixel(uv + vec2(cos(r) * size.y / size.x, sin(r)) * w).a); }
    return mix(vec4(tint, o), color, color.a);
}`,
    chromatic: `uniform float amount;
vec4 effect(vec4 color, vec2 uv) {
    vec2 d = vec2((amount == 0.0 ? 4.0 : amount) / size.x, 0.0);
    vec4 r = pixel(uv - d), b = pixel(uv + d);
    return vec4(r.r, color.g, b.b, max(color.a, max(r.a, b.a)));
}`,
    glitch: `uniform float amount;
vec4 effect(vec4 color, vec2 uv) {
    float a = amount == 0.0 ? 1.0 : amount;
    float t = floor(time * 12.0);
    float band = step(0.82, rand(vec2(floor(uv.y * 24.0), t)));
    vec2 o = vec2((rand(vec2(t, floor(uv.y * 24.0))) - 0.5) * 0.08 * band * a, 0.0);
    vec4 c = pixel(uv + o);
    vec4 r = pixel(uv + o + vec2(0.006 * a, 0.0));
    return vec4(r.r, c.g, c.b, max(c.a, r.a));
}`,
    rainbow: `vec4 effect(vec4 color, vec2 uv) {
    vec3 h = 0.5 + 0.5 * cos(6.2831 * (local(uv).x + local(uv).y * 0.5 + time * 0.5) + vec3(0.0, 2.1, 4.2));
    return vec4(mix(color.rgb, h, 0.6), color.a);
}`,
    heat: `uniform float amount;
vec4 effect(vec4 color, vec2 uv) {
    float a = amount == 0.0 ? 1.0 : amount;
    vec2 p = local(uv);
    vec2 edge = min(p, 1.0 - p);
    float inside = smoothstep(0.0, 0.12, min(edge.x, edge.y));
    vec2 d = vec2(noise(uv * 40.0 + vec2(0.0, time * 3.0)) - 0.5, noise(uv * 40.0 - vec2(time * 2.0, 0.0)) - 0.5) * 0.012 * a * inside;
    vec4 c = pixel(uv + d);
    vec3 s = screen(uv + d * 1.5).rgb;
    return vec4(mix(s, c.rgb, c.a), max(c.a, inside));
}`,
    pixelate: `uniform float amount;
vec4 effect(vec4 color, vec2 uv) {
    vec2 cell = vec2(amount == 0.0 ? 8.0 : amount) / size;
    return pixel((floor(uv / cell) + 0.5) * cell);
}`,
    invert: `vec4 effect(vec4 color, vec2 uv) { return vec4(1.0 - color.rgb, color.a); }`,
    grayscale: `vec4 effect(vec4 color, vec2 uv) { return vec4(vec3(dot(color.rgb, vec3(0.299, 0.587, 0.114))), color.a); }`,
    crt: `uniform float amount;
vec4 effect(vec4 color, vec2 uv) {
    vec2 c = uv - 0.5;
    vec2 w = 0.5 + c * (1.0 + dot(c, c) * 0.25 * (amount == 0.0 ? 1.0 : amount));
    if (w.x < 0.0 || w.y < 0.0 || w.x > 1.0 || w.y > 1.0) return vec4(0.0, 0.0, 0.0, 1.0);
    vec3 s = vec3(screen(w + vec2(0.0015, 0.0)).r, screen(w).g, screen(w - vec2(0.0015, 0.0)).b);
    s *= 0.85 + 0.15 * sin(w.y * size.y * 3.1416);
    s *= 1.0 - dot(c, c) * 0.8;
    return vec4(s, 1.0);
}`,
    vignette: `uniform float amount;
vec4 effect(vec4 color, vec2 uv) {
    vec2 c = uv - 0.5;
    return vec4(color.rgb * (1.0 - dot(c, c) * 1.6 * (amount == 0.0 ? 1.0 : amount)), color.a);
}`,
    mosh: `uniform float amount;
vec4 effect(vec4 color, vec2 uv) {
    float a = amount == 0.0 ? 1.0 : amount;
    vec2 cell = 16.0 / size, b = floor(uv / cell);
    float m = color.a;
    for (int i = 0; i < 4; i++) { float r = 1.5708 * float(i); m = max(m, pixel(uv + vec2(cos(r), sin(r)) * cell * 0.5).a); }
    if (m < 0.5) return vec4(0.0);
    vec4 old = previous(uv - motion * 1.3 * a);
    float intra = step(rand(b + floor(time * 30.0) * 0.731), 0.03 / a);
    float l = dot(color.rgb, vec3(0.299, 0.587, 0.114)), ol = dot(old.rgb, vec3(0.299, 0.587, 0.114));
    vec3 o = mix(old.rgb, clamp(old.rgb * (l + 0.03) / (ol + 0.03), 0.0, 1.0), 0.3);
    return vec4(mix(o, color.rgb, max(fresh, intra)), 1.0);
}`,
    jpeg: `uniform float amount;
vec3 ycc(vec3 c) { return vec3(dot(c, vec3(0.299, 0.587, 0.114)), dot(c, vec3(-0.1687, -0.3313, 0.5)), dot(c, vec3(0.5, -0.4187, -0.0813))); }
vec4 effect(vec4 color, vec2 uv) {
    float a = amount == 0.0 ? 1.0 : amount;
    vec2 cell = 8.0 * max(a, 0.5) / size;
    vec2 b0 = floor(uv / cell) * cell, f = (uv - b0) / cell;
    float c[9];
    for (int k = 0; k < 9; k++) c[k] = 0.0;
    float alpha = 0.0;
    vec2 chroma = vec2(0.0);
    for (int i = 0; i < 4; i++) {
        for (int j = 0; j < 4; j++) {
            vec2 s = (vec2(float(i), float(j)) + 0.5) / 4.0;
            vec4 px = pixel(b0 + s * cell);
            vec3 y = ycc(px.rgb);
            alpha += px.a / 16.0;
            chroma += y.yz / 16.0;
            for (int u = 0; u < 3; u++) for (int v = 0; v < 3; v++) c[u * 3 + v] += y.x * cos(3.1416 * float(u) * s.x) * cos(3.1416 * float(v) * s.y);
        }
    }
    float q = 0.12 * a;
    float y = 0.0;
    for (int u = 0; u < 3; u++) for (int v = 0; v < 3; v++) {
        float k = c[u * 3 + v] / 16.0 * (u == 0 ? 1.0 : 2.0) * (v == 0 ? 1.0 : 2.0);
        float step2 = q * (1.0 + float(u + v) * 1.5);
        y += floor(k / step2 + 0.5) * step2 * cos(3.1416 * float(u) * f.x) * cos(3.1416 * float(v) * f.y);
    }
    chroma = floor(chroma / (q * 0.4) + 0.5) * (q * 0.4) * 1.15;
    vec3 rgb = vec3(y + 1.402 * chroma.y, y - 0.3441 * chroma.x - 0.7141 * chroma.y, y + 1.772 * chroma.x);
    return vec4(clamp(rgb, 0.0, 1.0), step(0.5, alpha));
}`,
    shake: `uniform float amount;
vec4 effect(vec4 color, vec2 uv) {
    float t = floor(time * 30.0);
    return pixel(uv + (vec2(rand(vec2(t, 1.0)), rand(vec2(1.0, t))) - 0.5) * 0.02 * (amount == 0.0 ? 1.0 : amount));
}`,
};

const parseColor = v => {
    const m = /^#?([\da-f]{6})([\da-f]{2})?$/i.exec(v);
    if (!m) return null;
    const n = parseInt(m[1], 16), c = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    return m[2] ? [...c, parseInt(m[2], 16) / 255] : c;
};
const uniformValue = v => {
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (Array.isArray(v)) return v.map(Number);
    if (typeof v === 'string') return parseColor(v) || +v || 0;
    if (v && typeof v === 'object' && typeof v.toHex === 'function') return parseColor(v.toHex());
    if (v && typeof v === 'object' && 'x' in v && 'y' in v) return [+v.x || 0, +v.y || 0];
    if (v && typeof v === 'object' && Array.isArray(v.array)) return v.array.map(Number);
    return +v || 0;
};
const errorText = (log, code) => {
    const lines = String(code).split('\n');
    const m = /ERROR:\s*\d+:(\d+):\s*(.*)/.exec(log || '');
    if (!m) return String(log || 'The shader didn\'t compile').split('\n')[0];
    const n = +m[1];
    return n >= 1 && n <= lines.length ? `Line ${n}: ${m[2].trim()}` : m[2].trim();
};

class ShaderEngine {
    constructor (runtime) {
        this.runtime = runtime;
        this.named = new Map();
        this.library = new Map();
        this.sprites = new Map();
        this.uniforms = new Map();
        this.screenUniforms = {};
        this.screen = null;
        this.programs = new Map();
        this.hooked = false;
        this.error = '';
        runtime.on('PROJECT_START', () => this.reset());
        runtime.on('PROJECT_LOADED', () => { this.reset(); this.named.clear(); this.loadLibrary(); });
        this.loadLibrary();
        runtime.on('targetWasRemoved', t => { if (t) { this.sprites.delete(t.drawableID); this.uniforms.delete(t.drawableID); } });
    }
    reset () {
        this.sprites.clear();
        this.uniforms.clear();
        this.screenUniforms = {};
        this.screen = null;
        this.dirty();
    }
    dirty () { if (this.runtime.renderer) this.runtime.renderer.dirty = true; }
    source (thing) {
        if (thing && typeof thing === 'object' && typeof thing.code === 'string') return thing.code;
        const s = String(thing ?? '');
        const key = s.trim();
        if (this.named.has(key)) return this.named.get(key);
        if (this.library.has(key)) return this.library.get(key);
        if (PRESETS[key.toLowerCase()]) return PRESETS[key.toLowerCase()];
        if (!/\beffect\s*\(/.test(s)) throw new TypeError(`No shader called "${key}". Define it first, or pass GLSL with a vec4 effect(vec4 color, vec2 uv) function`);
        return s;
    }
    loadLibrary () {
        const saved = this.runtime.extensionStorage && this.runtime.extensionStorage.dimodShaders;
        this.library = new Map(Object.entries((saved && saved.library) || {}).filter(([, v]) => typeof v === 'string'));
    }
    saveLibrary () {
        (this.runtime.extensionStorage ||= {}).dimodShaders = {library: Object.fromEntries(this.library)};
        this.runtime.emitProjectChanged();
    }
    define (name, code) {
        const key = String(name).trim();
        if (!key) throw new TypeError('A shader needs a name');
        const src = this.source(code);
        this.check(src, false);
        this.named.set(key, src);
        return key;
    }
    program (code, screen) {
        const r = this.runtime.renderer;
        const key = `${screen ? 1 : 0}|${code}`;
        if (this.programs.has(key)) return this.programs.get(key);
        let log = '';
        const fs = HEAD + (screen ? SCREEN_HEAD : SPRITE_HEAD) + '#line 1\n' + code + (screen ? SCREEN_MAIN : SPRITE_MAIN);
        r._doExitDrawRegion();
        const p = r.exports.twgl.createProgramInfo(r._gl, [VERT, fs], undefined, undefined, msg => { log += msg; });
        const entry = p ? {p} : {error: errorText(log, code)};
        this.programs.set(key, entry);
        return entry;
    }
    check (code, screen) {
        if (!this.runtime.renderer) return '';
        const e = this.program(code, screen);
        this.error = e.error || '';
        if (e.error) throw new SyntaxError(`Shader didn't compile... ${e.error}`);
        return '';
    }
    setSprite (target, thing, uniforms) {
        const id = target.drawableID;
        if (thing === null || thing === undefined || thing === '') { this.sprites.delete(id); this.dirty(); return; }
        const code = this.source(thing);
        this.check(code, false);
        this.sprites.set(id, {code, name: this.nameOf(thing)});
        if (uniforms) Object.assign(this.uniformsOf(target), uniforms);
        this.hook();
        this.dirty();
    }
    setScreen (thing) {
        if (thing === null || thing === undefined || thing === '') { this.screen = null; this.dirty(); return; }
        const code = this.source(thing);
        this.check(code, true);
        this.screen = {code, name: this.nameOf(thing)};
        this.hook();
        this.dirty();
    }
    nameOf (thing) {
        const k = typeof thing === 'string' ? thing.trim() : '';
        return k && (this.named.has(k) || this.library.has(k) || PRESETS[k.toLowerCase()]) ? k : null;
    }
    uniformsOf (target) {
        let u = this.uniforms.get(target.drawableID);
        if (!u) this.uniforms.set(target.drawableID, (u = {}));
        return u;
    }
    spriteOf (target) { return this.sprites.get(target.drawableID) || null; }
    hook () {
        const r = this.runtime.renderer;
        if (this.hooked || !r || !r._gl) return;
        this.hooked = true;
        const engine = this;
        const drawThese = r._drawThese;
        const draw = r.draw;
        let main = false;
        r._drawThese = function (ids, mode, projection, opts) {
            if (main && mode === 'default' && engine.sprites.size) ids = ids.filter(id => !engine.sprites.has(id));
            return drawThese.call(this, ids, mode, projection, opts);
        };
        r.draw = function () {
            const drew = this.dirty;
            const active = engine.sprites.size || (engine.screen && engine.screen.code);
            main = !!active && !this.xrEnabled && !this._snapshotCallbacks.length;
            try { draw.call(this); } finally { main = false; }
            if (drew && active && !this.xrEnabled) engine.post();
        };
    }
    post () {
        const r = this.runtime.renderer, gl = r._gl, tw = r.exports.twgl;
        const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
        r._doExitDrawRegion();
        if (!this.T || this.T.W !== W || this.T.H !== H) {
            if (this.T) {
                for (const f of [...this.T.scene, this.T.layer, this.T.front]) { gl.deleteFramebuffer(f.framebuffer); f.attachments.forEach(a => gl.deleteTexture(a)); }
                gl.deleteTexture(this.T.frame);
                gl.deleteTexture(this.T.prev);
            }
            const fbo = () => tw.createFramebufferInfo(gl, [{format: gl.RGBA, type: gl.UNSIGNED_BYTE, min: gl.LINEAR, mag: gl.LINEAR, wrap: gl.CLAMP_TO_EDGE}], W, H);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            const canvasTex = () => {
                const t = tw.createTexture(gl, {width: W, height: H, min: gl.LINEAR, mag: gl.LINEAR, wrap: gl.CLAMP_TO_EDGE});
                gl.bindTexture(gl.TEXTURE_2D, t);
                gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.getContextAttributes().alpha ? gl.RGBA : gl.RGB, 0, 0, W, H, 0);
                return t;
            };
            this.T = {W, H, frame: canvasTex(), prev: canvasTex(), scene: [fbo(), fbo()], layer: fbo(), front: fbo(), s: 0, n: 0, seen: new Map()};
            this.quad = tw.createBufferInfoFromArrays(gl, {a_position: {numComponents: 2, data: [-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]}});
            this.copy = tw.createProgramInfo(gl, [VERT, COPY]);
        }
        const T = this.T;
        const pass = (p, target, u) => {
            tw.bindFramebufferInfo(gl, target);
            gl.useProgram(p.program);
            tw.setBuffersAndAttributes(gl, p, this.quad);
            tw.setUniforms(p, u);
            tw.drawBufferInfo(gl, this.quad);
        };
        const sprites = (ids, target) => {
            tw.bindFramebufferInfo(gl, target);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            if (ids.length) r._drawThese(ids, 'default', r._projection, {framebufferWidth: W, framebufferHeight: H});
            r._doExitDrawRegion();
            gl.disable(gl.BLEND);
        };
        try {
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.disable(gl.BLEND);
            gl.bindTexture(gl.TEXTURE_2D, T.frame);
            gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, W, H);
            let scene = T.frame;
            const stage = this.runtime.stageWidth || 480, stageH = this.runtime.stageHeight || 360;
            const m = this.runtime.ioDevices && this.runtime.ioDevices.mouse;
            const conv = o => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, uniformValue(v)]));
            const n = ++T.n;
            const track = (key, cx, cy) => {
                const last = T.seen.get(key);
                T.seen.set(key, {cx, cy, n});
                return last && last.n === n - 1 ? {motion: [cx - last.cx, cy - last.cy], fresh: 0} : {motion: [0, 0], fresh: 1};
            };
            const base = {u_prev: T.prev, time: performance.now() / 1000 % 3600, size: [W, H], mouse: m ? [m.getScratchX() / stage + 0.5, 0.5 - m.getScratchY() / stageH] : [0.5, 0.5]};
            const list = r._drawList;
            for (let i = 0; i < list.length; i++) {
                const id = list[i], s = this.sprites.get(id), d = r._allDrawables[id];
                if (!s || !d || !d.getVisible()) continue;
                const e = this.program(s.code, false);
                if (!e.p) continue;
                sprites([id], T.layer);
                sprites(list.slice(i + 1).filter(o => !this.sprites.has(o)), T.front);
                const b = d.getFastBounds();
                const rect = [b.left / stage + 0.5, 0.5 - b.top / stageH, b.right / stage + 0.5, 0.5 - b.bottom / stageH];
                const out = T.scene[T.s ^ 1];
                pass(e.p, out, {...base, ...track(id, (rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2), ...conv(this.uniforms.get(id)), u_scene: scene, u_layer: T.layer.attachments[0], u_front: T.front.attachments[0], u_rect: rect});
                scene = out.attachments[0];
                T.s ^= 1;
            }
            const sc = this.screen && this.screen.code ? this.program(this.screen.code, true) : null;
            if (sc && sc.p) pass(sc.p, null, {...base, ...track('screen', 0.5, 0.5), ...conv(this.screenUniforms), u_scene: scene, u_rect: [0, 0, 1, 1]});
            else if (scene !== T.frame) pass(this.copy, null, {u_scene: scene});
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.bindTexture(gl.TEXTURE_2D, T.prev);
            gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, W, H);
        } finally {
            tw.bindFramebufferInfo(gl, null);
            gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            r._regionId = null;
            r.dirty = true;
        }
    }
}
const chainCode = (a, b) => {
    const uniforms = new Map();
    const strip = code => code.replace(/^\s*uniform\s+(\w+)\s+(\w+)\s*;[^\n]*$/gm, (m, type, name) => { uniforms.set(name, `uniform ${type} ${name};`); return ''; });
    const A = strip(a).replace(/\beffect\s*\(/g, 'dimodEffectA(');
    const B = strip(b).replace(/\beffect\s*\(/g, 'dimodEffectB(').replace(/\bpixel\s*\(/g, 'dimodPixelB(');
    return [...uniforms.values(), A, 'vec4 dimodPixelB(vec2 uv) { return dimodEffectA(pixel(uv), uv); }', B,
        'vec4 effect(vec4 color, vec2 uv) { return dimodEffectB(dimodPixelB(uv), uv); }'].join('\n');
};
const uniformNames = code => [...String(code).matchAll(/^\s*uniform\s+(\w+)\s+(\w+)\s*;/gm)].map(m => ({type: m[1], name: m[2]}));
const previewFragment = code => [VERT, HEAD + SPRITE_HEAD + '#line 1\n' + code + SPRITE_MAIN];
let current = null;
const shadersOf = runtime => (current = runtime.dimodShaders ||= new ShaderEngine(runtime));
const shaderCode = name => {
    try { return current ? current.source(name) : PRESETS[String(name).toLowerCase()] || null; } catch (e) { return null; }
};
const ANIM_VERT = `attribute vec2 a_pos;
varying vec2 v_uv;
void main() { v_uv = a_pos; gl_Position = vec4(a_pos * 2.0 - 1.0, 0.0, 1.0); }`;
const animSource = code => [ANIM_VERT, HEAD.replace('return vec2(uv.x, 1.0 - uv.y);', 'return uv;') + SPRITE_HEAD + '#line 1\n' + code + SPRITE_MAIN];
export {PRESETS, ShaderEngine, animSource, shaderCode, chainCode, parseColor, previewFragment, shadersOf, uniformNames, uniformValue};
