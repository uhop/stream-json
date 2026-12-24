// @ts-self-types="./stringer.d.ts"

import {flushable, none} from 'stream-chain/core';

import {sanitizeString} from '../utils/sanitize-string.js';

const noCommaAfter = {startObject: 1, startArray: 1, endKey: 1, keyValue: 1, comma: 1},
  noSpaceAfter = {endObject: 1, endArray: 1, '': 1},
  noSpaceBefore = {startObject: 1, startArray: 1},
  values = {startKey: 'keyValue', startString: 'stringValue', startNumber: 'numberValue'},
  stopNames = {startKey: 'endKey', startString: 'endString', startNumber: 'endNumber'},
  symbols = {
    startObject: '{',
    startArray: '[',
    startKey: '"',
    startString: '"',
    startNumber: '',
    nullValue: 'null',
    trueValue: 'true',
    falseValue: 'false'
  };

const stringer = options => {
  const vals = {};
  let makeArray = false;
  let useCommas = false;
  if (options) {
    'useValues' in options && (vals.keyValue = vals.stringValue = vals.numberValue = options.useValues);
    'useKeyValues' in options && (vals.keyValue = options.useKeyValues);
    'useStringValues' in options && (vals.stringValue = options.useStringValues);
    'useNumberValues' in options && (vals.numberValue = options.useNumberValues);
    'useCommentValues' in options && (vals.commentValue = options.useCommentValues);
    makeArray = options.makeArray;
    'useCommas' in options && (useCommas = options.useCommas);
  }

  let prev = '';
  let depth = 0;
  let skip = null;
  let first = !!makeArray;
  // a line comment that ended without its EOL: only the last one can, at the end of the input
  let isComment = false,
    openLine = false;

  const trackComment = text => {
    if (!isComment) {
      isComment = true;
      openLine = text.startsWith('//');
    }
    if (openLine && /[\r\n]$/.test(text)) openLine = false;
    return text;
  };

  const {keyValue: useKeys, stringValue: useStrings, numberValue: useNumbers, commentValue: useComments} = vals;

  const separator = () => (depth ? (noCommaAfter[prev] !== 1 ? ',' : '') : noSpaceAfter[prev] !== 1 ? ' ' : '');

  const processToken = chunk => {
    const name = chunk.name;
    if (skip) {
      if (name === skip) skip = null;
      return none;
    }
    let result = '';
    switch (name) {
      case 'whitespace':
        // it separates top-level values already
        if (!depth) prev = '';
        return chunk.value;
      case 'commentChunk':
        return useComments ? none : trackComment(chunk.value);
      case 'commentValue':
        if (!useComments) return none;
        isComment = false;
        return trackComment(chunk.value);
      case 'startComment':
        isComment = false;
        return none;
      case 'endComment':
        return none;
      case 'comma':
        // With useCommas, render the streamed comma and mark prev='comma' so the
        // auto-insert below is suppressed for the next value/key (`comma` is in
        // noCommaAfter). If a comma token is missing — dropped by an upstream
        // transform — prev is the previous value instead, so auto-insert still
        // fires and the output stays valid (correct, if not byte-faithful).
        // Without useCommas, drop stray comma tokens; auto-insert handles separators.
        if (!useCommas) return none;
        result = ',';
        break;
      case 'stringChunk':
        result = sanitizeString(chunk.value);
        break;
      case 'numberChunk':
        result += chunk.value;
        break;
      case 'endKey':
        result = '":';
        break;
      case 'endString':
        result = '"';
        break;
      case 'endNumber':
        break;
      case 'endObject':
        --depth;
        result = '}';
        break;
      case 'endArray':
        --depth;
        result = ']';
        break;
      case 'keyValue':
        if (useKeys) result = separator() + '"' + sanitizeString(chunk.value) + '":';
        break;
      case 'stringValue':
        if (useStrings) result = separator() + '"' + sanitizeString(chunk.value) + '"';
        break;
      case 'numberValue':
        if (useNumbers) result = separator() + chunk.value;
        break;
      case 'startKey':
      case 'startString':
      case 'startNumber':
        if (vals[values[name]]) {
          skip = stopNames[name];
          return none;
        }
      // intentional fall down
      default:
        if (depth) {
          if (noCommaAfter[prev] !== 1) result = ',';
        } else if (noSpaceAfter[prev] !== 1 && noSpaceBefore[name] !== 1) result = ' ';
        result += symbols[name];
        if (name === 'startObject' || name === 'startArray') ++depth;
        break;
    }
    prev = name;
    return result || none;
  };

  return flushable(chunk => {
    if (chunk === none) {
      if (!makeArray) return none;
      return first ? '[]' : (openLine ? '\n' : '') + processToken({name: 'endArray'});
    }
    if (first) {
      first = false;
      const prefix = processToken({name: 'startArray'});
      const main = processToken(chunk);
      return main === none ? prefix : prefix + main;
    }
    return processToken(chunk);
  });
};

stringer.stringer = stringer;

export default stringer;
export {stringer, stringer as jsoncStringer};
