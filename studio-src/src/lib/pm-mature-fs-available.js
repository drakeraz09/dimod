/**
 * @fileoverview Module to help determine how much of the file-system APIs can be used.
 * NOTE: This module is meant to help with a few things,
 * 1. Recognize that Chrome on Desktop should support everything
 * 2. Tell if a browser (like Firefox & Safari) is missing File System Access API
 * 3. State if the browser is known to be extremely bad at supporting the file type filters (mobile browsers + Safari on all platforms)
 */
import { isMobile } from './pm-mobile';
import isSafari from './is-safari';

// NOTE: handles point 1 & 2
const hasChromium157FilePickerBug = () => {
    if (!navigator.userAgent.includes('Windows')) return false;
    const m = navigator.userAgent.match(/Chrome\/(\d+)/);
    return !!m && Number(m[1]) >= 157;
};

const hasBrokenFilePickers = () => navigator.userAgent.includes('Android') || hasChromium157FilePickerBug();

const isApiAvailable = () => !!window.showSaveFilePicker && !hasBrokenFilePickers();

// NOTE: handles point 3
const isTypeFilterAvailable = () => !(isMobile() || isSafari());

export {
    hasChromium157FilePickerBug,
    isApiAvailable,
    isTypeFilterAvailable,
};