const EMPTY_FAMILY = /(^|,)\s*(?:""|'')\s*(?=,|$)/g;

const cleanFamilies = families => {
    const cleaned = String(families).replace(EMPTY_FAMILY, '$1').replace(/^\s*,\s*|\s*,\s*$/g, '').replace(/,\s*,/g, ',');
    return cleaned.trim() ? cleaned : 'sans-serif';
};

const cleanFont = font => {
    if (typeof font !== 'string') return font;
    if (font.indexOf('""') === -1 && font.indexOf("''") === -1 && !/\d(?:px|pt|em|rem|%)\s*(?:\/\s*\S+\s*)?$/.test(font)) return font;
    const match = /^(.*?\d(?:\.\d+)?(?:px|pt|em|rem|%)(?:\s*\/\s*\S+)?)\s*(.*)$/.exec(font);
    if (!match) return font;
    return `${match[1]} ${cleanFamilies(match[2])}`;
};

const isEdge = () => typeof navigator !== 'undefined' && /\bEdg(?:e|A|iOS)?\//.test(navigator.userAgent || '');

const wrapFontProperty = proto => {
    if (!proto) return;
    const desc = Object.getOwnPropertyDescriptor(proto, 'font');
    if (!desc || !desc.set || desc.set.dimodGuarded) return;
    const set = function (value) {
        desc.set.call(this, cleanFont(value));
    };
    set.dimodGuarded = true;
    Object.defineProperty(proto, 'font', {configurable: true, enumerable: desc.enumerable, get: desc.get, set});
};

const wrapFontSet = fontSet => {
    if (!fontSet || fontSet.dimodGuarded) return;
    for (const name of ['load', 'check']) {
        const original = fontSet[name];
        if (typeof original !== 'function') continue;
        fontSet[name] = function (font, ...rest) {
            return original.call(this, cleanFont(font), ...rest);
        };
    }
    fontSet.dimodGuarded = true;
};

const IRIS_WORKER_MARKERS = ['transferToImageBitmap', 'fonts.load', 'rastered'];
const blockedBlobs = new WeakSet();
const blockedUrls = new Set();

const blockTextWorkers = () => {
    if (typeof Worker !== 'function' || typeof Blob !== 'function' || Worker.dimodGuarded) return;
    const NativeBlob = Blob;
    const GuardedBlob = function (parts, options) {
        const blob = new NativeBlob(parts, options);
        try {
            if (Array.isArray(parts) && parts.some(part => typeof part === 'string' &&
                IRIS_WORKER_MARKERS.every(marker => part.indexOf(marker) !== -1))) {
                blockedBlobs.add(blob);
            }
        } catch (e) {}
        return blob;
    };
    GuardedBlob.prototype = NativeBlob.prototype;
    Object.setPrototypeOf(GuardedBlob, NativeBlob);
    window.Blob = GuardedBlob;
    const createObjectURL = URL.createObjectURL;
    URL.createObjectURL = function (object) {
        const url = createObjectURL.call(this, object);
        if (blockedBlobs.has(object)) blockedUrls.add(url);
        return url;
    };
    const NativeWorker = Worker;
    const GuardedWorker = function (url, options) {
        if (blockedUrls.has(String(url))) throw new Error('Text worker disabled on Edge');
        return new NativeWorker(url, options);
    };
    GuardedWorker.prototype = NativeWorker.prototype;
    Object.setPrototypeOf(GuardedWorker, NativeWorker);
    GuardedWorker.dimodGuarded = true;
    window.Worker = GuardedWorker;
};

const install = () => {
    if (typeof window === 'undefined' || window.dimodEdgeFontGuard) return;
    window.dimodEdgeFontGuard = true;
    try {
        wrapFontProperty(typeof CanvasRenderingContext2D !== 'undefined' && CanvasRenderingContext2D.prototype);
        wrapFontProperty(typeof OffscreenCanvasRenderingContext2D !== 'undefined' && OffscreenCanvasRenderingContext2D.prototype);
        wrapFontSet(typeof document !== 'undefined' && document.fonts);
        if (isEdge()) blockTextWorkers();
    } catch (e) {
        console.warn('font guard', e);
    }
};

install();

export {cleanFont, cleanFamilies};
export default install;
