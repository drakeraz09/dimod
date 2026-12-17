import paper from '@turbowarp/paper';
import {getGuideLayer} from '../layer';
import {getAllSelectableRootItems, getSelectedRootItems} from '../selection';
import {getGuideColor} from '../guides';
import {SELECTION_STROKE_WIDTH} from '../../lib/guide-colors';
import Cursors from '../../lib/cursors';

const catmullRom = (a, b, c, d, t) => b + (0.5 * t * (c - a + (t * ((2 * a) - (5 * b) + (4 * c) - d +
    (t * ((3 * (b - c)) + d - a))))));
const spline = (f, x, n) => {
    const k = Math.min(Math.floor(x), n - 1);
    const at = i => {
        if (i < 0) return (2 * f(0)) - f(1);
        return i > n ? (2 * f(n)) - f(n - 1) : f(i);
    };
    return catmullRom(at(k - 1), f(k), f(k + 1), at(k + 2), x - k);
};

class WarpTool extends paper.Tool {
    constructor (onUpdateImage, setCursor, cells) {
        super();
        this.onUpdateImage = onUpdateImage;
        this.setCursor = setCursor;
        this.cells = cells;
        this.onMouseDown = this.handleMouseDown;
        this.onMouseDrag = this.handleMouseDrag;
        this.onMouseUp = this.handleMouseUp;
        this.onMouseMove = this.handleMouseMove;
        this.reset();
    }
    setCells (cells) {
        this.cells = cells;
        this.reset();
    }
    targets () {
        const selected = getSelectedRootItems();
        return (selected.length ? selected : getAllSelectableRootItems()).filter(item => !item.locked);
    }
    reset () {
        this.drag = null;
        this.roots = this.targets();
        this.records = [];
        const visit = item => {
            if (item instanceof paper.Path) {
                this.records.push({
                    item,
                    segs: item.segments.map(seg => ({
                        seg,
                        p: item.localToGlobal(seg.point),
                        i: item.localToGlobal(seg.point.add(seg.handleIn)),
                        o: item.localToGlobal(seg.point.add(seg.handleOut)),
                        lp: seg.point.clone(),
                        li: seg.handleIn.clone(),
                        lo: seg.handleOut.clone()
                    }))
                });
            } else if (item.children) {
                item.children.forEach(visit);
            } else {
                this.records.push({item, p: item.parent.localToGlobal(item.position), lp: item.position.clone()});
            }
        };
        this.roots.forEach(visit);
        const rect = this.roots.length ? this.roots.map(item => item.bounds).reduce((a, b) => a.unite(b)) : null;
        this.rect = rect && rect.expand(rect.width < 1 ? 8 : 0, rect.height < 1 ? 8 : 0);
        const n = this.cells;
        this.home = this.rect ? Array.from({length: n + 1}, (_, j) => Array.from({length: n + 1}, (__, i) =>
            new paper.Point(this.rect.x + (this.rect.width * i / n), this.rect.y + (this.rect.height * j / n)))) : [];
        this.pts = this.home.map(row => row.map(p => p.clone()));
        this.draw();
    }
    refresh () {
        const roots = this.targets();
        const stale = roots.length !== this.roots.length || roots.some((item, i) => item !== this.roots[i]) ||
            this.records.some(r => !r.item.isInserted() || (r.segs ?
                r.item.segments.length !== r.segs.length || r.segs.some((s, k) => r.item.segments[k] !== s.seg ||
                    !s.seg.point.equals(s.lp) || !s.seg.handleIn.equals(s.li) || !s.seg.handleOut.equals(s.lo)) :
                !r.item.position.isClose(r.lp, 1e-6)));
        if (stale) this.reset();
    }
    warper () {
        const n = this.cells;
        const r = this.rect;
        const d = this.pts.map((row, j) => row.map((p, i) => p.subtract(this.home[j][i])));
        return p => {
            const u = Math.max(0, Math.min(n, (p.x - r.x) / r.width * n));
            const v = Math.max(0, Math.min(n, (p.y - r.y) / r.height * n));
            return p.add(new paper.Point(
                spline(j => spline(i => d[j][i].x, u, n), v, n),
                spline(j => spline(i => d[j][i].y, u, n), v, n)
            ));
        };
    }
    apply () {
        const warp = this.warper();
        for (const r of this.records) {
            if (r.segs) {
                for (const s of r.segs) {
                    s.lp = r.item.globalToLocal(warp(s.p));
                    s.li = r.item.globalToLocal(warp(s.i)).subtract(s.lp);
                    s.lo = r.item.globalToLocal(warp(s.o)).subtract(s.lp);
                    s.seg.point = s.lp;
                    s.seg.handleIn = s.li;
                    s.seg.handleOut = s.lo;
                }
            } else {
                r.item.position = r.item.parent.globalToLocal(warp(r.p));
                r.lp = r.item.position.clone();
            }
        }
    }
    draw () {
        if (this.guide) this.guide.remove();
        this.guide = null;
        this.zoom = paper.view.zoom;
        if (!this.rect || !this.records.length) return;
        const n = this.cells;
        const z = paper.view.zoom;
        const warp = this.warper();
        const line = (a, b) => Array.from({length: (n * 8) + 1}, (_, k) =>
            warp(a.add(b.subtract(a).multiply(k / (n * 8)))));
        const lines = [];
        for (let k = 0; k <= n; k++) {
            lines.push(line(this.home[k][0], this.home[k][n]), line(this.home[0][k], this.home[n][k]));
        }
        const stroke = (color, width) => new paper.Group({
            children: lines.map(segments => new paper.Path({segments, insert: false})),
            strokeColor: color,
            strokeWidth: width / z,
            insert: false
        });
        const dots = [];
        for (const center of [].concat(...this.pts)) {
            dots.push(new paper.Path.Circle({center, radius: 5.5 / z, fillColor: 'black', insert: false}),
                new paper.Path.Circle({center, radius: 4 / z, fillColor: getGuideColor(), insert: false}));
        }
        this.guide = new paper.Group({
            children: [
                stroke('black', SELECTION_STROKE_WIDTH + 2),
                stroke(getGuideColor(), SELECTION_STROKE_WIDTH),
                ...dots
            ],
            insert: false
        });
        this.guide.guide = true;
        this.guide.data.isHelperItem = true;
        this.guide.parent = getGuideLayer();
    }
    hit (point) {
        let best = null;
        let dist = 8 / paper.view.zoom;
        this.pts.forEach((row, j) => row.forEach((p, i) => {
            if (p.getDistance(point) < dist) {
                dist = p.getDistance(point);
                best = {i, j};
            }
        }));
        return best;
    }
    handleMouseMove (event) {
        if (paper.view.zoom !== this.zoom) this.draw();
        this.setCursor(this.hit(event.point) ? Cursors.GRAB : Cursors.DEFAULT);
    }
    handleMouseDown (event) {
        if (event.event.button > 0) return;
        this.refresh();
        this.drag = this.hit(event.point);
        if (!this.drag) return;
        this.drag.from = this.pts[this.drag.j][this.drag.i];
        this.setCursor(Cursors.GRABBING);
    }
    handleMouseDrag (event) {
        if (!this.drag) return;
        this.pts[this.drag.j][this.drag.i] = this.drag.from.add(event.point.subtract(event.downPoint));
        this.drag.moved = true;
        this.apply();
        this.draw();
    }
    handleMouseUp (event) {
        if (this.drag && this.drag.moved) this.onUpdateImage();
        this.drag = null;
        this.setCursor(this.hit(event.point) ? Cursors.GRAB : Cursors.DEFAULT);
    }
    deactivateTool () {
        if (this.guide) this.guide.remove();
        this.guide = null;
        this.setCursor(Cursors.DEFAULT);
    }
}

export default WarpTool;
