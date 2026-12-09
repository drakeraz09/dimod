import paper from '@turbowarp/paper';
import classNames from 'classnames';
import React from 'react';
import {CENTER} from '../../helper/view';
import {
    activeGhosts,
    ghostCostumes,
    ghostState,
    hasGhostSource,
    isGhostPicked,
    setGhostOn,
    setGhostOpacity,
    subscribeGhost,
    toggleGhostPick
} from '../../dimod/ghost';
import floatMenu from '../../lib/float-menu';
import controls from '../dimod-view-controls/dimod-view-controls.css';
import styles from './dimod-ghost.css';
import ghostIcon from './ghost.svg';

const floating = floatMenu(controls.menuFloating);
const images = new Map();
const imageFor = (item, onLoad) => {
    let entry = images.get(item.assetId);
    if (!entry) {
        const img = new Image();
        entry = {img, ready: false};
        img.onload = () => { entry.ready = true; onLoad(); };
        img.src = item.url();
        images.set(item.assetId, entry);
        if (images.size > 48) images.delete(images.keys().next().value);
    }
    return entry;
};

class DimodGhostOverlay extends React.Component {
    constructor (props) {
        super(props);
        this.setRef = el => { this.el = el; };
        this.tick = this.tick.bind(this);
        this.redraw = () => { this.last = ''; };
        this.last = '';
    }
    componentDidMount () {
        this.unsubscribe = subscribeGhost(this.redraw);
        this.frame = requestAnimationFrame(this.tick);
    }
    componentWillUnmount () {
        cancelAnimationFrame(this.frame);
        this.unsubscribe();
    }
    tick () {
        this.frame = requestAnimationFrame(this.tick);
        if (!this.el || !paper.view || !CENTER) return;
        const list = activeGhosts();
        const width = this.el.clientWidth;
        const height = this.el.clientHeight;
        const m = paper.view.matrix;
        const key = list.length ? [width, height, m.a, m.b, m.c, m.d, m.tx, m.ty, CENTER.x, CENTER.y,
            ghostState().opacity, ...list.map(item => `${item.assetId}:${item.cx}:${item.cy}`)].join(',') : '';
        if (key === this.last) return;
        this.last = key;
        this.draw(list, width, height, m);
    }
    draw (list, width, height, m) {
        const ratio = window.devicePixelRatio || 1;
        const w = Math.round(width * ratio);
        const h = Math.round(height * ratio);
        if (this.el.width !== w || this.el.height !== h) {
            this.el.width = w;
            this.el.height = h;
        }
        const ctx = this.el.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, w, h);
        if (!list.length) return;
        const zoom = Math.hypot(m.a, m.b);
        ctx.setTransform(ratio * m.a, ratio * m.b, ratio * m.c, ratio * m.d, ratio * m.tx, ratio * m.ty);
        ctx.globalAlpha = ghostState().opacity;
        for (const item of list) {
            const {img, ready} = imageFor(item, this.redraw);
            if (!ready) continue;
            const s = item.scale;
            ctx.imageSmoothingEnabled = item.vector || zoom * s < 1.5;
            ctx.drawImage(img, CENTER.x - (item.cx * s), CENTER.y - (item.cy * s),
                (item.w || img.naturalWidth) * s, (item.h || img.naturalHeight) * s);
        }
    }
    render () {
        return <canvas className={styles.overlay} ref={this.setRef} />;
    }
}

class DimodGhostButton extends React.Component {
    constructor (props) {
        super(props);
        this.setRef = el => { this.el = el; };
        this.state = {open: false};
        this.update = () => this.forceUpdate();
        this.handleDown = e => {
            if (this.el && !this.el.contains(e.target)) this.close();
        };
        this.handleKey = e => {
            if (e.key === 'Escape') this.close();
        };
        this.handleMenu = e => {
            e.preventDefault();
            if (this.state.open) this.close();
            else this.open();
        };
        this.handleToggle = () => {
            const picked = ghostCostumes().some(item => !item.current && isGhostPicked(item));
            if (picked) setGhostOn(!ghostState().on);
            else this.open();
        };
        this.handlePick = e => {
            const item = this.items[Number(e.currentTarget.dataset.index)];
            if (item) toggleGhostPick(item);
        };
        this.handleOpacity = e => setGhostOpacity(Number(e.target.value) / 100);
    }
    componentDidMount () { this.unsubscribe = subscribeGhost(this.update); }
    componentWillUnmount () {
        this.unsubscribe();
        this.close();
    }
    open () {
        this.setState({open: true});
        document.addEventListener('mousedown', this.handleDown, true);
        document.addEventListener('keydown', this.handleKey, true);
    }
    close () {
        if (this.state.open) this.setState({open: false});
        document.removeEventListener('mousedown', this.handleDown, true);
        document.removeEventListener('keydown', this.handleKey, true);
    }
    render () {
        if (!hasGhostSource()) return null;
        const on = activeGhosts().length > 0;
        const opacity = Math.round(ghostState().opacity * 100);
        this.items = this.state.open ? ghostCostumes() : [];
        return (
            <div className={styles.anchor} ref={this.setRef}>
                <button
                    className={classNames(controls.button, {[controls.active]: on})}
                    title={this.props.title}
                    onClick={this.handleToggle}
                    onContextMenu={this.handleMenu}
                >
                    <img className={controls.icon} draggable={false} src={ghostIcon} />
                </button>
                <button
                    className={classNames(controls.button, controls.caret)}
                    title={this.props.title}
                    onClick={this.handleMenu}
                >
                    <span className={controls.caretArrow} />
                </button>
                {this.state.open ? (
                    <div className={classNames(controls.menu, controls.menuGrid, styles.menu)} ref={floating}>
                        <div className={styles.tiles}>
                            {this.items.map((item, index) => (
                                <button
                                    className={classNames(styles.tile, {
                                        [styles.tileOn]: !item.current && isGhostPicked(item)
                                    })}
                                    data-index={index}
                                    disabled={item.current}
                                    key={item.assetId + index}
                                    title={item.name}
                                    onClick={this.handlePick}
                                >
                                    <img draggable={false} loading="lazy" src={item.url()} />
                                    <span className={styles.number}>{index + 1}</span>
                                </button>
                            ))}
                        </div>
                        <label className={styles.opacity}>
                            <input
                                max={100}
                                min={5}
                                step={5}
                                type="range"
                                value={opacity}
                                onChange={this.handleOpacity}
                            />
                            <span>{`${opacity}%`}</span>
                        </label>
                    </div>
                ) : null}
            </div>
        );
    }
}

export {DimodGhostButton, DimodGhostOverlay};
