import {CODE_THEMES, GODOT_MONACO, askConfirm, askPrompt, loadMonaco, monacoThemeName} from './dimod-ui';
import {PRESETS, parseColor, previewFragment, shadersOf, uniformNames} from './dimod-shaders';

const KEYWORDS = ['uniform', 'varying', 'attribute', 'const', 'return', 'if', 'else', 'for', 'while', 'do', 'break', 'continue', 'discard', 'in', 'out', 'inout', 'precision', 'highp', 'mediump', 'lowp', 'struct', 'true', 'false'];
const TYPES = ['void', 'bool', 'int', 'float', 'vec2', 'vec3', 'vec4', 'bvec2', 'bvec3', 'bvec4', 'ivec2', 'ivec3', 'ivec4', 'mat2', 'mat3', 'mat4', 'sampler2D'];
const BUILTINS = ['pixel', 'screen', 'local', 'global', 'rand', 'noise', 'time', 'size', 'mouse', 'effect', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'pow', 'exp', 'log', 'sqrt', 'abs', 'sign', 'floor', 'ceil', 'fract', 'mod', 'min', 'max', 'clamp', 'mix', 'step', 'smoothstep', 'length', 'distance', 'dot', 'cross', 'normalize', 'reflect', 'texture2D', 'radians', 'degrees'];
const TOKEN = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(\b\d+\.?\d*(?:e[+-]?\d+)?\b|\.\d+\b)|([A-Za-z_]\w*)|([^\sA-Za-z_\d]+)/g;

const palette = () => {
    const name = monacoThemeName();
    const def = name === 'dimod-godot' ? GODOT_MONACO : (CODE_THEMES.find(t => t.monaco === name) || {}).def;
    const dark = def ? def.base !== 'vs' : name !== 'vs';
    const rule = t => { const r = def && def.rules.find(x => x.token === t); return r && r.foreground ? `#${r.foreground}` : null; };
    return {
        bg: (def && def.colors && def.colors['editor.background']) || (dark ? '#1e1e1e' : '#fffffe'),
        fg: rule('') || (dark ? '#d4d4d4' : '#1f1f1f'),
        comment: rule('comment') || (dark ? '#6a9955' : '#008000'),
        number: rule('number') || (dark ? '#b5cea8' : '#098658'),
        keyword: rule('keyword') || (dark ? '#569cd6' : '#0000ff'),
        type: rule('type') || (dark ? '#4ec9b0' : '#267f99'),
        func: rule('type.identifier') || rule('keyword.control') || (dark ? '#dcdcaa' : '#795e26'),
        op: rule('operator') || rule('delimiter') || (dark ? '#d4d4d4' : '#1f1f1f')
    };
};
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const highlight = (code, p) => String(code).replace(TOKEN, (m, comment, number, word, op) => {
    const c = comment ? p.comment : number ? p.number : word ? (KEYWORDS.includes(word) ? p.keyword : TYPES.includes(word) ? p.type : BUILTINS.includes(word) ? p.func : null) : op ? p.op : null;
    return c ? `<span style="color:${c}">${esc(m)}</span>` : esc(m);
});

let xor = null;
const sampleImages = () => {
    if (xor) return xor;
    const make = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; };
    xor = {
        scene: make(256, 256, (x, w, h) => {
            x.fillStyle = '#1b1d22';
            x.fillRect(0, 0, w, h);
            x.fillStyle = '#23262d';
            for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) if ((i + j) % 2) x.fillRect(i * 16, j * 16, 16, 16);
        })
    };
    return xor;
};

