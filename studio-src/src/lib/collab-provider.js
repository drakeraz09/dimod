import log from './log.js';
import {runAsRemote} from './dimod-project.js';

const WS_BASE = process.env.DIMOD_WS_BASE;
const COLLAB_CV = 3;

const STALE_WHEN_QUEUED = new Set([
    'cursor', 'viewing', 'workspace-health', 'server-tab-caret', 'field-caret',
    'paint-preview', 'paint-cursor', 'blockspace-caret', 'anim-presence',
    // "my copy hashes to X": only true at the moment it is sent
    'anim-hash', 'blockspace-hash'
]);
const FINGERPRINT_TYPES = new Set(['workspace-health', 'anim-hash', 'blockspace-hash']);

const CHUNK_THRESHOLD_CHARS = 1024 * 1024;
const CHUNK_SIZE_CHARS = 768 * 1024;
// No size limit on what goes out live: anything big is just sent in more pieces. This only
// bounds how many pieces a receiver will collect for one message (~3GB), against garbage.
const MAX_CHUNKS = 4096;
const CHUNK_STALE_MS = 60 * 1000;
const CHUNKABLE_TYPES = new Set(['asset-update', 'blocks-state', 'dasset-patch', 'scene-state']);

// The relay drops (silently, for good) anything past 1000 messages in a second, and the
// ones it counts are exactly the ones that are never resent: edits. A long offline spell
// used to be flushed in one go on reconnect, so the newest edits past the first thousand
// vanished. Edits now leave through a token bucket well under that ceiling; cursors and
// the like have their own bucket on the relay and are not metered here.
const UNMETERED_TYPES = new Set([
    'cursor', 'cursor-chat', 'viewing', 'server-tab-caret', 'field-caret', 'paint-cursor', 'blockspace-caret',
    'anim-presence', 'paint-preview'
]);
const SEND_BURST = 300;
const SEND_PER_SEC = 300;
const DRAIN_RETRY_MS = 50;

// The relay sends {type: 'hb'} every HEARTBEAT_MS. A socket that has gone quiet for
// STALL_MS after having heartbeats is dead without the browser knowing yet (wifi drop,
// laptop lid, a proxy that forgot us): everything sent into it is lost and nothing
// arrives, while the editor still says "connected". Reconnect instead of waiting for TCP.
const HEARTBEAT_MS = 25 * 1000;
const STALL_MS = HEARTBEAT_MS * 2 + 15 * 1000;
const STALL_CHECK_MS = 5 * 1000;

class CollabProvider {
    constructor (projectId, token) {
        this.projectId = projectId;
        this.token = token;
        this.tabId = `${Date.now().toString(36)}-${Math.random().toString(36)
            .slice(2, 10)}`;
        this.connection = null;
        this.joined = false;
        // The relay numbers every edit it passes on. Reconnecting with the last number seen
        // gets this tab whatever it missed while it was gone (backend ws/studio.js replay).
        this._epoch = null;
        this._lastSeq = 0;
        this.connectionAttempts = 0;
        this.queuedData = [];
        this._tokens = SEND_BURST;
        this._tokensAt = Date.now();
        this._drainTimer = null;
        this._lastHeardAt = 0;
        this._heartbeats = false;
        this._stallTimer = null;
        this.status = 'connecting';

        this.onBlockEvent = null;
        this.onAssetUpdate = null;
        this.onTargetCreate = null;
        this.onTargetRename = null;
        this.onTargetDelete = null;
        this.onTargetReorder = null;
        this.onBlocksShared = null;
        this.onCursorUpdate = null;
        this.onCursorChat = null;
        this.onViewingUpdate = null;
        this.onPaintUpdate = null;
        this.onExtensionImport = null;
        this.onExtensionSync = null;
        this.onExtensionData = null;
        this.onExtensionRemove = null;
        this.onExtensionApprovalRequest = null;
        this.onExtensionApprovalVote = null;
        this.onExtensionApprovalResolved = null;
        this.onWorkspaceHealth = null;
        this.onPresenceUpdate = null;
        this.peerCount = 0;
        this.onSourceRestored = null;
        this.onStatusChange = null;

        this.openConnection();
    }

