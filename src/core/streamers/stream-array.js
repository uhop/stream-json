// @ts-self-types="./stream-array.d.ts"

import {none} from 'stream-chain/core';

import streamBase from './stream-base.js';
const streamArray = options => {
  let key = 0,
    items = null;
  if (typeof options?.reviver == 'function') {
    const {reviver} = options;
    options = {
      ...options,
      // push() removes the finished items, so the assembler sees every item at index 0
      reviver(k, v) {
        return reviver.call(this, this === items ? String(key) : k, v);
      }
    };
  }
  return streamBase({
    level: 1,

    first(chunk) {
      if (chunk.name !== 'startArray') throw new SyntaxError('Top-level object should be an array.');
    },

    push(asm, discard) {
      const current = /** @type {unknown[]} */ (asm.current);
      items = current;
      if (current.length) {
        if (discard) {
          ++key;
          current.pop();
        } else {
          return {key: key++, value: current.pop()};
        }
      }
      return none;
    }
  })(options);
};

streamArray.streamArray = streamArray;

export default streamArray;
export {streamArray};
