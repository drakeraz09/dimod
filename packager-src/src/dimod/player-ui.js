const askConfirm = message => Promise.resolve(window.confirm(String(message)));
const askAlert = message => Promise.resolve(window.alert(String(message)));
const askPrompt = (message, options = {}) => Promise.resolve(window.prompt(String(message), options.defaultValue || ''));
export {askAlert, askConfirm, askPrompt};