const xorPixels = (shift, out) => {
    for (let y = 0; y < 256; y++) {
        for (let i = 0; i < 256; i++) {
            const inside = i >= 48 && i < 208 && y >= 48 && y < 208, v = ((i - 48 + shift) ^ (y - 48)) & 255, o = (y * 256 + i) * 4;
            out[o] = inside ? v : 0;
            out[o + 1] = inside ? (v * 2) & 255 : 0;
            out[o + 2] = inside ? 255 - v : 0;
            out[o + 3] = inside ? 255 : 0;
        }
    }
    return out;
};
const mountPreview = (canvas, onError) => {
    const gl = canvas.getContext('webgl', {premultipliedAlpha: true, preserveDrawingBuffer: false});
    if (!gl) return {set () {}, uniforms: {}, stop () {}};
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    const imgs = sampleImages();
    const tex = [imgs.scene, null, null, null].map((img, i) => {
        const t = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (img) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        return t;
    });
    let prog = null, raf = 0, alive = true, shift = 0, frames = 0;
    const t0 = performance.now(), uniforms = {}, xor = new Uint8Array(256 * 256 * 4);
    const compile = code => {
        const [vs, fs] = previewFragment(code);
        const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
        const f = sh(gl.FRAGMENT_SHADER, fs);
        if (!gl.getShaderParameter(f, gl.COMPILE_STATUS)) {
            const m = /ERROR:\s*\d+:(\d+):\s*(.*)/.exec(gl.getShaderInfoLog(f) || '');
            const lines = code.split('\n').length;
            return {error: m ? m[2].trim() : 'It didn\'t compile', line: m && +m[1] <= lines ? +m[1] : null};
        }
        const p = gl.createProgram();
        gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
        gl.attachShader(p, f);
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return {error: 'It didn\'t link... is there a vec4 effect(vec4 color, vec2 uv)?', line: null};
        return {p};
    };
    const frame = () => {
        if (!alive) return;
        if (prog) {
            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.useProgram(prog);
            const loc = gl.getAttribLocation(prog, 'a_position');
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
            const next = Math.floor((performance.now() - t0) / 1000 * 24);
            const ds = next - shift;
            shift = next;
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, tex[1]);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, xorPixels(shift, xor));
            ['u_scene', 'u_layer', 'u_front', 'u_prev'].forEach((n, i) => {
                gl.activeTexture(gl.TEXTURE0 + i);
                gl.bindTexture(gl.TEXTURE_2D, tex[i]);
                gl.uniform1i(gl.getUniformLocation(prog, n), i);
            });
            gl.uniform4f(gl.getUniformLocation(prog, 'u_rect'), 48 / 256, 48 / 256, 208 / 256, 208 / 256);
            gl.uniform2f(gl.getUniformLocation(prog, 'size'), canvas.width, canvas.height);
            gl.uniform2f(gl.getUniformLocation(prog, 'mouse'), 0.5, 0.5);
            gl.uniform1f(gl.getUniformLocation(prog, 'time'), (performance.now() - t0) / 1000);
            gl.uniform2f(gl.getUniformLocation(prog, 'motion'), -ds / 256, 0);
            gl.uniform1f(gl.getUniformLocation(prog, 'fresh'), frames++ ? 0 : 1);
            for (const [name, v] of Object.entries(uniforms)) {
                const loc2 = gl.getUniformLocation(prog, name);
                if (!loc2) continue;
                const a = [].concat(v).map(Number);
                gl[`uniform${a.length}fv`](loc2, a);
            }
            gl.drawArrays(gl.TRIANGLES, 0, 6);
            gl.activeTexture(gl.TEXTURE3);
            gl.bindTexture(gl.TEXTURE_2D, tex[3]);
            gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 0, 0, canvas.width, canvas.height, 0);
        }
        if (!canvas.isConnected && performance.now() - t0 > 3000) return stop();
        raf = requestAnimationFrame(frame);
    };
    const stop = () => {
        alive = false;
        cancelAnimationFrame(raf);
        const ext = gl.getExtension('WEBGL_lose_context');
        if (ext) ext.loseContext();
    };
    raf = requestAnimationFrame(frame);
    return {
        uniforms,
        set (code) {
            const r = compile(code);
            if (r.p) { prog = r.p; frames = 0; }
            if (onError) onError(r.error ? r : null);
            return r;
        },
        stop
    };
};

