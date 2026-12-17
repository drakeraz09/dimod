import paper from '@turbowarp/paper';
import PropTypes from 'prop-types';
import React from 'react';
import {connect} from 'react-redux';
import bindAll from 'lodash.bindall';
import {defineMessages} from 'react-intl';
import Modes from '../lib/modes';
import {changeMode} from '../reducers/modes';
import {setCursor} from '../reducers/cursor';
import WarpTool from '../helper/tools/warp-tool';
import ToolSelectComponent from '../components/tool-select-base/tool-select-base.jsx';
import warpIcon from '../components/warp-mode/warp.svg';

const messages = defineMessages({
    warp: {
        defaultMessage: 'Warp',
        description: 'Label for the tool that bends shapes by dragging points on a grid',
        id: 'paint.warpMode.warp'
    }
});

class WarpMode extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, ['activateTool', 'deactivateTool']);
    }
    componentDidMount () {
        if (this.props.isActive) this.activateTool();
    }
    componentWillReceiveProps (nextProps) {
        const prev = this.props.selectedItems;
        if (this.tool && nextProps.warpGrid !== this.props.warpGrid) {
            this.tool.setCells(nextProps.warpGrid);
        } else if (this.tool && (nextProps.selectedItems.length !== prev.length ||
            nextProps.selectedItems.some((item, i) => item !== prev[i]))) {
            this.tool.reset();
        } else if (this.tool && nextProps.undo !== this.props.undo) {
            this.tool.refresh();
        }
        if (nextProps.isActive && !this.props.isActive) this.activateTool(nextProps.warpGrid);
        else if (!nextProps.isActive && this.props.isActive) this.deactivateTool();
    }
    shouldComponentUpdate (nextProps) {
        return nextProps.isActive !== this.props.isActive;
    }
    componentWillUnmount () {
        if (this.tool) this.deactivateTool();
    }
    activateTool (cells = this.props.warpGrid) {
        this.tool = new WarpTool(this.props.onUpdateImage, this.props.setCursor, cells);
        this.tool.activate();
    }
    deactivateTool () {
        this.tool.deactivateTool();
        this.tool.remove();
        this.tool = null;
    }
    render () {
        return (
            <ToolSelectComponent
                imgDescriptor={messages.warp}
                imgSrc={warpIcon}
                isSelected={this.props.isActive}
                onMouseDown={this.props.onPick}
            />
        );
    }
}

WarpMode.propTypes = {
    isActive: PropTypes.bool.isRequired,
    onPick: PropTypes.func.isRequired,
    onUpdateImage: PropTypes.func.isRequired,
    selectedItems: PropTypes.arrayOf(PropTypes.instanceOf(paper.Item)).isRequired,
    setCursor: PropTypes.func.isRequired,
    undo: PropTypes.shape({pointer: PropTypes.number}).isRequired,
    warpGrid: PropTypes.number.isRequired
};

const mapStateToProps = state => ({
    isActive: state.scratchPaint.mode === Modes.WARP,
    selectedItems: state.scratchPaint.selectedItems,
    undo: state.scratchPaint.undo,
    warpGrid: state.scratchPaint.dimodBrush.warpGrid
});
const mapDispatchToProps = dispatch => ({
    onPick: () => dispatch(changeMode(Modes.WARP)),
    setCursor: cursor => dispatch(setCursor(cursor))
});

export {messages as warpMessages};
export default connect(mapStateToProps, mapDispatchToProps)(WarpMode);
