// Jest on Node < 24.9 cannot require() ES modules, and sanitize-html (CommonJS) requires the
// ESM-only htmlparser2 12. This environment class is loaded by Node itself, outside Jest's
// sandbox, so its require() can load it; tests reach it through native-sanitize-html.cjs.
// The real sanitizer still runs in the tests. Remove both files once Node >= 24.9 is used.
const { TestEnvironment } = require('jest-environment-node');

class NativeSanitizeEnvironment extends TestEnvironment {
  constructor(config, context) {
    super(config, context);
    this.global.__nativeSanitizeHtml = require('sanitize-html');
  }
}

module.exports = NativeSanitizeEnvironment;
