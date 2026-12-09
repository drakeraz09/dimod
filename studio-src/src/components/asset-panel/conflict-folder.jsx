import React from 'react';
import PropTypes from 'prop-types';

const API_BASE = process.env.DIMOD_API_BASE;
const SHOW_KEY = 'dimod.showConflicts';
const projectId = () => new URLSearchParams(location.search).get('p');
const authHeaders = () => {
    const token = localStorage.getItem('token');
    return token ? {Authorization: `Bearer ${token}`} : {};
};
const isShown = () => {
    try {
        return localStorage.getItem(SHOW_KEY) === '1';
    } catch (e) {
        return false;
    }
};
const setShown = on => {
    try {
        localStorage.setItem(SHOW_KEY, on ? '1' : '0');
    } catch (e) {}
    window.dispatchEvent(new Event('dimod:conflicts-toggle'));
};

let cache = null;
let loading = null;
const load = force => {
    const id = projectId();
    if (!id) return Promise.resolve([]);
    if (cache && cache.id === id && !force) return Promise.resolve(cache.copies);
    if (loading && !force) return loading;
    loading = fetch(`${API_BASE}/projects/${id}/source/conflicts`, {headers: authHeaders(), cache: 'no-store'})
        .then(r => (r.ok ? r.json() : {copies: []}))
        .then(body => {
            cache = {id, copies: Array.isArray(body.copies) ? body.copies : []};
            loading = null;
            window.dispatchEvent(new Event('dimod:conflicts-loaded'));
            return cache.copies;
        }, () => {
            loading = null;
            return [];
        });
    return loading;
};
const fileUrls = new Map();
const fileOf = copy => {
    if (!fileUrls.has(copy.id)) {
        fileUrls.set(copy.id, fetch(`${API_BASE}/projects/${projectId()}/source/conflicts/${copy.id}/file`, {headers: authHeaders()})
            .then(r => {
                if (!r.ok) throw new Error(`HTTP ${r.status}`);
                return r.arrayBuffer();
            })
            .catch(err => {
                fileUrls.delete(copy.id);
                throw err;
            }));
    }
    return fileUrls.get(copy.id);
};
const remove = ids => fetch(`${API_BASE}/projects/${projectId()}/source/conflicts/delete`, {
    method: 'POST',
    headers: {...authHeaders(), 'Content-Type': 'application/json'},
    body: JSON.stringify({ids})
}).then(() => {
    ids.forEach(id => fileUrls.delete(id));
    if (cache) cache.copies = cache.copies.filter(c => !ids.includes(c.id));
    window.dispatchEvent(new Event('dimod:conflicts-loaded'));
});

const restore = (vm, copy, target) => fileOf(copy).then(buf => {
    const storage = vm.runtime.storage;
    const item = copy.item || {};
    const fmt = String(item.dataFormat || copy.file.split('.').pop()).toLowerCase();
    const data = new Uint8Array(buf);
    if (copy.kind === 'sound') {
        const asset = new storage.Asset(storage.AssetType.Sound, null, storage.DataFormat[fmt.toUpperCase()], data, true);
        return vm.addSound({
            md5: `${asset.assetId}.${asset.dataFormat}`,
            asset,
            name: copy.name,
            rate: item.rate,
            sampleCount: item.sampleCount
        }, target.id);
    }
    const asset = new storage.Asset(
        fmt === 'svg' ? storage.AssetType.ImageVector : storage.AssetType.ImageBitmap,
        null,
        storage.DataFormat[fmt.toUpperCase()],
        data,
        true
    );
    return vm.addCostume(`${asset.assetId}.${asset.dataFormat}`, {
        name: copy.name,
        asset,
        rotationCenterX: item.rotationCenterX,
        rotationCenterY: item.rotationCenterY,
        bitmapResolution: item.bitmapResolution
    }, target.id);
}).then(() => remove([copy.id]));

