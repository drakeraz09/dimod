import React from 'react';
import Modal from '../containers/modal.jsx';
import Box from '../components/box/box.jsx';
import promptStyles from '../components/prompt/prompt.css';

const SITE = process.env.DIMOD_SITE_ORIGIN || window.location.origin;

export default class DimodNews extends React.Component {
    constructor (props) {
        super(props);
        this.state = {news: [], at: 0};
        this.close = this.close.bind(this);
    }
    componentDidMount () {
        if (/embed/.test(location.pathname)) return;
        const seen = Number(localStorage.getItem('dimod_news_seen')) || 0;
        fetch(`${SITE}/v2/studio/news`)
            .then(r => (r.ok ? r.json() : {news: []}))
            .then(r => this.setState({news: (r.news || []).filter(n => n.id > seen)}))
            .catch(() => {});
    }
    close () {
        localStorage.setItem('dimod_news_seen', String(Math.max(...this.state.news.map(n => n.id))));
        this.setState({news: []});
    }
    render () {
        const {news, at} = this.state;
        if (!news.length) return null;
        const n = news[at];
        const step = d => this.setState({at: at + d});
        return (
            <Modal id="dimodNews" contentLabel="What's new" className={promptStyles.modalContent} onRequestClose={this.close}>
                <Box className={promptStyles.body}>
                    {n.banner ? <img src={n.banner} alt="" style={{display: 'block', width: '100%', maxHeight: '14rem', objectFit: 'cover', borderRadius: '.5rem', marginBottom: '.75rem'}} /> : null}
                    <div style={{whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.45}}>{n.body}</div>
                    <Box className={promptStyles.buttonRow} style={{display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '.5rem', marginTop: '1rem'}}>
                        {news.length > 1 ? <span style={{marginRight: 'auto', opacity: 0.7}}>{`${at + 1} of ${news.length}`}</span> : null}
                        {at ? <button className={promptStyles.cancelButton} onClick={() => step(-1)}>{'Back'}</button> : null}
                        {at < news.length - 1 ?
                            <button className={promptStyles.okButton} onClick={() => step(1)}>{'Next'}</button> :
                            <button className={promptStyles.okButton} onClick={this.close}>{'Got it'}</button>}
                    </Box>
                </Box>
            </Modal>
        );
    }
}
