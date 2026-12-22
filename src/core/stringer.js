// @ts-self-types="./stringer.d.ts"

import {flushable, none} from 'stream-chain/core';

import {sanitizeString} from './utils/sanitize-string.js';

const noCommaAfter = {startObject: 1, startArray: 1, endKey: 1, keyValue: 1},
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
  if (options) {
    'useValues' in options && (vals.keyValue = vals.stringValue = vals.numberValue = options.useValues);
    'useKeyValues' in options && (vals.keyValue = options.useKeyValues);
    'useStringValues' in options && (vals.stringValue = options.useStringValues);
    'useNumberValues' in options && (vals.numberValue = options.useNumberValues);
    makeArray = options.makeArray;
  }

  let prev = '';
  let depth = 0;
  let skip = null;
  let first = !!makeArray;

  const {keyValue: useKeys, stringValue: useStrings, numberValue: useNumbers} = vals;

  const separator = () => (depth ? (noCommaAfter[prev] !== 1 ? ',' : '') : noSpaceAfter[prev] !== 1 ? ' ' : '');

  const processToken = chunk => {
    const name = chunk.name;
    if (skip) {
      if (name === skip) skip = null;
      return none;
    }
    let result = '';
    switch (name) {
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
      default: {
        const symbol = symbols[name];
        // a token of an extension, such as JSONC's: not JSON
        if (symbol === undefined) return none;
        if (depth) {
          if (noCommaAfter[prev] !== 1) result = ',';
        } else if (noSpaceAfter[prev] !== 1 && noSpaceBefore[name] !== 1) result = ' ';
        result += symbol;
        if (name === 'startObject' || name === 'startArray') ++depth;
        break;
      }
    }
    prev = name;
    return result || none;
  };

  return flushable(chunk => {
    if (chunk === none) {
      if (!makeArray) return none;
      return first ? '[]' : processToken({name: 'endArray'});
    }
    if (first) {
      first = false;
      /** @type {string} */
      const prefix = /** @type {any} */ (processToken({name: 'startArray'}));
      const main = processToken(chunk);
      return main === none ? prefix : prefix + main;
    }
    return processToken(chunk);
  });
};

stringer.stringer = stringer;

export default stringer;
export {stringer};