let glslReady = null;
const loadGlsl = () => glslReady || (glslReady = loadMonaco().then(m => {
    m.languages.register({id: 'glsl'});
    m.languages.setMonarchTokensProvider('glsl', {
        keywords: KEYWORDS, typeKeywords: TYPES, builtins: BUILTINS,
        tokenizer: {
            root: [
                [/[a-zA-Z_]\w*/, {cases: {'@keywords': 'keyword', '@typeKeywords': 'type', '@builtins': 'type.identifier', '@default': 'identifier'}}],
                [/\/\/.*$/, 'comment'],
                [/\/\*/, 'comment', '@comment'],
                [/\d*\.\d+([eE][-+]?\d+)?|\d+\.?([eE][-+]?\d+)?/, 'number'],
                [/[{}()[\]]/, 'delimiter'],
                [/[=><!~?:&|+\-*/^%,;.]+/, 'operator']
            ],
            comment: [[/[^/*]+/, 'comment'], [/\*\//, 'comment', '@pop'], [/[/*]/, 'comment']]
        }
    });
    m.languages.setLanguageConfiguration('glsl', {comments: {lineComment: '//', blockComment: ['/*', '*/']}, brackets: [['{', '}'], ['[', ']'], ['(', ')']],
        autoClosingPairs: [{open: '{', close: '}'}, {open: '[', close: ']'}, {open: '(', close: ')'}]});
    m.languages.registerCompletionItemProvider('glsl', {provideCompletionItems: (model, pos) => {
        const w = model.getWordUntilPosition(pos);
        const range = {startLineNumber: pos.lineNumber, endLineNumber: pos.lineNumber, startColumn: w.startColumn, endColumn: w.endColumn};
        return {suggestions: [...BUILTINS.map(b => ({label: b, kind: m.languages.CompletionItemKind.Function, insertText: b, range})),
            ...TYPES.map(t => ({label: t, kind: m.languages.CompletionItemKind.Class, insertText: t, range})),
            ...KEYWORDS.map(k => ({label: k, kind: m.languages.CompletionItemKind.Keyword, insertText: k, range}))]};
    }});
    return m;
}));

const CSS = `
.dsm{display:flex;gap:12px;height:min(72vh,640px);min-height:420px;font-size:13px;color:var(--text-primary,#575e75)}
.dsm-list{width:180px;flex-shrink:0;display:flex;flex-direction:column;gap:2px;overflow:auto;border-right:1px solid var(--ui-black-transparent,#0002);padding-right:8px}
.dsm-head{font-weight:bold;opacity:.7;margin:8px 0 4px;font-size:11px;text-transform:uppercase;letter-spacing:.04em}
.dsm-item{all:unset;cursor:pointer;padding:5px 8px;border-radius:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsm-item:hover{background:var(--ui-black-transparent,#0001)}
.dsm-item.on{background:#13a89e;color:#fff}
.dsm-new{all:unset;cursor:pointer;padding:6px 8px;border-radius:6px;border:1px dashed #13a89e;color:#13a89e;font-weight:bold;text-align:center;margin-bottom:4px}
.dsm-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:8px}
.dsm-bar{display:flex;gap:6px;align-items:center}
.dsm-name{flex:1;min-width:0;font:inherit;font-weight:bold;font-size:15px;padding:5px 8px;border-radius:6px;border:1px solid var(--ui-black-transparent,#0002);background:transparent;color:inherit}
.dsm-btn{all:unset;cursor:pointer;padding:5px 10px;border-radius:6px;background:var(--ui-black-transparent,#0001);font-weight:bold}
.dsm-btn:hover{filter:brightness(.95)}
.dsm-btn.danger{color:#e5484d}
.dsm-code{flex:1;min-height:0;border-radius:8px;overflow:hidden;border:1px solid var(--ui-black-transparent,#0002)}
.dsm-err{min-height:18px;font-family:monospace;font-size:12px;color:#e5484d}
.dsm-err.ok{color:#2f9e5b}
.dsm-side{width:260px;flex-shrink:0;display:flex;flex-direction:column;gap:8px;overflow:auto}
.dsm-side canvas{width:256px;height:256px;border-radius:8px;border:2px solid #13a89e;image-rendering:pixelated;background:#1b1d22}
.dsm-u{display:flex;flex-direction:column;gap:2px}
.dsm-u label{display:flex;justify-content:space-between;font-weight:bold}
.dsm-u input[type=range]{width:100%;accent-color:#13a89e}
.dsm-hint{opacity:.7;font-size:12px;line-height:1.4}
`;
let cssIn = false;
const h = (tag, props = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'class') el.className = v; else el[k] = v;
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined) el.append(kid);
    return el;
};
const starter = `uniform float amount;

vec4 effect(vec4 color, vec2 uv) {
    vec2 p = local(uv);
    float a = amount == 0.0 ? 1.0 : amount;
    return pixel(uv + vec2(sin(p.y * 10.0 + time * 4.0) * 0.01 * a, 0.0));
}`;

const openShaderManager = async (runtime, pick = null) => {
    if (!window.dimodPaintModal) return;
    if (!cssIn) { document.head.append(h('style', {textContent: CSS})); cssIn = true; }
    const engine = shadersOf(runtime);
    let editor = null, preview = null, current = null, timer = 0;
    const {node, close} = await window.dimodPaintModal('Shader manager', () => cleanup());
    const cleanup = () => {
        clearTimeout(timer);
        if (editor) { editor.getModel().dispose(); editor.dispose(); }
        if (preview) preview.stop();
    };
    const list = h('div', {class: 'dsm-list'});
    const name = h('input', {class: 'dsm-name', spellcheck: false, title: 'Shader name'});
    const err = h('div', {class: 'dsm-err'});
    const code = h('div', {class: 'dsm-code'});
    const canvas = h('canvas', {width: 256, height: 256});
    const sliders = h('div', {class: 'dsm-u'});
    const del = h('button', {class: 'dsm-btn danger', textContent: 'Delete', title: 'Delete this shader'});
    const copy = h('button', {class: 'dsm-btn', textContent: 'Duplicate'});
    node.append(h('div', {class: 'dsm'},
        list,
        h('div', {class: 'dsm-main'}, h('div', {class: 'dsm-bar'}, name, copy, del), code, err),
        h('div', {class: 'dsm-side'}, canvas, sliders)));
    preview = mountPreview(canvas, e => {
        err.className = e ? 'dsm-err' : 'dsm-err ok';
        err.textContent = e ? (e.line ? `Line ${e.line}: ${e.error}` : e.error) : 'Compiles';
    });
    let monacoRef = null;
    const monacoMarkers = e => {
        if (!editor || !monacoRef) return;
        monacoRef.editor.setModelMarkers(editor.getModel(), 'glsl', e && e.line ? [{startLineNumber: e.line, endLineNumber: e.line, startColumn: 1, endColumn: 1000, message: e.error, severity: 8}] : []);
    };
    const buildSliders = src => {
        sliders.replaceChildren(...uniformNames(src).filter(u => ['float', 'vec3', 'vec4'].includes(u.type)).map(u => {
            const out = h('span');
            if (u.type === 'float') {
                const r = h('input', {type: 'range', min: 0, max: 5, step: 0.01, value: preview.uniforms[u.name] ?? 1});
                const sync = () => { preview.uniforms[u.name] = +r.value; out.textContent = (+r.value).toFixed(2); };
                r.addEventListener('input', sync);
                sync();
                return h('div', {class: 'dsm-u'}, h('label', {}, u.name, out), r);
            }
            const c = h('input', {type: 'color', value: '#ff66cc'});
            const sync = () => { preview.uniforms[u.name] = u.type === 'vec4' ? [...parseColor(c.value), 1] : parseColor(c.value); };
            c.addEventListener('input', sync);
            sync();
            return h('div', {class: 'dsm-u'}, h('label', {}, u.name), c);
        }));
    };
    const isPreset = () => current && current.preset;
    const select = item => {
        current = item;
        name.value = item.name;
        name.readOnly = !!item.preset;
        del.style.display = item.preset ? 'none' : '';
        copy.textContent = item.preset ? 'Copy to my shaders' : 'Duplicate';
        const src = item.preset ? PRESETS[item.name] : engine.library.get(item.name) || '';
        if (editor) { editor.setValue(src); editor.updateOptions({readOnly: !!item.preset}); editor.setScrollPosition({scrollLeft: 0, scrollTop: 0}); }
        buildSliders(src);
        const r = preview.set(src);
        monacoMarkers(r.error ? r : null);
        renderList();
    };
    const renderList = () => {
        const mine = [...engine.library.keys()];
        list.replaceChildren(...[
            h('button', {class: 'dsm-new', textContent: '+ New shader', onclick: async () => {
                const n = await askPrompt('Name it', {title: 'New shader', initial: 'my shader'});
                if (!n || !n.trim()) return;
                const key = uniq(n.trim());
                engine.library.set(key, starter);
                engine.saveLibrary();
                select({name: key});
            }}),
            h('div', {class: 'dsm-head', textContent: 'Your shaders'}),
            mine.length ? mine.map(n => h('button', {class: `dsm-item${current && !current.preset && current.name === n ? ' on' : ''}`, textContent: n, onclick: () => select({name: n})})) :
                h('div', {class: 'dsm-hint', textContent: 'None yet. Copy a preset or make a new one.'}),
            h('div', {class: 'dsm-head', textContent: 'Presets'}),
            Object.keys(PRESETS).map(n => h('button', {class: `dsm-item${current && current.preset && current.name === n ? ' on' : ''}`, textContent: n, onclick: () => select({name: n, preset: true})}))].flat());
    };
    const uniq = base => {
        let n = base, i = 2;
        while (engine.library.has(n) || PRESETS[n.toLowerCase()]) n = `${base} ${i++}`;
        return n;
    };
    name.addEventListener('change', () => {
        if (isPreset() || !current) return;
        const next = name.value.trim();
        if (!next || next === current.name) { name.value = current.name; return; }
        const key = uniq(next), src = engine.library.get(current.name);
        engine.library.delete(current.name);
        engine.library.set(key, src);
        engine.saveLibrary();
        select({name: key});
    });
    copy.addEventListener('click', () => {
        if (!current) return;
        const key = uniq(current.preset ? current.name : `${current.name} copy`);
        engine.library.set(key, current.preset ? PRESETS[current.name] : engine.library.get(current.name));
        engine.saveLibrary();
        select({name: key});
    });
    del.addEventListener('click', async () => {
        if (!current || isPreset()) return;
        if (!await askConfirm(`Delete "${current.name}"? Blocks that use it by name stop working.`, {title: 'Delete shader'})) return;
        engine.library.delete(current.name);
        engine.saveLibrary();
        const first = [...engine.library.keys()][0];
        select(first ? {name: first} : {name: Object.keys(PRESETS)[0], preset: true});
    });
    const m = await loadGlsl();
    monacoRef = m;
    editor = m.editor.create(code, {value: '', language: 'glsl', theme: monacoThemeName(), minimap: {enabled: false}, automaticLayout: true,
        fontSize: 13, scrollBeyondLastLine: false, tabSize: 4, fixedOverflowWidgets: true, wordWrap: 'on'});
    editor.onDidChangeModelContent(() => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            const src = editor.getValue();
            const r = preview.set(src);
            monacoMarkers(r.error ? r : null);
            buildSliders(src);
            if (current && !current.preset) { engine.library.set(current.name, src); engine.saveLibrary(); }
        }, 250);
    });
    const start = pick && engine.library.has(pick) ? {name: pick} : pick && PRESETS[pick] ? {name: pick, preset: true} :
        engine.library.size ? {name: [...engine.library.keys()][0]} : {name: 'wobble', preset: true};
    select(start);
    return close;
};