const ago = when => {
    const s = Math.max(0, (Date.now() - new Date(when).getTime()) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
};

const Thumb = ({copy}) => {
    const [url, setUrl] = React.useState(null);
    const [audio, setAudio] = React.useState(null);
    React.useEffect(() => {
        if (copy.kind !== 'costume') return;
        let live = true;
        let made = null;
        const type = copy.file.endsWith('.svg') ? 'image/svg+xml' : '';
        fileOf(copy).then(buf => {
            if (!live) return;
            made = URL.createObjectURL(new Blob([buf], type ? {type} : {}));
            setUrl(made);
        }, () => {});
        return () => {
            live = false;
            if (made) URL.revokeObjectURL(made);
        };
    }, [copy.id]);
    React.useEffect(() => () => {
        if (audio) audio.pause();
    }, [audio]);
    const play = e => {
        e.stopPropagation();
        if (audio) {
            audio.pause();
            setAudio(null);
            return;
        }
        fileOf(copy).then(buf => {
            const a = new Audio(URL.createObjectURL(new Blob([buf])));
            a.onended = () => setAudio(null);
            a.play().catch(() => {});
            setAudio(a);
        }, () => {});
    };
    const box = {
        width: '100%', height: '3.2rem', display: 'flex', alignItems: 'center', justifyContent: 'center',
        borderRadius: '.35rem', background: 'rgba(128,128,128,.12)', overflow: 'hidden'
    };
    if (copy.kind === 'sound') {
        return (
            <button
                style={{...box, border: 'none', cursor: 'pointer', color: 'inherit', fontSize: '1.1rem'}}
                title={audio ? 'Stop' : 'Play'}
                onClick={play}
            >{audio ? '■' : '▶'}</button>
        );
    }
    return (
        <div style={box}>
            {url ? (
                <img
                    alt=""
                    draggable={false}
                    src={url}
                    style={{maxWidth: '100%', maxHeight: '100%', objectFit: 'contain'}}
                />
            ) : null}
        </div>
    );
};
Thumb.propTypes = {copy: PropTypes.object.isRequired};

const smallBtn = {
    flex: 1, border: 'none', borderRadius: '.3rem', padding: '.15rem 0', cursor: 'pointer',
    font: 'inherit', fontSize: '.65rem', fontWeight: 700, color: '#fff'
};

const ConflictFolder = ({vm, kind}) => {
    const [shown, setShownState] = React.useState(isShown);
    const [open, setOpen] = React.useState(false);
    const [copies, setCopies] = React.useState(cache ? cache.copies : []);
    const [busy, setBusy] = React.useState(null);
    const [, bump] = React.useReducer(x => x + 1, 0);
    React.useEffect(() => {
        const onToggle = () => setShownState(isShown());
        const onLoaded = () => setCopies(cache ? cache.copies : []);
        const onChanged = () => {
            if (isShown()) load(true);
        };
        window.addEventListener('dimod:conflicts-toggle', onToggle);
        window.addEventListener('dimod:conflicts-loaded', onLoaded);
        window.addEventListener('dimod:conflicts-changed', onChanged);
        vm.on('targetsUpdate', bump);
        return () => {
            window.removeEventListener('dimod:conflicts-toggle', onToggle);
            window.removeEventListener('dimod:conflicts-loaded', onLoaded);
            window.removeEventListener('dimod:conflicts-changed', onChanged);
            vm.removeListener('targetsUpdate', bump);
        };
    }, [vm]);
    React.useEffect(() => {
        if (shown) load(false).then(() => setCopies(cache ? cache.copies : []));
    }, [shown]);
    React.useEffect(() => {
        if (shown && open) load(true);
    }, [open]);
    const target = vm.editingTarget;
    if (!shown || !target || !projectId()) return null;
    const name = target.isStage ? 'Stage' : target.sprite.name;
    const mine = copies.filter(c => c.kind === kind && c.is_stage === !!target.isStage && (target.isStage || c.target_name === name));
    const act = (id, fn) => {
        setBusy(id);
        fn().catch(err => alert(`That didn't work: ${err.message}`))
            .then(() => setBusy(null));
    };
    return (
        <div
            data-dimod-conflict-folder=""
            style={{order: 99999998, flexShrink: 0, margin: '.5rem .35rem 0', fontSize: '.75rem', userSelect: 'none'}}
        >
            <div
                style={{
                    display: 'flex', alignItems: 'center', gap: '.35rem', padding: '.3rem .45rem',
                    borderRadius: '.45rem', cursor: 'pointer', background: 'rgba(231,76,60,.12)',
                    color: 'inherit', fontWeight: 700
                }}
                title="Old versions a merge set aside when two people changed the same one. Not saved with the project."
                onClick={() => setOpen(o => !o)}
            >
                <span style={{display: 'inline-block', transition: 'transform .15s', transform: open ? 'rotate(90deg)' : 'none'}}>▸</span>
                <span style={{flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>Conflicts</span>
                <span style={{opacity: 0.7}}>{mine.length}</span>
            </div>
            {open ? (
                <div style={{display: 'flex', flexDirection: 'column', gap: '.4rem', padding: '.4rem 0'}}>
                    {mine.length === 0 ? (
                        <div style={{opacity: 0.6, padding: '0 .3rem'}}>Nothing here</div>
                    ) : null}
                    {mine.map(copy => (
                        <div
                            key={copy.id}
                            style={{
                                display: 'flex', flexDirection: 'column', gap: '.2rem', padding: '.3rem',
                                borderRadius: '.45rem', border: '1px solid rgba(128,128,128,.3)',
                                opacity: busy === copy.id ? 0.5 : 1
                            }}
                        >
                            <Thumb copy={copy} />
                            <div
                                style={{fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}
                                title={copy.name}
                            >{copy.name}</div>
                            <div
                                style={{opacity: 0.6, fontSize: '.65rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}
                                title={new Date(copy.created_at).toLocaleString()}
                            >{ago(copy.created_at)}{copy.created_by ? ` · ${copy.created_by}` : ''}</div>
                            <div style={{display: 'flex', gap: '.25rem'}}>
                                <button
                                    disabled={!!busy}
                                    style={{...smallBtn, background: '#6c5ce7'}}
                                    title={`Add it back to ${name}`}
                                    onClick={() => act(copy.id, () => restore(vm, copy, target))}
                                >Restore</button>
                                <button
                                    disabled={!!busy}
                                    style={{...smallBtn, background: '#e74c3c', flex: '0 0 1.6rem'}}
                                    title="Delete"
                                    onClick={() => act(copy.id, () => remove([copy.id]))}
                                >✕</button>
                            </div>
                        </div>
                    ))}
                    {mine.length > 1 ? (
                        <button
                            disabled={!!busy}
                            style={{...smallBtn, background: 'rgba(128,128,128,.35)', color: 'inherit', padding: '.25rem 0'}}
                            onClick={() => {
                                if (confirm(`Delete all ${mine.length} conflict copies here?`)) act('all', () => remove(mine.map(c => c.id)));
                            }}
                        >Clear all</button>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
};
ConflictFolder.propTypes = {
    kind: PropTypes.oneOf(['costume', 'sound']).isRequired,
    vm: PropTypes.object.isRequired
};

export {isShown as conflictsShown, setShown as setConflictsShown};
export default ConflictFolder;
