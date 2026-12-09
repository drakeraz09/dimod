const KEY = 'dimod:paint-ghost-opacity';
const readOpacity = () => {
    try {
        const n = Number(localStorage.getItem(KEY));
        if (n > 0 && n <= 1) return n;
    } catch (e) {}
    return 0.5;
};
let source = null;
const picks = new WeakSet();
const state = {on: true, opacity: readOpacity()};
const listeners = new Set();
const emit = () => listeners.forEach(fn => fn());
const subscribeGhost = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const setGhostSource = value => { source = value || null; emit(); };
const hasGhostSource = () => Boolean(source);
const ghostCostumes = () => {
    if (!source) return [];
    try { return source.list() || []; } catch (e) { return []; }
};
const isGhostPicked = item => picks.has(item.ref);
const toggleGhostPick = item => {
    if (picks.has(item.ref)) picks.delete(item.ref);
    else { picks.add(item.ref); state.on = true; }
    emit();
};
const activeGhosts = () => (state.on ? ghostCostumes().filter(item => !item.current && picks.has(item.ref)) : []);
const ghostState = () => state;
const setGhostOn = on => { state.on = Boolean(on); emit(); };
const setGhostOpacity = value => {
    state.opacity = Math.max(0.05, Math.min(1, value));
    try { localStorage.setItem(KEY, String(state.opacity)); } catch (e) {}
    emit();
};
export {
    activeGhosts,
    ghostCostumes,
    ghostState,
    hasGhostSource,
    isGhostPicked,
    setGhostOn,
    setGhostOpacity,
    setGhostSource,
    subscribeGhost,
    toggleGhostPick
};