const SECRET = 'dimodShaders-default';
const installCodeField = () => {
    const SB = window.ScratchBlocks;
    if (!SB || !SB.FieldCustom || SB.__dimodGlslField) return !!(SB && SB.__dimodGlslField);
    SB.__dimodGlslField = true;
    const template = document.createElement('div');
    template.setAttribute('style', 'display:flex;padding-top:6px;width:280px;height:120px;');
    template.append(document.createElement('div'));
    SB.FieldCustom.registerInput('dimodShaders-glsl', template, field => {
        const host = field.inputSource.firstChild, srcBlock = field.sourceBlock_;
        if (!srcBlock) return;
        const parent = srcBlock.parentBlock_ || srcBlock;
        const p = palette();
        host.style.height = '120px';
        const box = host.firstChild;
        box.setAttribute('style', `position:relative;width:100%;height:calc(100% - 8px);border-radius:8px;background:${p.bg};overflow:hidden;font:12px/1.45 ui-monospace,Menlo,Consolas,monospace;`);
        const pre = h('pre', {});
        const ta = h('textarea', {spellcheck: false});
        const common = 'position:absolute;inset:0;margin:0;padding:6px 8px;white-space:pre;overflow:auto;font:inherit;tab-size:4;box-sizing:border-box;';
        pre.setAttribute('style', `${common}color:${p.fg};pointer-events:none;`);
        ta.setAttribute('style', `${common}color:transparent;caret-color:${p.fg};background:transparent;border:0;outline:0;resize:none;`);
        box.replaceChildren(pre, ta);
        let value = field.getValue();
        if (value === SECRET || !value) value = starter;
        ta.value = value;
        field.setValue(value);
        const paint = () => { pre.innerHTML = `${highlight(ta.value, p)}\n`; pre.scrollTop = ta.scrollTop; pre.scrollLeft = ta.scrollLeft; };
        paint();
        ta.addEventListener('input', () => { field.setValue(ta.value); paint(); });
        ta.addEventListener('scroll', paint);
        ta.addEventListener('keydown', e => {
            e.stopPropagation();
            if (e.key !== 'Tab') return;
            e.preventDefault();
            const s = ta.selectionStart;
            ta.setRangeText('    ', s, ta.selectionEnd, 'end');
            field.setValue(ta.value);
            paint();
        });
        const off = () => { SB.mainWorkspace.allowDragging = true; parent.setMovable(true); };
        SB.bindEventWithChecks_(ta, 'mousedown', field, e => {
            e.stopPropagation();
            SB.mainWorkspace.allowDragging = false;
            parent.setMovable(false);
            ta.focus();
        });
        ta.addEventListener('blur', off);
        const pe = () => { ta.style.pointerEvents = parent.isInFlyout || (parent.svgGroup_ && parent.svgGroup_.classList.contains('blocklyDragging')) ? 'none' : 'all'; };
        pe();
        if (parent.svgGroup_) {
            const set = parent.svgGroup_.setAttribute;
            parent.svgGroup_.setAttribute = (...args) => { set.apply(parent.svgGroup_, args); if (args[0] === 'class') pe(); };
        }
    }, () => {}, () => {});
    return true;
};

