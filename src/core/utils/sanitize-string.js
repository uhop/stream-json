// @ts-self-types="./sanitize-string.d.ts"

const replaceSymbols = {'\b': '\\b', '\f': '\\f', '\n': '\\n', '\r': '\\r', '\t': '\\t', '"': '\\"', '\\': '\\\\'};
// a lone surrogate is escaped too, as JSON.stringify does: UTF-8 cannot encode one;
// under the u flag a pair is one code point, so \ud800-\udfff matches only a lone half
const escapable = /[\b\f\n\r\t"\\\u0000-\u001F\u007F-\u009F\ud800-\udfff]/gu;

const sanitizeString = value =>
  // most strings need no escape, and search() is cheaper than a replace() that finds none
  value.search(escapable) < 0
    ? value
    : value.replace(escapable, match =>
        Object.hasOwn(replaceSymbols, match) ? replaceSymbols[match] : '\\u' + ('0000' + match.charCodeAt(0).toString(16)).slice(-4)
      );

export default sanitizeString;
export {sanitizeString};
