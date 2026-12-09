// This file implements some extremely terrible tricks to monitor project loading progress.
// Please don't use this as a reference for "good JS code"

let total = 0;
let complete = 0;

// 0 - none
// 1 - load json
// 2 - load assets
let state = 0;

let currentProgress = 0;

const info = {loaded: 0, totalBytes: 0, rate: 0};

let progressHandler = (state, progress, complete, total, info) => {};

export const setProgressHandler = newHandler => {
    progressHandler = newHandler;
    progressHandler(state, currentProgress, complete, total, info);
};

let progressHandlerTimeout = null;
const fireProgressHandler = () => {
    progressHandler(state, currentProgress, complete, total, info);
    progressHandlerTimeout = null;
};

const queueProgressHandlerUpdate = () => {
    if (progressHandlerTimeout === null) {
        progressHandlerTimeout = requestAnimationFrame(fireProgressHandler);
    }
};

const setProgress = progress => {
    if (progress < 0) {
        progress = 0;
    }
    if (progress > 1) {
        progress = 1;
    }
    currentProgress = progress;
    queueProgressHandlerUpdate();
};

const setState = newState => {
    if (state === newState) {
        return;
    }
    state = newState;
    complete = 0;
    total = 0;
    info.loaded = 0;
    info.totalBytes = 0;
    info.rate = 0;
    setProgress(0);
};

const XHR_RETRY_ATTEMPTS = 3;
const XHR_RETRY_DELAY_MS = 700;

// How far a dropped download may be resumed: RESUME_MAX resumes in all, and it gives up after
// RESUME_MAX_STALLS in a row that got no new bytes.
const RESUME_MAX = 60;
const RESUME_MAX_STALLS = 4;

const rangeStart = res => {
    const m = /^bytes (\d+)-/.exec(res.headers.get('Content-Range') || '');
    return m ? Number(m[1]) : -1;
};

// Streams the response so a connection that drops part way (slow or flaky networks far from the
// bucket cut big projects off at a few MB) resumes with a Range request from the last byte that
// arrived instead of starting again. The ETag must stay the same across resumes, so a save that
// lands in between can't be spliced onto the old file.
const requestOnce = async (url, headers) => {
    let chunks = [];
    let loaded = 0;
    let expected = 0;
    let etag = null;
    let resumes = 0;
    let stalls = 0;
    const samples = [];
    const progress = () => {
        const now = performance.now();
        samples.push([now, loaded]);
        while (samples.length > 2 && now - samples[0][0] > 2000) samples.shift();
        const [t0, b0] = samples[0];
        if (now - t0 > 250) info.rate = (loaded - b0) / ((now - t0) / 1000);
        info.loaded = loaded;
        info.totalBytes = expected;
        if (expected) setProgress(loaded / expected);
        else queueProgressHandlerUpdate();
    };
    const restart = () => {
        chunks = [];
        loaded = 0;
        samples.length = 0;
    };
    try {
        for (;;) {
            const before = loaded;
            try {
                const h = Object.assign({}, headers || {});
                if (loaded > 0) h.Range = `bytes=${loaded}-`;
                const res = await originalFetch(url, {headers: h});
                if (loaded > 0) {
                    const sameFile = !etag || !res.headers.get('ETag') || res.headers.get('ETag') === etag;
                    if (res.status === 206 && sameFile && rangeStart(res) === loaded) {
                        // carries on from where the last one stopped
                    } else if (res.status === 200) {
                        restart();
                        etag = res.headers.get('ETag');
                        expected = Number(res.headers.get('Content-Length')) || 0;
                    } else if (res.status === 206 || res.status === 412 || res.status === 416) {
                        // the file changed since the first part arrived: start it over
                        if (res.body) res.body.cancel().catch(() => {});
                        if (++resumes > RESUME_MAX) throw new Error('the project kept changing while it downloaded');
                        restart();
                        continue;
                    } else if (res.status >= 500) {
                        if (res.body) res.body.cancel().catch(() => {});
                        throw new Error(`resume returned status ${res.status}`);
                    } else {
                        return new Response(await res.blob(), {status: res.status, statusText: res.statusText});
                    }
                } else {
                    if (!res.ok || !res.body) {
                        return new Response(await res.blob(), {status: res.status, statusText: res.statusText});
                    }
                    etag = res.headers.get('ETag');
                    expected = Number(res.headers.get('Content-Length')) || 0;
                }
                const reader = res.body.getReader();
                for (;;) {
                    const {done, value} = await reader.read();
                    if (done) break;
                    chunks.push(value);
                    loaded += value.length;
                    if (expected && loaded > expected) expected = 0;
                    progress();
                }
                if (expected && loaded < expected) throw new Error('connection closed early');
                return new Response(new Blob(chunks), {status: 200});
            } catch (err) {
                if (!expected || loaded === 0) throw err;
                stalls = loaded > before ? 0 : stalls + 1;
                resumes++;
                if (resumes > RESUME_MAX || stalls >= RESUME_MAX_STALLS) {
                    throw new Error(`${err && err.message} (stopped at ${loaded} of ${expected} bytes after ${resumes} tries)`);
                }
                await new Promise(r => setTimeout(r, Math.min(300 + (stalls * 700), 3000)));
            }
        }
    } finally {
        setProgress(1);
    }
};

