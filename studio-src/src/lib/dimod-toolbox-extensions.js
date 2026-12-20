import {getDimodToken} from './dimod-project';
import {manuallyTrustExtension} from '../containers/tw-security-manager.jsx';
import {loadExtensionURLWithTimeout} from './dimod-vm-patches';

const site = (process.env.DIMOD_SITE_ORIGIN || '').replace(/\/+$/, '') || location.origin;
const auth = () => ({Authorization: `Bearer ${getDimodToken()}`});
let pinned = null;

const fetchPinned = async () => {
    const me = await fetch(`${site}/v2/me`, {headers: auth()}).then(r => (r.ok ? r.json() : null));
    const ids = (me && me.settings && me.settings.toolbox_extensions) || [];
    const items = await Promise.all(ids.map(id => fetch(`${site}/api/library-assets/${id}`).then(r => (r.ok ? r.json() : null), () => null)));
    return items.filter(x => x && x.kind === 'extension' && !x.removed_at).map(x => ({id: x.id, url: x.file_url}));
};

let queue = Promise.resolve();
const addPinned = vm => (queue = queue.then(() => loadPinned(vm), () => loadPinned(vm)));
const loadPinned = async vm => {
    if (!getDimodToken()) return;
    if (!pinned) pinned = await fetchPinned().catch(() => []);
    const have = Object.values(vm.extensionManager.getExtensionURLs());
    for (const p of pinned) {
        if (have.includes(p.url)) continue;
        manuallyTrustExtension(p.url);
        await loadExtensionURLWithTimeout(vm, p.url).catch(() => null);
    }
};

const installToolboxExtensions = vm => {
    if (vm.__dimodToolboxInstalled) return;
    vm.__dimodToolboxInstalled = true;
    vm.runtime.on('PROJECT_LOADED', () => setTimeout(() => addPinned(vm), 0));
    setTimeout(() => addPinned(vm), 1500);
};

const unpinToolbox = async url => {
    if (!pinned || !getDimodToken()) return;
    const hit = pinned.find(p => p.url === url);
    if (!hit) return;
    pinned = pinned.filter(p => p !== hit);
    await fetch(`${site}/v2/settings`, {
        method: 'PATCH',
        headers: {...auth(), 'content-type': 'application/json'},
        body: JSON.stringify({prefs: {toolbox_extensions: pinned.map(p => p.id)}})
    }).catch(() => null);
};

export {installToolboxExtensions, unpinToolbox};