    setStatus (status) {
        this.status = status;
        if (this.onStatusChange) this.onStatusChange(status);
    }

    openConnection () {
        this.connectionAttempts += 1;
        this.setStatus(this.connectionAttempts > 1 ? 'reconnecting' : 'connecting');

        let base;
        if (WS_BASE) {
            const url = new URL(WS_BASE);
            base = `${url.protocol === 'https:' ? 'wss:' : 'ws:'}//${url.host}`;
        } else {
            base = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
        }
        const resume = this._epoch ? `&epoch=${encodeURIComponent(this._epoch)}&since=${this._lastSeq}` : '';
        const url = `${base}/ws/studio?project=${encodeURIComponent(this.projectId)}&token=${encodeURIComponent(this.token)}&cv=${COLLAB_CV}&tab=${encodeURIComponent(this.tabId)}${resume}`;

        try {
            this.connection = new WebSocket(url);
        } catch (e) {
            log.warn('Websocket support is not available in this browser', e);
            this.connection = null;
            this.setStatus('error');
            return;
        }

        this.connection.onerror = this.onError.bind(this);
        this.connection.onmessage = this.onMessage.bind(this);
        this.connection.onopen = this.onOpen.bind(this);
        this.connection.onclose = this.onClose.bind(this);
    }

    onError (event) {
        log.error(`Studio collab websocket error: ${JSON.stringify(event)}`);
    }

    onOpen () {
        this.connectionAttempts = 1;
        this._lastHeardAt = Date.now();
        this._heartbeats = false;
        if (!this._stallTimer) this._stallTimer = window.setInterval(() => this.checkStalled(), STALL_CHECK_MS);
    }

    checkStalled () {
        const conn = this.connection;
        if (!conn || !this.joined || !this._heartbeats) return;
        if (Date.now() - this._lastHeardAt < STALL_MS) return;
        log.warn('Studio collab connection went silent, reconnecting');
        conn.onclose = () => {};
        conn.onerror = () => {};
        conn.onmessage = () => {};
        conn.onopen = () => {};
        try { conn.close(); } catch (e) {}
        this.onClose({code: 1006});
    }

    addMessageListener (fn) {
        if (!this.messageListeners) this.messageListeners = new Set();
        this.messageListeners.add(fn);
        return () => this.messageListeners.delete(fn);
    }

    onMessage (event) {
        let msg;
        try { msg = JSON.parse(event.data); } catch (e) { return; }
        if (!msg || typeof msg.type !== 'string') return;
        this._lastHeardAt = Date.now();
        if (msg.type === 'hb') {
            this._heartbeats = true;
            if (this.queuedData.length) this.drain();
            return;
        }
        if (typeof msg.seq === 'number' && msg.type !== 'joined') {
            if (msg.seq <= this._lastSeq) return;
            this._lastSeq = msg.seq;
        }
        runAsRemote(() => this.handleMessage(msg));
        if (this.queuedData.length) this.drain();
    }