const COSTUME_EXT = /\.(png|jpe?g|gif|svg|bmp|webp)$/i;
const SOUND_EXT = /\.(wav|mp3|ogg|flac|m4a)$/i;
const assetDone = () => {
    if (state !== 3 || complete >= total) return;
    complete++;
    setProgress(complete / total);
};
const instrumented = new WeakSet();
const wrap = (obj, method, after) => {
    if (!obj || typeof obj[method] !== 'function' || instrumented.has(obj[method])) return;
    const original = obj[method];
    const wrapped = function (...args) {
        const result = original.apply(this, args);
        after(result);
        return result;
    };
    instrumented.add(wrapped);
    obj[method] = wrapped;
};
export const beginAssetLoading = (vm, manifest) => {
    if (!vm || !manifest) return;
    const names = Object.keys(manifest).filter(n => !n.startsWith('extraAssets/') && (COSTUME_EXT.test(n) || SOUND_EXT.test(n)));
    if (!names.length) return;
    const runtime = vm.runtime;
    wrap(runtime.renderer, 'createSVGSkin', assetDone);
    wrap(runtime.renderer, 'createBitmapSkin', assetDone);
    wrap(runtime.audioEngine, 'decodeSoundPlayer', result => {
        if (result && typeof result.then === 'function') result.then(assetDone, assetDone);
        else assetDone();
    });
    setState(3);
    total = names.length;
    info.totalBytes = names.reduce((sum, n) => sum + (parseInt(String(manifest[n]).split(':')[1], 10) || 0), 0);
    queueProgressHandlerUpdate();
};

export const fetchWithProgress = async (url, options = {}, attempt = 1) => {
    setState(1);
    info.loaded = 0;
    info.totalBytes = 0;
    info.rate = 0;
    setProgress(0);
    try {
        return await requestOnce(url, options.headers);
    } catch (err) {
        if (attempt >= (options.attempts || XHR_RETRY_ATTEMPTS)) throw err;
        await new Promise(res => setTimeout(res, XHR_RETRY_DELAY_MS * attempt));
        return fetchWithProgress(url, options, attempt + 1);
    }
};

// Scratch uses fetch() to download the project JSON, so we override it to monitor when the project is being downloaded.
const originalFetch = window.fetch;
window.fetch = (url, opts) => {
    const isGET = typeof opts === 'object' && opts && opts.method === 'GET';
    const isProjectURL = typeof url === 'string' && /^https:\/\/projects\.scratch\.mit\.edu\/\d+$/.test(url);
    if (isGET && isProjectURL) {
        return fetchWithProgress(url);
    }
    return originalFetch(url, opts);
};

const handleWorkerMessage = e => {
    const data = e.data;
    if (Array.isArray(data)) {
        complete += data.length;
        setProgress(complete / total);
    }
};

if (window.Worker) {
    let downloadWorker = null;
    const originalPostMessage = window.Worker.prototype.postMessage;
    window.Worker.prototype.postMessage = function (message) {
        if (downloadWorker === null) {
            if (message && message.url && message.id && message.options) {
                downloadWorker = this;
                downloadWorker.addEventListener('message', handleWorkerMessage);
            }
        }
        if (downloadWorker === this) {
            setState(2);
            total++;
        }
        originalPostMessage.call(this, message);
    };
}
