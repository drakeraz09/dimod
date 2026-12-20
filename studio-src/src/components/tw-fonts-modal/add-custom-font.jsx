import React from 'react';
import {toWoff} from '../../lib/dimod-animation/objects';
import PropTypes from 'prop-types';
import {injectIntl, intlShape, defineMessages, FormattedMessage} from 'react-intl';
import {askAlert} from '../../lib/dimod-ui';
import bindAll from 'lodash.bindall';
import styles from './fonts-modal.css';
import LoadTemporaryFont from './load-temporary-font.jsx';
import FontName from './font-name.jsx';
import FontPlayground from './font-playground.jsx';
import FontFallback from './font-fallback.jsx';
import AddButton from './add-button.jsx';

const messages = defineMessages({
    error: {
        defaultMessage: 'Failed to read font file: {error}',
        description: 'Part of font management modal. Appears when a font from a local file could not be read.',
        id: 'tw.fonts.readError'
    }
});

export const FONT_FORMATS = [
    'ttf',
    'otf',
    'woff',
    'woff2'
];

const formatFontName = filename => {
    // Remove file extension
    const idx = filename.indexOf('.');
    if (idx !== -1) {
        filename = filename.substring(0, idx);
    }
    return filename;
};

const getDataFormat = filename => {
    const parts = filename.split('.');
    const extension = parts[parts.length - 1];
    if (FONT_FORMATS.includes(extension)) {
        return extension;
    }
    // We'll just guess
    return 'ttf';
};

class AddCustomFont extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleChangeFile',
            'handleChangeName',
            'handleChangeFallback',
            'handleFinish',
            'handleFetch'
        ]);
        this.state = {
            file: null,
            url: null,
            name: '',
            format: '',
            fallback: FontFallback.DEFAULT,
            loading: false,
            link: ''
        };
    }

    componentWillUnmount () {
        URL.revokeObjectURL(this.state.url);
    }

    handleChangeFile (e) {
        const file = e.target.files[0] || null;
        if (file) {
            this.setState({
                file,
                name: formatFontName(file.name),
                format: getDataFormat(file.name),
                url: URL.createObjectURL(file)
            });
        } else {
            URL.revokeObjectURL(this.state.url);
            this.setState({
                file,
                name: null,
                url: null
            });
        }
    }

    handleFetch (e) {
        e.preventDefault();
        const q = this.state.link.trim();
        if (!q || this.state.loading) return;
        const g = /fonts\.google\.com\/(?:specimen|share\?selection\.family=)\/?([^/?#&:]+)/.exec(q);
        const family = g ? decodeURIComponent(g[1]).replace(/\+/g, ' ') : (/^https?:\/\//.test(q) ? null : q);
        const get = url => fetch(url).then(r => {
            if (!r.ok) throw new Error(family ? `Google Fonts doesn't have "${family}"` : `That link gave a ${r.status}`);
            return r;
        });
        this.setState({loading: true});
        (family ?
            get(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}`)
                .then(r => r.text())
                .then(css => {
                    const m = /\/\* latin \*\/\s*@font-face\s*{[^}]*?url\(([^)]+)\)/.exec(css) || /url\(([^)]+)\)/.exec(css);
                    if (!m) throw new Error(`Google Fonts doesn't have "${family}"`);
                    return get(m[1]);
                }) :
            get(q).catch(err => {
                throw err instanceof TypeError ? new Error("Couldn't download that, the site doesn't let other sites grab its files") : err;
            })
        )
            .then(r => r.blob())
            .then(file => {
                URL.revokeObjectURL(this.state.url);
                const name = family || formatFontName(decodeURIComponent(new URL(q).pathname.split('/').pop()) || 'Font');
                this.setState({
                    file,
                    name,
                    format: family ? 'woff2' : getDataFormat(new URL(q).pathname),
                    url: URL.createObjectURL(file),
                    loading: false
                });
            }, err => {
                askAlert(`${err.message || err}`);
                this.setState({loading: false});
            });
    }

    handleChangeName (name) {
        this.setState({
            name
        });
    }

    handleChangeFallback (fallback) {
        this.setState({
            fallback
        });
    }

    handleFinish () {
        this.setState({
            loading: true
        });

        const fr = new FileReader();
        fr.onload = () => toWoff(new Uint8Array(fr.result)).then(({data, format}) => {
            const storage = this.props.fontManager.runtime.storage;
            const asset = storage.createAsset(storage.AssetType.Font, format, data, null, true);
            this.props.fontManager.addCustomFont(this.state.name, this.state.fallback, asset);
            this.props.onClose();
        }, e => {
            askAlert(`${e.message || e}`);
            this.setState({loading: false});
        });
        fr.onerror = () => {
            askAlert(this.props.intl.formatMessage(messages.error, {
                error: fr.error
            }));

            this.setState({
                loading: false
            });
        };
        fr.readAsArrayBuffer(this.state.file);
    }

    render () {
        return (
            <React.Fragment>
                <p>
                    <FormattedMessage
                        defaultMessage="Select a font file from your computer:"
                        description="Part of font management modal."
                        id="tw.fonts.custom.file"
                    />
                </p>

                <input
                    type="file"
                    onChange={this.handleChangeFile}
                    className={styles.fileInput}
                    accept={FONT_FORMATS.map(ext => `.${ext}`).join(',')}
                    readOnly={this.state.loading}
                />

                <p>Or a Google Fonts name, or a link to a font file:</p>
                <form
                    className={styles.fetchRow}
                    onSubmit={this.handleFetch}
                >
                    <input
                        type="text"
                        className={styles.fontInput}
                        placeholder="Press Start 2P"
                        value={this.state.link}
                        onChange={e => this.setState({link: e.target.value})}
                        readOnly={this.state.loading}
                    />
                    <button
                        type="submit"
                        className={styles.fetchButton}
                        disabled={!this.state.link.trim() || this.state.loading}
                    >{this.state.loading ? 'Getting...' : 'Get'}</button>
                </form>

                {this.state.file && (
                    <React.Fragment>
                        <p>
                            <FormattedMessage
                                defaultMessage="Give the font a name:"
                                description="Part of font management modal."
                                id="tw.fonts.custom.name"
                            />
                        </p>

                        <FontName
                            name={this.state.name}
                            onChange={this.handleChangeName}
                            fontManager={this.props.fontManager}
                        />

                        <LoadTemporaryFont url={this.state.url}>{family => (
                            <FontPlayground family={`${family}, ${this.state.fallback}`} />
                        )}</LoadTemporaryFont>

                        <FontFallback
                            fallback={this.state.fallback}
                            onChange={this.handleChangeFallback}
                        />
                    </React.Fragment>
                )}

                <AddButton
                    onClick={this.handleFinish}
                    disabled={!this.state.file || !this.state.name || this.state.loading}
                />
            </React.Fragment>
        );
    }
}

AddCustomFont.propTypes = {
    intl: intlShape,
    fontManager: PropTypes.shape({
        addCustomFont: PropTypes.func,
        runtime: PropTypes.shape({
            // eslint-disable-next-line react/forbid-prop-types
            storage: PropTypes.any
        })
    }),
    onClose: PropTypes.func.isRequired
};

export default injectIntl(AddCustomFont);
