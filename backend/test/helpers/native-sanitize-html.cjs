// See node-environment.cjs: sanitize-html loaded by Node outside Jest's sandbox
module.exports = globalThis.__nativeSanitizeHtml;