    handleMessage (msg) {
        if (this.messageListeners) {
            this.messageListeners.forEach(fn => {
                try { fn(msg); } catch (e) {}
            });
        }

        if (msg.type === 'joined') {
            this.joined = true;
            let gapMs = this._disconnectedAt ? Date.now() - this._disconnectedAt : 0;
            // Everything missed was replayed: nothing to catch up on. Some of it is gone (relay
            // restarted, or it was too long ago): catch up from the saved copy however short
            // the gap was.
            if (msg.gap === false) gapMs = 0;
            else if (msg.gap === true) gapMs = Math.max(gapMs, 3600 * 1000);
            if (typeof msg.epoch === 'string') this._epoch = msg.epoch;
            // replayed messages follow this one and carry on from `since`
            if (typeof msg.since === 'number') this._lastSeq = msg.since;
            else if (typeof msg.seq === 'number') this._lastSeq = msg.seq;
            this._disconnectedAt = 0;
            if (this._everJoined) window.dispatchEvent(new CustomEvent('dimod:collab-rejoined', {detail: {gapMs}}));
            this._everJoined = true;
            this.setStatus('connected');
            this.drain();
            return;
        }
        if (msg.type === 'asset-update-chunk') {
            this.handleChunk(msg);
            return;
        }
        if (msg.type === 'block-event') {
            if (this.onBlockEvent) this.onBlockEvent(msg.event, msg.from);
        } else if (msg.type === 'asset-update') {
            if (this.onAssetUpdate) this.onAssetUpdate(msg, msg.from);
        } else if (msg.type === 'target-create') {
            if (this.onTargetCreate) this.onTargetCreate(msg, msg.from);
        } else if (msg.type === 'target-rename') {
            if (this.onTargetRename) this.onTargetRename(msg, msg.from);
        } else if (msg.type === 'target-delete') {
            if (this.onTargetDelete) this.onTargetDelete(msg, msg.from);
        } else if (msg.type === 'target-reorder') {
            if (this.onTargetReorder) this.onTargetReorder(msg, msg.from);
        } else if (msg.type === 'blocks-shared') {
            if (this.onBlocksShared) this.onBlocksShared(msg, msg.from);
        } else if (msg.type === 'cursor') {
            if (this.onCursorUpdate) this.onCursorUpdate(msg, msg.from);
        } else if (msg.type === 'cursor-chat') {
            if (this.onCursorChat) this.onCursorChat(msg, msg.from);
        } else if (msg.type === 'viewing') {
            if (this.onViewingUpdate) this.onViewingUpdate(msg, msg.from);
        } else if (msg.type === 'paint-op' || msg.type === 'paint-preview' || msg.type === 'paint-cursor') {
            if (this.onPaintUpdate) this.onPaintUpdate(msg, msg.from);
        } else if (msg.type === 'extension-import') {
            if (this.onExtensionImport) this.onExtensionImport(msg, msg.from);
        } else if (msg.type === 'extension-sync') {
            if (this.onExtensionSync) this.onExtensionSync(msg.extensions || []);
        } else if (msg.type === 'extension-data') {
            if (this.onExtensionData) this.onExtensionData(msg, msg.from);
        } else if (msg.type === 'extension-remove') {
            if (this.onExtensionRemove) this.onExtensionRemove(msg, msg.from);
        } else if (msg.type === 'extension-approval-request') {
            if (this.onExtensionApprovalRequest) this.onExtensionApprovalRequest(msg, msg.from);
        } else if (msg.type === 'extension-approval-vote') {
            if (this.onExtensionApprovalVote) this.onExtensionApprovalVote(msg, msg.from);
        } else if (msg.type === 'extension-approval-resolved') {
            if (this.onExtensionApprovalResolved) this.onExtensionApprovalResolved(msg, msg.from);
        } else if (msg.type === 'workspace-health') {
            if (this.onWorkspaceHealth) this.onWorkspaceHealth(msg, msg.from);
        } else if (msg.type === 'presence') {
            const users = Array.isArray(msg.users) ? msg.users : [];
            this.peerCount = Math.max(0, users.length - 1);
            if (this.onPresenceUpdate) this.onPresenceUpdate(msg.users);
            window.dispatchEvent(new CustomEvent('dimod:presence', {detail: users}));
        } else if (msg.type === 'source-restored') {
            if (this.onSourceRestored) this.onSourceRestored(msg);
        }
    }

    onClose (e) {
        if (this.joined && !this._disconnectedAt) {
            // With heartbeats, a close that follows a long silence means the link died back
            // when it went silent, not now: the gap (what decides whether this tab catches
            // up from the saved copy) is measured from there.
            const silentFor = Date.now() - this._lastHeardAt;
            this._disconnectedAt = this._heartbeats && this._lastHeardAt && silentFor > HEARTBEAT_MS + 10000 ?
                this._lastHeardAt : Date.now();
        }
        this.joined = false;
        this._heartbeats = false;
        if (e && (e.code === 4001 || e.code === 4003)) {
            log.info(`Studio collab connection closed (${e.code}), not reconnecting.`);
            this.setStatus(e.code === 4003 ? 'forbidden' : 'error');
            return;
        }
        if (e && e.code === 4010) {
            this.setStatus('error');
            window.dispatchEvent(new CustomEvent('dimod:editor-too-old'));
            return;
        }
        if (e && e.code === 4008) {
            this.setStatus('rate-limited');
            this.setTimeout(this.openConnection.bind(this), this.randomizeDuration(4000) + 2000);
            return;
        }
        if (e && e.code === 4013) {
            this.setStatus('room-full');
            this.setTimeout(this.openConnection.bind(this), this.randomizeDuration(4000) + 8000);
            return;
        }
        this.setStatus('reconnecting');
        const randomizedTimeout = this.randomizeDuration(this.exponentialTimeout());
        this.setTimeout(this.openConnection.bind(this), randomizedTimeout);
    }