const installShape = () => {
    const SB = window.ScratchBlocks;
    if (!SB || !SB.BlockSvg || !SB.BlockSvg.registerCustomShape || SB.__dimodShaderShape) return;
    SB.__dimodShaderShape = true;
    const pad = (a, b, c) => Math.max((c.renderHeight - SB.BlockSvg.MIN_BLOCK_Y_REPORTER) / 2, 0) + 6;
    SB.BlockSvg.registerCustomShape('dimodShader', {
        emptyInputPath: 'm 16 0 h 16 l 9 6.4 l 7 9.6 l -7 9.6 l -9 6.4 h -16 l -9 -6.4 l -7 -9.6 l 7 -9.6 l 9 -6.4 z',
        emptyInputWidth: 12 * SB.BlockSvg.GRID_UNIT,
        leftPath: b => {
            const w = b.height / 2, hh = b.height;
            return [`l ${-w * 0.55} ${-hh * 0.2}`, `l ${-w * 0.45} ${-hh * 0.3}`, `l ${w * 0.45} ${-hh * 0.3}`, `l ${w * 0.55} ${-hh * 0.2}`];
        },
        rightPath: b => {
            const w = b.edgeShapeWidth_, hh = w * 2;
            return [`l ${w * 0.55} ${hh * 0.2}`, `l ${w * 0.45} ${hh * 0.3}`, `l ${-w * 0.45} ${hh * 0.3}`, `l ${-w * 0.55} ${hh * 0.2}`];
        },
        blockPaddingStart: pad,
        blockPaddingEnd: pad
    });
};

export {SECRET, highlight, installCodeField, installShape, mountPreview, openShaderManager, palette};
