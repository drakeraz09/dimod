#!/usr/bin/env python3
# Reapplies dimod's patches to node_modules (lost on reinstall). Usage: apply-node-patches.py [root ...]  (default: this folder)
# 1. scratch-svg-renderer sanitizer keeps same-document <use>   2. sprite blend modes (render + vm)   3. line boil effect
import os, sys

def patch(path, edits):
    if not os.path.exists(path):
        return
    s = open(path).read()
    changed = False
    for marker, old, new, *n in edits:
        if marker in s:
            continue
        if old not in s:
            print('MISSING anchor in', path, old[:50])
            continue
        s = s.replace(old, new, n[0] if n else 1)
        changed = True
    if changed:
        open(path, 'w').write(s)
        print('patched', path)

for root in sys.argv[1:] or [os.path.dirname(os.path.abspath(__file__))]:
    for app in ('studio-src', 'packager-src'):
        nm = os.path.join(root, app, 'node_modules')
        patch(nm + '/scratch-svg-renderer/src/sanitize-svg.js', [('dimod-use', """sanitizeSvg.sanitizeSvgText = function (rawSvgText) {
    let sanitizedText = DOMPurify.sanitize(rawSvgText, {
        USE_PROFILES: {svg: true}
    });""", """// dimod-use: keep <use> but only with same-document "#id" references
DOMPurify.addHook('uponSanitizeAttribute', (node, data) => {
    if (node.nodeName && node.nodeName.toLowerCase() === 'use' && /^(xlink:)?href$/.test(data.attrName) &&
        !/^#[\\w-]+$/.test(data.attrValue)) data.keepAttr = false;
});

sanitizeSvg.sanitizeSvgText = function (rawSvgText) {
    let sanitizedText = DOMPurify.sanitize(rawSvgText, {
        USE_PROFILES: {svg: true},
        ADD_TAGS: ['use']
    });""")])
        patch(nm + '/scratch-render/src/Drawable.js', [('dimod-blend', "        this._visible = true;\n", "        this._visible = true;\n        this.blendMode = null; // dimod-blend\n")])
        patch(nm + '/scratch-render/src/RenderWebGL.js', [
            ('dimod-blend', """            twgl.setUniforms(currentShader, uniforms);
            twgl.drawBufferInfo(gl, this._bufferInfo, gl.TRIANGLES);
        }

        this._regionId = null;""", """            twgl.setUniforms(currentShader, uniforms);
            // dimod-blend: per-sprite blend mode (default draw only)
            const blended = drawable.blendMode && drawMode === ShaderManager.DRAW_MODE.default;
            if (blended) this._setBlendMode(drawable.blendMode);
            twgl.drawBufferInfo(gl, this._bufferInfo, gl.TRIANGLES);
            if (blended) this._setBlendMode(null);
        }

        this._regionId = null;"""),
            ('_setBlendMode (', """    updateDrawableVisible (drawableID, visible) {""", """    _setBlendMode (mode) {
        const gl = this._gl;
        gl.blendEquation(mode === 'lighten' ? gl.MAX : mode === 'subtract' ? gl.FUNC_REVERSE_SUBTRACT : gl.FUNC_ADD);
        if (mode === 'multiply') gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA);
        else if (mode === 'screen') gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
        else if (mode === 'exclusion' || mode === 'invert') gl.blendFuncSeparate(gl.ONE_MINUS_DST_COLOR, gl.ONE_MINUS_SRC_COLOR, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        else if (mode === 'erase') gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
        else if (mode === 'add' || mode === 'additive' || mode === 'lighten' || mode === 'subtract') gl.blendFunc(gl.ONE, gl.ONE);
        else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }

    updateDrawableBlendMode (drawableID, mode) {
        const drawable = this._allDrawables[drawableID];
        if (!drawable) return;
        drawable.blendMode = mode && mode !== 'normal' ? mode : null;
        this.dirty = true;
    }

    updateDrawableVisible (drawableID, visible) {""")])
        rt = nm + '/scratch-vm/src/sprites/rendered-target.js'
        patch(rt, [
            ('dimod-blend', "        this.rotationStyle = RenderedTarget.ROTATION_STYLE_ALL_AROUND;\n", "        this.rotationStyle = RenderedTarget.ROTATION_STYLE_ALL_AROUND;\n        this.blendMode = 'normal'; // dimod-blend\n"),
            ('setBlendMode (', "    setEffect (effectName, value) { // used by compiler", """    setBlendMode (mode) {
        this.blendMode = mode;
        if (this.renderer) this.renderer.updateDrawableBlendMode(this.drawableID, mode);
        if (this.visible) this.emitVisualChange();
    }

    setEffect (effectName, value) { // used by compiler"""),
            ('this.renderer.updateDrawableBlendMode(this.drawableID, this.blendMode)', "            this.renderer.updateDrawableVisible(this.drawableID, this.visible);\n", "            this.renderer.updateDrawableVisible(this.drawableID, this.visible);\n            this.renderer.updateDrawableBlendMode(this.drawableID, this.blendMode);\n"),
            ('newClone.blendMode', "        newClone.rotationStyle = this.rotationStyle;\n", "        newClone.rotationStyle = this.rotationStyle;\n        newClone.blendMode = this.blendMode;\n"),
            ('newTarget.blendMode', "            newTarget.rotationStyle = this.rotationStyle;\n", "            newTarget.rotationStyle = this.rotationStyle;\n            newTarget.blendMode = this.blendMode;\n")])
        patch(nm + '/scratch-vm/src/serialization/sb3.js', [
            ('obj.blendMode', "        obj.rotationStyle = target.rotationStyle;\n", "        obj.rotationStyle = target.rotationStyle;\n        if (target.blendMode && target.blendMode !== 'normal') obj.blendMode = target.blendMode;\n"),
            ("target.blendMode = object", "    if (object.hasOwnProperty('rotationStyle')) {\n        target.rotationStyle = object.rotationStyle;\n    }\n", "    if (object.hasOwnProperty('rotationStyle')) {\n        target.rotationStyle = object.rotationStyle;\n    }\n    if (object.blendMode) target.blendMode = object.blendMode;\n")])
        patch(nm + '/scratch-vm/src/blocks/scratch3_looks.js', [
            ('looks_setblendmode', "            looks_seteffectto: this.setEffect,\n", "            looks_seteffectto: this.setEffect,\n            looks_setblendmode: (args, util) => util.target.setBlendMode(['multiply', 'screen', 'add', 'subtract', 'lighten', 'exclusion', 'erase'].includes(args.MODE) ? args.MODE : 'normal'),\n"),
            ('looks_blendmode', "            looks_getEffectValue: this.getEffectValue,\n", "            looks_getEffectValue: this.getEffectValue,\n            looks_blendmode: (args, util) => util.target.blendMode || 'normal',\n")])
        patch(nm + '/scratch-render/src/RenderWebGL.js', [
            ('dimod-backdrop', """            if (blended) this._setBlendMode(drawable.blendMode);
            twgl.drawBufferInfo(gl, this._bufferInfo, gl.TRIANGLES);
            if (blended) this._setBlendMode(null);""", """            const shaderMode = blended ? DIMOD_SHADER_BLENDS.indexOf(drawable.blendMode) + 1 : 0; // dimod-backdrop
            if (shaderMode) {
                const bd = this._dimodBackdrop(gl);
                twgl.setUniforms(currentShader, {u_dimodBlend: shaderMode, u_dimodBackdrop: bd.tex, u_dimodVp: bd.vp});
            } else if (blended) this._setBlendMode(drawable.blendMode);
            twgl.drawBufferInfo(gl, this._bufferInfo, gl.TRIANGLES);
            if (shaderMode) twgl.setUniforms(currentShader, {u_dimodBlend: 0});
            else if (blended) this._setBlendMode(null);"""),
            ('_dimodBackdrop (', """    _setBlendMode (mode) {""", """    _dimodBackdrop (gl) {
        const vp = gl.getParameter(gl.VIEWPORT);
        let bd = this._dimodBd;
        if (!bd) bd = this._dimodBd = {tex: gl.createTexture(), w: 0, h: 0, vp: [0, 0, 1, 1]};
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, bd.tex);
        if (bd.w !== vp[2] || bd.h !== vp[3]) {
            gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGB, vp[0], vp[1], vp[2], vp[3], 0);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            bd.w = vp[2];
            bd.h = vp[3];
        } else gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, vp[0], vp[1], vp[2], vp[3]);
        gl.activeTexture(gl.TEXTURE0);
        bd.vp = [vp[0], vp[1], vp[2], vp[3]];
        return bd;
    }

    _setBlendMode (mode) {"""),
            ('DIMOD_SHADER_BLENDS =', "class RenderWebGL extends EventEmitter {", "const DIMOD_SHADER_BLENDS = ['darken', 'difference', 'overlay', 'hardlight', 'softlight', 'dodge', 'burn']; // dimod-backdrop\n\nclass RenderWebGL extends EventEmitter {")])
        patch(nm + '/scratch-render/src/shaders/sprite.frag.glsl', [
            ('dimod-backdrop', "uniform sampler2D u_skin;\n", """uniform sampler2D u_skin;
#ifdef DRAW_MODE_default
uniform float u_dimodBlend; // dimod-backdrop
uniform sampler2D u_dimodBackdrop;
uniform vec4 u_dimodVp;
vec3 dimodBlend(float m, vec3 s, vec3 b) {
	if (m < 1.5) return min(s, b);
	if (m < 2.5) return abs(b - s);
	if (m < 3.5) return mix(2.0 * b * s, 1.0 - 2.0 * (1.0 - b) * (1.0 - s), step(0.5, b));
	if (m < 4.5) return mix(2.0 * b * s, 1.0 - 2.0 * (1.0 - b) * (1.0 - s), step(0.5, s));
	if (m < 5.5) {
		vec3 d = mix(((16.0 * b - 12.0) * b + 4.0) * b, sqrt(b), step(0.25, b));
		return mix(b - (1.0 - 2.0 * s) * b * (1.0 - b), b + (2.0 * s - 1.0) * (d - b), step(0.5, s));
	}
	if (m < 6.5) return min(b / max(1.0 - s, 0.001), 1.0);
	return 1.0 - min((1.0 - b) / max(s, 0.001), 1.0);
}
#endif
"""),
            ('dimod-backdrop-apply', "\t#ifdef DRAW_MODE_straightAlpha\n", """	#ifdef DRAW_MODE_default
	if (u_dimodBlend > 0.5) { // dimod-backdrop-apply
		#ifdef GL_FRAGMENT_PRECISION_HIGH
		highp vec2 bduv = (gl_FragCoord.xy - u_dimodVp.xy) / u_dimodVp.zw;
		#else
		vec2 bduv = (gl_FragCoord.xy - u_dimodVp.xy) / u_dimodVp.zw;
		#endif
		vec3 cb = texture2D(u_dimodBackdrop, bduv).rgb;
		float sa = gl_FragColor.a;
		vec3 cs = clamp(gl_FragColor.rgb / (sa + epsilon), 0.0, 1.0);
		gl_FragColor.rgb = sa * dimodBlend(u_dimodBlend, cs, cb);
	}
	#endif

	#ifdef DRAW_MODE_straightAlpha
""")])
        patch(nm + '/scratch-render/src/ShaderManager.js', [('u_boilAmount', "ShaderManager.EFFECTS = Object.keys(ShaderManager.EFFECT_INFO);", """ShaderManager.EFFECT_INFO.boil = {
    uniformName: 'u_boilAmount',
    mask: 1 << Object.keys(ShaderManager.EFFECT_INFO).length,
    converter: x => Math.abs(x),
    shapeChanges: false
};
ShaderManager.EFFECT_INFO.boil_speed = {uniformName: 'u_boilSpeed', mask: 0, converter: x => Math.abs(x) || 8, shapeChanges: false};
ShaderManager.EFFECT_INFO.boil_smooth = {uniformName: 'u_boilSmooth', mask: 0, converter: x => clampNumber(x, 0, 100) / 100, shapeChanges: false};

ShaderManager.EFFECTS = Object.keys(ShaderManager.EFFECT_INFO);""")])
        patch(nm + '/scratch-render/src/shaders/sprite.vert.glsl', [
            ('uniform vec4 u_boil;', "\nattribute vec2 a_position;\n", "\n#ifdef ENABLE_boil\nuniform vec4 u_boil;\n#endif\nattribute vec2 a_position;\n"),
            ('boilGrow', "\tfloat x = a_position.x;\n\tfloat y = a_position.y;\n", """\tfloat x = a_position.x;
\tfloat y = a_position.y;
\t#ifdef ENABLE_boil
\tvec2 boilGrow = 1.0 + 2.0 * u_boil.xy;
\tx *= boilGrow.x;
\ty *= boilGrow.y;
\t#endif
"""),
            ('(a_texCoord - 0.5) * boilGrow', "\tv_texCoord = a_texCoord;\n", "\tv_texCoord = a_texCoord;\n\t#ifdef ENABLE_boil\n\tv_texCoord = (a_texCoord - 0.5) * boilGrow + 0.5;\n\t#endif\n")])
        patch(nm + '/scratch-render/src/shaders/sprite.frag.glsl', [
            ('boilNoise', "const vec2 kCenter = vec2(0.5, 0.5);\n", """#ifdef ENABLE_boil
uniform vec4 u_boil;
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#endif
uniform vec4 u_boilSeed;
uniform float u_boilMix;
vec2 boilHash(vec2 p) {
\tvec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
\tq += dot(q, q.yzx + 33.33);
\treturn fract((q.xx + q.yz) * q.zy) * 2.0 - 1.0;
}
vec2 boilNoise(vec2 p) {
\tvec2 i = floor(p);
\tvec2 f = fract(p);
\tf = f * f * (3.0 - 2.0 * f);
\treturn mix(mix(boilHash(i), boilHash(i + vec2(1.0, 0.0)), f.x), mix(boilHash(i + vec2(0.0, 1.0)), boilHash(i + 1.0), f.x), f.y);
}
vec2 boilOffset(vec2 uv) {
\tvec2 p = uv * u_boil.zw;
\treturn mix(boilNoise(p + u_boilSeed.xy), boilNoise(p + u_boilSeed.zw), u_boilMix) * u_boil.xy;
}
precision mediump float;
#endif

const vec2 kCenter = vec2(0.5, 0.5);
"""),
            ('boilOffset(v_texCoord)', "\tgl_FragColor = texture2D(u_skin, texcoord0);\n", """\t#ifdef ENABLE_boil
\ttexcoord0 += boilOffset(v_texCoord);
\tgl_FragColor = texture2D(u_skin, texcoord0) * step(0.0, texcoord0.x) * step(texcoord0.x, 1.0) * step(0.0, texcoord0.y) * step(texcoord0.y, 1.0);
\t#else
\tgl_FragColor = texture2D(u_skin, texcoord0);
\t#endif
""")])
        patch(nm + '/scratch-render/src/RenderWebGL.js', [
            ('this._boilUniforms(', "            if (opts.extraUniforms) Object.assign(uniforms, opts.extraUniforms);\n", "            if (opts.extraUniforms) Object.assign(uniforms, opts.extraUniforms);\n            if (effectBits & ShaderManager.EFFECT_INFO.boil.mask) this._boilUniforms(drawable, uniforms, drawMode);\n"),
            ('_boilUniforms (', "    updateDrawableEffect (drawableID, effectName, value) {", """    _boilUniforms (drawable, uniforms, drawMode) {
        const [w, h] = drawable.skin.size;
        const [sx, sy] = drawable.scale;
        const a = uniforms.u_boilAmount * 100;
        const step = performance.now() / 1000 * uniforms.u_boilSpeed;
        const i = Math.floor(step);
        const sm = uniforms.u_boilSmooth;
        const t = sm ? Math.min(1, Math.max(0, (step - i - 1 + sm) / sm)) : 0;
        const seed = n => [(n * 0.6180339887) % 1 * 97, (n * 0.7548776662) % 1 * 89];
        uniforms.u_boil = [a / Math.max(w * Math.abs(sx), 1e-3), a / Math.max(h * Math.abs(sy), 1e-3), w / 12, h / 12];
        uniforms.u_boilSeed = seed(i).concat(seed(i + 1));
        uniforms.u_boilMix = t * t * (3 - 2 * t);
        if (drawMode === ShaderManager.DRAW_MODE.default) this.dirty = true;
    }

    updateDrawableEffect (drawableID, effectName, value) {""")])
        patch(nm + '/scratch-render/src/shaders/sprite.vert.glsl', [
            ('dimodPos', "\tfloat x = a_position.x;\n\tfloat y = a_position.y;\n", "\tvec4 dimodPos = vec4(a_position, 0, 1);\n\tfloat x = dimodPos.x;\n\tfloat y = dimodPos.y;\n"),
            ('vec4(x, y, 0.0, 1.0)', "gl_Position = u_projectionMatrix * u_modelMatrix * vec4(x,y, 0, 1);", "gl_Position = u_projectionMatrix * u_modelMatrix * vec4(x, y, 0.0, 1.0);")])
        patch(nm + '/scratch-vm/src/sprites/rendered-target.js', [('boil_smooth: 0', "            vertical_shear: 0\n", "            vertical_shear: 0,\n            boil: 0,\n            boil_speed: 0,\n            boil_smooth: 0\n")])
        patch(nm + '/scratch-vm/src/blocks/scratch3_looks.js', [('boil_smooth', """                Scratch3LooksBlocks.EFFECT_BRIGHTNESS_LIMIT.max);
            break;
""", """                Scratch3LooksBlocks.EFFECT_BRIGHTNESS_LIMIT.max);
            break;
        case 'boil':
        case 'boil_smooth':
            clampedValue = MathUtil.clamp(value, 0, 100);
            break;
        case 'boil_speed':
            clampedValue = MathUtil.clamp(value, 0, 60);
            break;
""")])
        patch(nm + '/scratch-svg-renderer/src/transform-applier.js', [('inverseSquaredRadiusX', '    const newRadiusXOverDet = Math.sqrt(2) *\n        Math.sqrt(\n            (A + C - Math.sqrt((A * A) + (B * B) - (2 * A * C) + (C * C))) /\n            ((-B * B) + (4 * A * C))\n        );\n    const newRadiusYOverDet = 1 / Math.sqrt(A + C - (1 / newRadiusXOverDet / newRadiusXOverDet));\n    let temp = (A - (1 / newRadiusXOverDet / newRadiusXOverDet)) /\n        ((1 / newRadiusYOverDet / newRadiusYOverDet) - (1 / newRadiusXOverDet / newRadiusXOverDet));\n    if (temp < 0 && Math.abs(temp) < 1e-8) temp = 0; // Fix floating point issue\n    temp = Math.sqrt(temp);\n    if (Math.abs(1 - temp) < 1e-8) temp = 1; // Fix floating point issue\n    // Solve for which of the two possible thetas is correct\n    let newTheta = Math.asin(temp);\n    temp = (B / (\n        (1 / newRadiusXOverDet / newRadiusXOverDet) -\n        (1 / newRadiusYOverDet / newRadiusYOverDet)));', '    const newRadiusXOverDet = Math.sqrt(2) *\n        Math.sqrt(\n            (A + C - Math.sqrt(((A - C) * (A - C)) + (B * B))) /\n            ((-B * B) + (4 * A * C))\n        );\n    const newRadiusYOverDet = 1 / Math.sqrt(A + C - (1 / newRadiusXOverDet / newRadiusXOverDet));\n    const inverseSquaredRadiusX = 1 / newRadiusXOverDet / newRadiusXOverDet;\n    const inverseSquaredRadiusY = 1 / newRadiusYOverDet / newRadiusYOverDet;\n    if (Math.abs(inverseSquaredRadiusX - inverseSquaredRadiusY) <=\n        1e-6 * Math.max(inverseSquaredRadiusX, inverseSquaredRadiusY)) {\n        return {\n            radiusX: newRadiusXOverDet * det,\n            radiusY: newRadiusYOverDet * det,\n            rotation: 0\n        };\n    }\n    let temp = (A - inverseSquaredRadiusX) / (inverseSquaredRadiusY - inverseSquaredRadiusX);\n    if (temp < 0 && Math.abs(temp) < 1e-8) temp = 0; // Fix floating point issue\n    temp = Math.sqrt(temp);\n    if (Math.abs(1 - temp) < 1e-8) temp = 1; // Fix floating point issue\n    // Solve for which of the two possible thetas is correct\n    let newTheta = Math.asin(temp);\n    temp = (B / (inverseSquaredRadiusX - inverseSquaredRadiusY));')])
        em = nm + '/scratch-vm/src/extension-support/extension-manager.js'
        kylo = os.path.join(root, 'studio-src/node_modules/scratch-vm/src/extensions/jwKylomask')
        if app == 'packager-src' and os.path.exists(em) and os.path.isdir(kylo):
            os.system('cp -r --update=none %s %s' % (kylo, nm + '/scratch-vm/src/extensions/'))
            patch(em, [('jwKylomask', '    jwTargets: () => require("../extensions/jwTargets"),\n',
                '    jwTargets: () => require("../extensions/jwTargets"),\n    jwKylomask: () => require("../extensions/jwKylomask"),\n')])
        if app == 'studio-src' and os.path.exists(em) and 'jwKylomask' not in open(em).read():
            os.system('patch -s -p1 -N -d %s < %s' % (nm + '/scratch-vm', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'node-patches/pm-vm-2026-12.diff')))
            print('patched', nm + '/scratch-vm (PenguinMod VM 2026-10..12)')
        for sb in ('/scratch-blocks/dist/vertical.js', '/scratch-blocks/dist/web/vertical.js'):
            patch(nm + sb, [('BOIL_SMOOTH', r'[\"vertical shear\",\"VERTICAL_SHEAR\"]]', r'[\"vertical shear\",\"VERTICAL_SHEAR\"],[\"line boil\",\"BOIL\"],[\"line boil speed\",\"BOIL_SPEED\"],[\"line boil smoothness\",\"BOIL_SMOOTH\"]]', -1)])