    exponentialTimeout () {
        return (Math.pow(2, Math.min(this.connectionAttempts, 5)) - 1) * 1000;
    }

    randomizeDuration (t) {
        return Math.random() * t;
    }

    setTimeout (fn, time) {
        this._connectionTimeout = window.setTimeout(fn, time);
    }

    send (type, data) {
        const str = JSON.stringify({ type, fromTab: this.tabId, ...data });
        if (str.length > CHUNK_THRESHOLD_CHARS && CHUNKABLE_TYPES.has(type)) {
            this.sendChunked(type, str);
            return;
        }
        this.sendRaw(type, str);
    }

    isBacklogged () {
        return !!this.connection && this.connection.bufferedAmount > 256 * 1024;
    }

    isLive () {
        return !!this.connection && this.connection.readyState === WebSocket.OPEN && this.joined;
    }

    sendRaw (type, str) {
        if (STALE_WHEN_QUEUED.has(type)) {
            if (!this.isLive() || this.isBacklogged()) return;
            // a fingerprint of a copy whose own edits are still waiting to go out would only
            // tell everyone this tab is out of sync
            if (FINGERPRINT_TYPES.has(type) && this.queuedData.length) return;
            this.connection.send(str);
            return;
        }
        this.queuedData.push({str, metered: !UNMETERED_TYPES.has(type)});
        this.drain();
    }

    // Sends what is waiting, oldest first, as fast as the relay's budget allows.
    drain () {
        if (!this.isLive()) return;
        const now = Date.now();
        this._tokens = Math.min(SEND_BURST, this._tokens + ((now - this._tokensAt) * SEND_PER_SEC / 1000));
        this._tokensAt = now;
        const queue = this.queuedData;
        let sent = 0;
        while (sent < queue.length) {
            const item = queue[sent];
            if (item.metered) {
                if (this._tokens < 1) break;
                this._tokens -= 1;
            }
            this.connection.send(item.str);
            sent++;
        }
        if (sent) queue.splice(0, sent);
        if (queue.length && !this._drainTimer) {
            this._drainTimer = window.setTimeout(() => {
                this._drainTimer = null;
                this.drain();
            }, DRAIN_RETRY_MS);
        }
    }

    sendChunked (type, str) {
        this._chunkSeq = (this._chunkSeq || 0) + 1;
        const id = `${Date.now().toString(36)}-${this._chunkSeq}`;
        const count = Math.ceil(str.length / CHUNK_SIZE_CHARS);
        for (let i = 0; i < count; i++) {
            this.sendRaw('asset-update-chunk', JSON.stringify({
                type: 'asset-update-chunk',
                id,
                index: i,
                count,
                data: str.slice(i * CHUNK_SIZE_CHARS, (i + 1) * CHUNK_SIZE_CHARS)
            }));
        }
    }

