import BlockType from 'scratch-vm/src/extension-support/block-type';
import ArgumentType from 'scratch-vm/src/extension-support/argument-type';
import Cast from 'scratch-vm/src/util/cast';
import {PRESETS, chainCode, shadersOf, uniformNames} from './dimod-shaders';
import {SECRET, installCodeField, installShape, mountPreview, openShaderManager} from './dimod-shader-ui';

const EXTENSION_ID = 'dimodShaders';
const ICON = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="9" fill="#13a89e" stroke="#0b7f77" stroke-width="2"/><path d="M10 3.6 L15.4 10 Q14.1 10.3 14.1 11.6 Q14.0 12.9 12.7 13.2 Q11.4 13.5 11.3 14.8 Q11.3 16.1 10.0 16.4 Q9.9 15.1 8.7 14.8 Q7.4 14.5 7.3 13.2 Q7.2 11.9 5.9 11.6 Q4.7 11.3 4.6 10.0 Z" fill="#fff"/></svg>')}`;
const span = text => {
    const el = document.createElement('span');
    el.textContent = text;
    el.style.whiteSpace = 'nowrap';
    return el;
};

class ShaderType {
    customId = 'dimodShader';
    constructor (code = '', name = '', uniforms = {}) {
        this.code = String(code);
        this.name = String(name || '');
        this.uniforms = {...uniforms};
    }
    static toShader (x, engine) {
        if (x instanceof ShaderType) return x;
        if (x && typeof x === 'object' && typeof x.code === 'string') return new ShaderType(x.code, x.name, x.uniforms);
        const s = Cast.toString(x).trim();
        if (!s) return null;
        return new ShaderType(engine.source(s), engine.nameOf(s) || '');
    }
    jwArrayHandler () { return this.name ? `Shader ${this.name}` : 'Shader'; }
    toString () { return this.name || this.code; }
    toMonitorContent = () => span(this.name || 'shader');
    toReporterContent () {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 160;
        canvas.setAttribute('style', 'width:160px;height:160px;border-radius:8px;border:2px solid #0b7f77;box-sizing:border-box;image-rendering:pixelated;background:#1b1d22');
        const label = span(this.name ? `Shader · ${this.name}` : `Shader · ${this.code.split('\n').length} lines`);
        label.style.fontWeight = 'bold';
        const root = document.createElement('div');
        root.setAttribute('style', 'display:flex;flex-direction:column;align-items:center;gap:6px;width:180px');
        root.append(canvas, label);
        const preview = mountPreview(canvas);
        Object.assign(preview.uniforms, this.uniforms);
        const r = preview.set(this.code);
        if (r.error) label.textContent = `Doesn't compile: ${r.error}`;
        return root;
    }
    toJSON () { return {name: this.name, code: this.code, uniforms: this.uniforms}; }
}

const Shader = {
    Type: ShaderType,
    Block: {blockType: BlockType.REPORTER, blockShape: 'dimodShader', forceOutputType: 'Shader', disableMonitor: true},
    Argument: {shape: 'dimodShader', exemptFromNormalization: true, check: ['Shader'], fillIn: 'preset'}
};

