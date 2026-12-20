import BlockType from 'scratch-vm/src/extension-support/block-type';
import ArgumentType from 'scratch-vm/src/extension-support/argument-type';
import Cast from 'scratch-vm/src/util/cast';
import log from 'scratch-vm/src/util/log';
import {gameServerToken, getDimodGameContext} from './dimod-server';
import {getDimodProjectId, getDimodToken} from './dimod-project';

const EXTENSION_ID = 'dimodAchievements';
const ICON = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="9" fill="#e8a33d" stroke="#c4831f" stroke-width="2"/><path d="M6.6 5.2h6.8v3.6c0 2.1-1.5 3.6-3.4 3.6S6.6 10.9 6.6 8.8z M9.2 12.2h1.6v1.9H9.2z M7.4 14.3h5.2v1H7.4z" fill="#fff"/><path d="M6.6 6.2H5c0 1.9.8 3 2.3 3.2M13.4 6.2H15c0 1.9-.8 3-2.3 3.2" fill="none" stroke="#fff" stroke-width="1"/></svg>')}`;
const site = (process.env.DIMOD_SITE_ORIGIN || '').replace(/\/+$/, '');

class AchievementBlocks {
    constructor (runtime) {
        this.runtime = runtime;
        this.info = null;
        this.tops = {};
        this.ranks = {};
        this.popups = true;
        this.look = {bg: '#000000', fg: '#ffffff', where: 'top right', round: 0, secs: 4, css: ''};
        this.test = {got: new Set(), best: {}};
        this.playing = !!(getDimodGameContext() || {}).dimodId;
        this.load();
        window.addEventListener('dimod-achievement', e => this.unlocked(e.detail));
        runtime.on('PROJECT_LOADED', () => this.load());
        let last = 0;
        window.addEventListener('focus', () => { if (Date.now() - last > 3000) { last = Date.now(); this.load(); } });
        if (window.BroadcastChannel) new BroadcastChannel('dimod-stats').onmessage = e => { if (e.data && e.data.game === getDimodProjectId()) this.load(); };
        if (!this.playing) {
            const key = () => `dimod.achievementsReal:${getDimodProjectId() || 'local'}`;
            window.dimodAchievements = {
                get real () { return localStorage.getItem(key()) === '1'; },
                setReal: on => { localStorage.setItem(key(), on ? '1' : '0'); this.changed(); },
                reset: () => { this.test = {got: new Set(), best: {}}; this.changed(); },
                tested: () => this.test.got.size
            };
            window.dispatchEvent(new Event('dimod-achievements'));
        }
    }
    get real () { return this.playing || (window.dimodAchievements && window.dimodAchievements.real); }
    changed () { window.dispatchEvent(new Event('dimod-achievements')); }
    get got () { return this.real ? (this.info ? this.info.unlocked : []) : [...this.test.got]; }
    get bests () { return this.real ? (this.info ? this.info.best : {}) : this.test.best; }
    async call (body) {
        const ctx = getDimodGameContext();
        const game = ctx && ctx.dimodId ? ctx.dimodId : getDimodProjectId() || new URLSearchParams(location.search).get('view');
        if (!game) return null;
        const token = ctx && ctx.dimodId ? await gameServerToken(ctx).catch(() => null) : getDimodToken();
        const res = await fetch(`${site || location.origin}/v2/play/stats`, {method: 'POST', headers: {'content-type': 'text/plain'}, body: JSON.stringify({...body, game, token})});
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || data.message || `Error ${res.status}`);
        return data;
    }
    load () {
        this.loading = this.call({op: 'info'}).then(info => {
            const before = this.info && JSON.stringify([this.info.achievements, this.info.boards]);
            this.info = info;
            if (before && before !== JSON.stringify([info.achievements, info.boards]) && this.runtime.requestToolboxExtensionsUpdate) this.runtime.requestToolboxExtensionsUpdate();
        }, () => null);
        return this.loading;
    }
    find (key) {
        const k = Cast.toString(key).toLowerCase().trim().replace(/\s+/g, '-');
        return this.info && this.info.achievements.find(a => a.key === k || a.name.toLowerCase() === Cast.toString(key).toLowerCase().trim());
    }
    board (key) {
        const k = Cast.toString(key).toLowerCase().trim().replace(/\s+/g, '-');
        return this.info && this.info.boards.find(b => b.key === k || b.name.toLowerCase() === Cast.toString(key).toLowerCase().trim());
    }
    list (items) {
        const vm = this.runtime.vm;
        return vm && vm.jwArray ? new vm.jwArray.Type(items, true) : JSON.stringify(items);
    }
    collected (key) {
        this.just = key;
        this.runtime.startHats('dimodAchievements_whenCollected');
        const a = this.find(key);
        this.runtime.emit('DIMOD_ACHIEVEMENT', {id: key, name: a ? a.name : key, description: a ? a.description || '' : '', icon: a ? a.icon || null : null});
    }
    whenCollected ({KEY}) { return Cast.toString(KEY) === this.just; }
    unlocked (a) {
        if (!a || !a.key) return;
        if (a.fresh !== false) this.collected(a.key);
        if (this.info && !this.info.unlocked.includes(a.key)) this.info.unlocked.push(a.key);
        this.changed();
        if (a.fresh !== false && this.popups) this.toast(a);
    }
    toast (a) {
        const host = this.runtime.renderer && this.runtime.renderer.canvas && this.runtime.renderer.canvas.parentElement;
        if (!host) return;
        if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
        const {bg, fg, where, round, secs, css} = this.look;
        const [v, h] = where === 'top' || where === 'bottom' ? [where, 'center'] : where.split(' ');
        const box = document.createElement('div');
        box.setAttribute('style', `position:absolute;${v}:8px;${h === 'center' ? 'left:50%;transform:translateX(-50%)' : `${h}:8px`};z-index:50;display:flex;align-items:center;gap:10px;max-width:calc(100% - 16px);padding:8px 12px 8px 8px;background:${bg};color:${fg};border-radius:${round}px;font-family:inherit;line-height:1.3;pointer-events:none;opacity:0;transition:opacity .15s;${css}`);
        const pic = document.createElement('img');
        pic.src = a.icon || ICON;
        pic.setAttribute('style', `width:36px;height:36px;flex:none;object-fit:cover;border-radius:${Math.max(0, round - 4)}px`);
        const txt = document.createElement('div');
        txt.setAttribute('style', 'min-width:0');
        const name = document.createElement('div');
        name.textContent = a.name;
        name.setAttribute('style', 'font-weight:700;font-size:13px');
        txt.append(name);
        if (a.description) {
            const desc = document.createElement('div');
            desc.textContent = a.description;
            desc.setAttribute('style', 'font-size:12px;opacity:.7');
            txt.append(desc);
        }
        box.append(pic, txt);
        host.append(box);
        requestAnimationFrame(() => { box.style.opacity = '1'; });
        setTimeout(() => { box.style.opacity = '0'; setTimeout(() => box.remove(), 200); }, secs * 1000);
    }
    achievementMenu () {
        const list = this.info && this.info.achievements.map(a => [a.name, a.key]);
        return list && list.length ? list : [['first-win', 'first-win']];
    }
    boardMenu () {
        const list = this.info && this.info.boards.map(b => [b.name, b.key]);
        return list && list.length ? list : [['high-score', 'high-score']];
    }
    getInfo () {
        const key = {type: ArgumentType.STRING, menu: 'achievements', defaultValue: this.achievementMenu()[0][1]};
        const board = {type: ArgumentType.STRING, menu: 'boards', defaultValue: this.boardMenu()[0][1]};
        return {
            id: EXTENSION_ID,
            name: 'Achievements',
            color1: '#e8a33d',
            color2: '#d6922f',
            color3: '#c4831f',
            menuIconURI: ICON,
            blocks: [
                {opcode: 'whenCollected', blockType: BlockType.HAT, text: 'when achievement [KEY] is collected', isEdgeActivated: false, arguments: {KEY: {type: ArgumentType.STRING, menu: 'achievementsField', defaultValue: this.achievementMenu()[0][1]}}},
                {opcode: 'give', blockType: BlockType.COMMAND, text: 'give achievement [KEY]', arguments: {KEY: key}},
                {opcode: 'has', blockType: BlockType.BOOLEAN, text: 'has achievement [KEY]?', arguments: {KEY: key}},
                {opcode: 'achievements', blockType: BlockType.REPORTER, text: '[WHICH] achievements', arguments: {WHICH: {type: ArgumentType.STRING, menu: 'which'}}},
                {opcode: 'about', blockType: BlockType.REPORTER, text: '[WHAT] of achievement [KEY]', arguments: {WHAT: {type: ArgumentType.STRING, menu: 'what'}, KEY: key}},
                {opcode: 'clear', blockType: BlockType.COMMAND, text: 'take away achievement [KEY]', arguments: {KEY: key}},
                {opcode: 'reset', blockType: BlockType.COMMAND, text: 'take away all achievements'},
                {opcode: 'setLook', blockType: BlockType.COMMAND, text: 'popup style: background [BG] text [FG] at [WHERE] rounding [ROUND] for [SECS] secs', arguments: {BG: {type: ArgumentType.COLOR, defaultValue: '#000000'}, FG: {type: ArgumentType.COLOR, defaultValue: '#ffffff'}, WHERE: {type: ArgumentType.STRING, menu: 'where'}, ROUND: {type: ArgumentType.NUMBER, defaultValue: 0}, SECS: {type: ArgumentType.NUMBER, defaultValue: 4}}},
                {opcode: 'setCss', blockType: BlockType.COMMAND, text: 'popup CSS [CSS]', arguments: {CSS: {type: ArgumentType.STRING, defaultValue: 'border: 2px solid gold;'}}},
                {opcode: 'setPopups', blockType: BlockType.COMMAND, text: 'turn unlock popups [ON]', arguments: {ON: {type: ArgumentType.STRING, menu: 'onoff'}}},
                '---',
                {opcode: 'submit', blockType: BlockType.COMMAND, text: 'submit score [SCORE] to [BOARD]', arguments: {SCORE: {type: ArgumentType.NUMBER, defaultValue: 100}, BOARD: board}},
                {opcode: 'unscore', blockType: BlockType.COMMAND, text: 'delete my score on [BOARD]', arguments: {BOARD: board}},
                {opcode: 'best', blockType: BlockType.REPORTER, text: 'my best on [BOARD]', arguments: {BOARD: board}},
                {opcode: 'rank', blockType: BlockType.REPORTER, text: 'my rank on [BOARD]', arguments: {BOARD: board}},
                {opcode: 'top', blockType: BlockType.REPORTER, text: 'top [N] [FIELD] on [BOARD]', arguments: {N: {type: ArgumentType.NUMBER, defaultValue: 10}, FIELD: {type: ArgumentType.STRING, menu: 'field'}, BOARD: board}},
                '---',
                {opcode: 'username', blockType: BlockType.REPORTER, text: 'logged in as', disableMonitor: true}
            ],
            menus: {
                achievements: {acceptReporters: true, items: 'achievementMenu'},
                achievementsField: {acceptReporters: false, items: 'achievementMenu'},
                boards: {acceptReporters: true, items: 'boardMenu'},
                which: {acceptReporters: false, items: ['all', 'unlocked', 'locked']},
                what: {acceptReporters: false, items: ['name', 'description', 'icon', 'id']},
                field: {acceptReporters: false, items: ['names', 'scores']},
                onoff: {acceptReporters: true, items: ['on', 'off']},
                where: {acceptReporters: true, items: ['top right', 'top left', 'bottom right', 'bottom left', 'top', 'bottom']}
            }
        };
    }
    async give ({KEY}) {
        await this.loading;
        const a = this.find(KEY);
        if (!a || this.got.includes(a.key)) return;
        if (!this.real) {
            this.test.got.add(a.key);
            this.changed();
            this.collected(a.key);
            if (this.popups) this.toast(a);
            return;
        }
        try { this.unlocked(await this.call({op: 'grant', key: a.key})); } catch (e) { log.warn(`Achievements: ${e.message}`); }
    }
    has ({KEY}) {
        const a = this.find(KEY);
        return !!(a && this.got.includes(a.key));
    }
    achievements ({WHICH}) {
        if (!this.info) return this.list([]);
        const all = this.info.achievements.map(a => a.key), got = this.got;
        return this.list(WHICH === 'unlocked' ? all.filter(k => got.includes(k)) : WHICH === 'locked' ? all.filter(k => !got.includes(k)) : all);
    }
    about ({WHAT, KEY}) {
        const a = this.find(KEY);
        if (!a) return '';
        if (a.secret && !this.got.includes(a.key) && WHAT !== 'id') return WHAT === 'name' ? 'Secret achievement' : '';
        return {name: a.name, description: a.description, icon: a.icon || '', id: a.key}[WHAT] ?? '';
    }
    async clear ({KEY}) {
        await this.loading;
        const a = this.find(KEY);
        if (!a || !this.got.includes(a.key)) return;
        if (!this.real) { this.test.got.delete(a.key); this.changed(); return; }
        try {
            await this.call({op: 'clear', key: a.key});
            this.info.unlocked = this.info.unlocked.filter(k => k !== a.key);
            this.changed();
        } catch (e) { log.warn(`Achievements: ${e.message}`); }
    }
    async reset () {
        await this.loading;
        if (!this.real) { this.test.got.clear(); this.changed(); return; }
        if (!this.info || !this.info.unlocked.length) return;
        try {
            await this.call({op: 'reset'});
            this.info.unlocked = [];
            this.changed();
        } catch (e) { log.warn(`Achievements: ${e.message}`); }
    }
    async unscore ({BOARD}) {
        await this.loading;
        const b = this.board(BOARD);
        if (!b) return;
        if (!this.real) { delete this.test.best[b.key]; return; }
        try {
            await this.call({op: 'unscore', key: b.key});
            delete this.info.best[b.key];
            delete this.tops[b.key];
        } catch (e) { log.warn(`Leaderboards: ${e.message}`); }
    }
    setLook ({BG, FG, WHERE, ROUND, SECS}) {
        const w = Cast.toString(WHERE).toLowerCase().trim();
        Object.assign(this.look, {bg: Cast.toString(BG), fg: Cast.toString(FG), where: ['top right', 'top left', 'bottom right', 'bottom left', 'top', 'bottom'].includes(w) ? w : 'top right', round: Math.max(0, Cast.toNumber(ROUND)), secs: Math.max(0.5, Math.min(60, Cast.toNumber(SECS)))});
    }
    setCss ({CSS}) { this.look.css = Cast.toString(CSS).replace(/[<>]/g, ''); }
    setPopups ({ON}) { this.popups = Cast.toString(ON).toLowerCase() !== 'off'; }
    async submit ({SCORE, BOARD}) {
        await this.loading;
        const b = this.board(BOARD);
        if (!b) return;
        const n = Cast.toNumber(SCORE);
        if (!this.real) {
            const old = this.test.best[b.key];
            if (old === undefined || (b.lowerWins ? n < old : n > old)) this.test.best[b.key] = n;
            return;
        }
        try {
            const r = await this.call({op: 'score', key: b.key, score: Cast.toNumber(SCORE)});
            this.info.best[b.key] = r.best;
            delete this.tops[b.key];
        } catch (e) { log.warn(`Leaderboards: ${e.message}`); }
    }
    best ({BOARD}) {
        const b = this.board(BOARD);
        return b && this.bests[b.key] !== undefined ? this.bests[b.key] : '';
    }
    async fetchTop (b) {
        const hit = this.tops[b.key];
        if (hit && Date.now() - hit.at < 15000) return hit.data;
        const data = await this.call({op: 'top', key: b.key, n: 50}).catch(() => null);
        this.tops[b.key] = {at: Date.now(), data};
        return data;
    }
    async rank ({BOARD}) {
        await this.loading;
        const b = this.board(BOARD);
        const d = b && await this.fetchTop(b);
        if (!d) return '';
        if (this.real) return d.me ? d.me.rank : '';
        const mine = this.test.best[b.key];
        return mine === undefined ? '' : d.rows.filter(r => (b.lowerWins ? r.score < mine : r.score > mine)).length + 1;
    }
    async top ({N, FIELD, BOARD}) {
        await this.loading;
        const b = this.board(BOARD);
        const d = b && await this.fetchTop(b);
        const rows = d ? d.rows.slice(0, Math.max(0, Math.min(50, Cast.toNumber(N)))) : [];
        return this.list(rows.map(r => (FIELD === 'scores' ? r.score : r.who.name)));
    }
    username () { return (this.info && this.info.user) || ''; }
}

const installAchievementsVM = vm => {
    if (vm.__dimodAchievementsInstalled) return;
    vm.__dimodAchievementsInstalled = true;
    vm.extensionManager.addBuiltinExtension(EXTENSION_ID, AchievementBlocks);
};
export {EXTENSION_ID, installAchievementsVM};
