// @ts-self-types="./stream-object.d.ts"

import {none} from 'stream-chain/core';

import streamBase from './stream-base.js';
const streamObject = options => {
  let key = null;
  return streamBase({
    level: 1,

    first(chunk) {
      if (chunk.name !== 'startObject') throw new SyntaxError('Top-level object should be an object.');
    },

    push(asm, discard) {
      if (key === null) {
        key = asm.key;
        return none;
      }
      if (discard) {
        asm.current = {};
        key = null;
        return none;
      }
      // a reviver can remove the property: never read an inherited one instead
      const result = {key, value: Object.hasOwn(/** @type {object} */ (asm.current), key) ? asm.current[key] : undefined};
      asm.current = {};
      key = null;
      return result;
    }
  })(options);
};

streamObject.streamObject = streamObject;

export default streamObject;
export {streamObject};