class ShaderBlocks {
    constructor (runtime) {
        this.runtime = runtime;
        this.engine = shadersOf(runtime);
        runtime.dimodShaderType = Shader;
        if (runtime.registerSerializer) runtime.registerSerializer('dimodShader', v => v.toJSON(), v => new ShaderType(v.code, v.name, v.uniforms));
        const ready = () => { installShape(); installCodeField(); };
        ready();
        if (runtime.vm) runtime.vm.on('workspaceUpdate', ready);
    }
    getInfo () {
        installShape();
        installCodeField();
        const s = Shader.Argument;
        const text = (v) => ({type: ArgumentType.STRING, defaultValue: v});
        return {
            id: EXTENSION_ID,
            name: 'Shaders',
            color1: '#13a89e',
            color2: '#0f958c',
            color3: '#0b7f77',
            menuIconURI: ICON,
            blocks: [
                {opcode: 'openManager', blockType: BlockType.BUTTON, text: 'Open shader manager'},
                {opcode: 'preset', text: 'shader [PRESET]', arguments: {PRESET: {type: ArgumentType.STRING, menu: 'presets', defaultValue: 'wobble'}}, ...Shader.Block},
                {opcode: 'named', text: 'shader named [NAME]', arguments: {NAME: {type: ArgumentType.STRING, menu: 'library', defaultValue: ''}}, ...Shader.Block},
                {opcode: 'glsl', text: 'GLSL [CODE]', arguments: {CODE: {fillIn: 'glslInput'}}, ...Shader.Block},
                {opcode: 'glslInput', text: '[CODE]', blockType: BlockType.REPORTER, hideFromPalette: true, disableMonitor: true,
                    arguments: {CODE: {type: ArgumentType.CUSTOM, id: 'dimodShaders-glsl', defaultValue: SECRET}}},
                '---',
                {opcode: 'withValue', text: '[SHADER] with [UNIFORM] = [VALUE]', arguments: {SHADER: s, UNIFORM: text('amount'), VALUE: text('2')}, ...Shader.Block},
                {opcode: 'chain', text: '[A] then [B]', arguments: {A: s, B: s}, ...Shader.Block},
                {opcode: 'replace', text: 'replace [FIND] with [WITH] in [SHADER]', arguments: {FIND: text('0.01'), WITH: text('0.05'), SHADER: s}, ...Shader.Block},
                {opcode: 'code', blockType: BlockType.REPORTER, text: 'GLSL of [SHADER]', arguments: {SHADER: s}},
                {opcode: 'uniformsOf', blockType: BlockType.REPORTER, text: 'values of [SHADER]', arguments: {SHADER: s}},
                {opcode: 'compiles', blockType: BlockType.BOOLEAN, text: '[SHADER] compiles?', arguments: {SHADER: s}},
                {opcode: 'error', blockType: BlockType.REPORTER, text: 'last shader error'},
                '---',
                {opcode: 'setMine', blockType: BlockType.COMMAND, text: 'set my shader to [SHADER]', arguments: {SHADER: s}, filter: ['sprite']},
                {opcode: 'setMyValue', blockType: BlockType.COMMAND, text: 'set my shader [UNIFORM] to [VALUE]', arguments: {UNIFORM: text('amount'), VALUE: text('2')}, filter: ['sprite']},
                {opcode: 'clearMine', blockType: BlockType.COMMAND, text: 'clear my shader', filter: ['sprite']},
                {opcode: 'mine', text: 'my shader', ...Shader.Block, filter: ['sprite']},
                '---',
                {opcode: 'setScreen', blockType: BlockType.COMMAND, text: 'set screen shader to [SHADER]', arguments: {SHADER: s}},
                {opcode: 'setScreenValue', blockType: BlockType.COMMAND, text: 'set screen shader [UNIFORM] to [VALUE]', arguments: {UNIFORM: text('amount'), VALUE: text('1')}},
                {opcode: 'clearScreen', blockType: BlockType.COMMAND, text: 'clear screen shader'},
                {opcode: 'screen', text: 'screen shader', ...Shader.Block}
            ],
            menus: {
                presets: {acceptReporters: false, items: Object.keys(PRESETS)},
                library: {acceptReporters: true, items: 'libraryMenu'}
            }
        };
    }
    libraryMenu () {
        const names = [...this.engine.library.keys()];
        return names.length ? names : [{text: '(open the shader manager)', value: ''}];
    }
    openManager () { openShaderManager(this.runtime); }
    shader (x) {
        try {
            const s = ShaderType.toShader(x, this.engine);
            if (s) this.engine.check(s.code, false);
            return s;
        } catch (e) {
            this.engine.error = e.message;
            return null;
        }
    }
    apply (fn) {
        try {
            fn();
            this.engine.error = '';
        } catch (e) { this.engine.error = e.message; }
    }
    preset ({PRESET}) { return this.shader(Cast.toString(PRESET).toLowerCase()) || ''; }
    named ({NAME}) { return this.shader(NAME) || ''; }
    glsl ({CODE}) { return this.shader(CODE === SECRET ? '' : CODE) || ''; }
    glslInput ({CODE}) { return CODE; }
    withValue ({SHADER, UNIFORM, VALUE}) {
        const s = this.shader(SHADER);
        return s ? new ShaderType(s.code, s.name, {...s.uniforms, [Cast.toString(UNIFORM)]: VALUE}) : '';
    }
    chain ({A, B}) {
        const a = this.shader(A), b = this.shader(B);
        if (!a || !b) return a || b || '';
        return this.shader(new ShaderType(chainCode(a.code, b.code), '', {...a.uniforms, ...b.uniforms})) || '';
    }
    replace ({FIND, WITH, SHADER}) {
        const s = this.shader(SHADER);
        return s ? this.shader(new ShaderType(s.code.split(Cast.toString(FIND)).join(Cast.toString(WITH)), '', s.uniforms)) || '' : '';
    }
    code ({SHADER}) { const s = this.shader(SHADER); return s ? s.code : ''; }
    uniformsOf ({SHADER}) { const s = this.shader(SHADER); return s ? uniformNames(s.code).map(u => u.name).join(', ') : ''; }
    compiles ({SHADER}) { return !!this.shader(SHADER); }
    error () { return this.engine.error; }
    setMine ({SHADER}, util) {
        const s = this.shader(SHADER);
        if (s) this.apply(() => this.engine.setSprite(util.target, s.name || s.code, s.uniforms));
    }
    setMyValue ({UNIFORM, VALUE}, util) { this.engine.uniformsOf(util.target)[Cast.toString(UNIFORM)] = VALUE; }
    clearMine (args, util) { this.engine.setSprite(util.target, null); }
    mine (args, util) {
        const s = this.engine.spriteOf(util.target);
        return s ? new ShaderType(s.code, s.name || '', this.engine.uniformsOf(util.target)) : '';
    }
    setScreen ({SHADER}) {
        const s = this.shader(SHADER);
        if (s) this.apply(() => { this.engine.setScreen(s.name || s.code); Object.assign(this.engine.screenUniforms, s.uniforms); });
    }
    setScreenValue ({UNIFORM, VALUE}) { this.engine.screenUniforms[Cast.toString(UNIFORM)] = VALUE; }
    clearScreen () { this.engine.setScreen(null); }
    screen () { return this.engine.screen ? new ShaderType(this.engine.screen.code, this.engine.screen.name || '', this.engine.screenUniforms) : ''; }
}

const installShadersVM = vm => {
    if (vm.__dimodShadersInstalled) return;
    vm.__dimodShadersInstalled = true;
    shadersOf(vm.runtime);
    vm.extensionManager.addBuiltinExtension(EXTENSION_ID, ShaderBlocks);
};
export {EXTENSION_ID, Shader, ShaderBlocks, ShaderType, installShadersVM};
