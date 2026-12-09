/* eslint-env jest, browser */
import paper from '@turbowarp/paper';

import {
    clearCollabTransport,
    commitLocalChanges,
    liveCommit,
    receivePacket,
    resetCollab,
    setCollabCostume,
    setCollabDocHost,
    setCollabHost,
    setCollabTransport
} from '../../src/dimod/collab';
import {rebuildIndex, resetDimod} from '../../src/dimod/store';

const COSTUME = {targetId: 'sprite-1', costumeIndex: 0};
let sent;

beforeEach(() => {
    jest.useFakeTimers();
    // jest's fake timers hand out id 0 first, which the engine (rightly, for a browser)
    // reads as "no timer pending"
    setTimeout(() => {}, 0);
    paper.setup(new paper.Size(960, 720));
    resetDimod();
    resetCollab();
    paper.project.activeLayer.data.isPaintingLayer = true;
    rebuildIndex();
    sent = [];
    setCollabTransport({send: packet => sent.push(packet)});
    setCollabHost({updateImage: jest.fn()});
    setCollabDocHost({syncStores: jest.fn()});
    setCollabCostume(COSTUME);
});

afterEach(() => {
    clearCollabTransport();
    setCollabHost(null);
    setCollabDocHost(null);
    setCollabCostume(null);
    jest.useRealTimers();
});

const square = (x, color) => {
    const item = new paper.Path.Rectangle({point: [x, 100], size: [50, 50], insert: true});
    item.fillColor = color;
    return item;
};
const opsSent = () => sent.filter(p => p.op === 'ops').reduce((all, p) => all.concat(p.ops), []);

// A change made outside a pointer gesture (a fill picked in the side panel) is sent by a
// short timer. A collaborator's ops landing inside that window used to re-read the baseline
// from the canvas, so the change counted as already sent and never left this tab.
test('a change still waiting for its live commit is sent before a peer\'s ops are applied', () => {
    const mine = square(100, new paper.Color(1, 0, 0)); // not a css name: the canvas mock parses every name as black
    commitLocalChanges(true); // baseline
    commitLocalChanges(true);
    sent.length = 0;

    mine.fillColor = new paper.Color(0, 0, 1);
    liveCommit(true); // pending, not sent yet
    expect(opsSent()).toHaveLength(0);

    // a peer's unrelated op arrives before the timer fires
    receivePacket({
        v: 1, op: 'ops', targetId: COSTUME.targetId, costumeIndex: COSTUME.costumeIndex,
        ops: [{op: 'remove', did: 'someone-elses-item', st: {v: 9999, w: 'peer'}}]
    }, 'peer-1');
    jest.advanceTimersByTime(500);

    expect(opsSent().filter(o => o.op === 'modify')).toHaveLength(1);
});