    handleChunk (msg) {
        if (typeof msg.id !== 'string' || !Number.isInteger(msg.index) || !Number.isInteger(msg.count) ||
            typeof msg.data !== 'string' || msg.count < 1 || msg.count > MAX_CHUNKS) {
            return;
        }
        if (!this._chunkBuffers) this._chunkBuffers = new Map();
        const key = `${msg.from}:${msg.id}`;
        let entry = this._chunkBuffers.get(key);
        if (!entry) {
            if (this._chunkBuffers.size >= 16) return;
            entry = {parts: new Array(msg.count), got: 0, lastAt: Date.now(), from: msg.from};
            this._chunkBuffers.set(key, entry);
        }
        if (msg.index >= entry.parts.length || entry.parts[msg.index] !== undefined) return;
        entry.parts[msg.index] = msg.data;
        entry.got++;
        const now = Date.now();
        // stale means no piece for a while, not a big upload on a slow line still arriving
        entry.lastAt = now;
        this._chunkBuffers.forEach((v, k) => {
            if (now - v.lastAt > CHUNK_STALE_MS) this._chunkBuffers.delete(k);
        });
        if (entry.got < entry.parts.length) return;
        this._chunkBuffers.delete(key);
        let whole;
        try {
            whole = JSON.parse(entry.parts.join(''));
        } catch (e) {
            return;
        }
        if (!whole || !CHUNKABLE_TYPES.has(whole.type)) return;
        whole.from = msg.from;
        whole.fromUsername = msg.fromUsername;
        this.handleMessage(whole);
    }

    sendBlockEvent (eventJson) {
        this.send('block-event', { event: eventJson });
    }

    sendAssetUpdate (payload) {
        this.send('asset-update', payload);
    }

    sendTargetCreate (payload) {
        this.send('target-create', payload);
    }

    sendTargetRename (payload) {
        this.send('target-rename', payload);
    }

    sendTargetDelete (payload) {
        this.send('target-delete', payload);
    }

    sendTargetReorder (payload) {
        this.send('target-reorder', payload);
    }

    sendBlocksShared (payload) {
        this.send('blocks-shared', payload);
    }

    sendCursorUpdate (payload) {
        this.send('cursor', payload);
    }

    sendCursorChat (payload) {
        this.send('cursor-chat', payload);
    }

    sendViewingUpdate (payload) {
        this.send('viewing', payload);
    }

    sendPaintOp (payload) {
        this.send('paint-op', payload);
    }

    sendPaintPreview (payload) {
        this.send('paint-preview', payload);
    }

    sendPaintCursor (payload) {
        this.send('paint-cursor', payload);
    }

    sendExtensionImport (payload) {
        this.send('extension-import', payload);
    }

    sendExtensionData (payload) {
        this.send('extension-data', payload);
    }

    sendExtensionRemove (payload) {
        this.send('extension-remove', payload);
    }

    sendExtensionApprovalRequest (payload) {
        this.send('extension-approval-request', payload);
    }

    sendExtensionApprovalVote (payload) {
        this.send('extension-approval-vote', payload);
    }

    sendExtensionApprovalResolved (payload) {
        this.send('extension-approval-resolved', payload);
    }

    sendWorkspaceHealth (payload) {
        this.send('workspace-health', payload);
    }

    requestCloseConnection () {
        if (this.connection &&
            this.connection.readyState !== WebSocket.CLOSING &&
            this.connection.readyState !== WebSocket.CLOSED) {
            this.connection.onclose = () => {};
            this.connection.onerror = () => {};
            this.connection.close();
        }
        this.clear();
    }

    clear () {
        this.connection = null;
        this.joined = false;
        this.onBlockEvent = null;
        this.onAssetUpdate = null;
        this.onTargetCreate = null;
        this.onTargetRename = null;
        this.onTargetDelete = null;
        this.onTargetReorder = null;
        this.onBlocksShared = null;
        this.onCursorUpdate = null;
        this.onCursorChat = null;
        this.onPaintUpdate = null;
        this.onViewingUpdate = null;
        this.onExtensionImport = null;
        this.onExtensionSync = null;
        this.onExtensionData = null;
        this.onExtensionRemove = null;
        this.onExtensionApprovalRequest = null;
        this.onExtensionApprovalVote = null;
        this.onExtensionApprovalResolved = null;
        this.onWorkspaceHealth = null;
        this.onPresenceUpdate = null;
        this.onSourceRestored = null;
        this.onStatusChange = null;
        if (this._connectionTimeout) {
            clearTimeout(this._connectionTimeout);
            this._connectionTimeout = null;
        }
        if (this._drainTimer) {
            clearTimeout(this._drainTimer);
            this._drainTimer = null;
        }
        if (this._stallTimer) {
            clearInterval(this._stallTimer);
            this._stallTimer = null;
        }
        this.connectionAttempts = 0;
    }
}

export default CollabProvider;
