// @ts-self-types="./stream-base.d.ts"

import {none} from 'stream-chain/core';

import {assembler} from '../assembler.js';
import valueTokens from '../utils/value-tokens.js';

class Counter {
  constructor(initialDepth) {
    this.depth = initialDepth;
  }
  startObject() {
    ++this.depth;
  }
  endObject() {
    --this.depth;
  }
  startArray() {
    ++this.depth;
  }
  endArray() {
    --this.depth;
  }
}

const streamBase =
  ({push, first, level}) =>
  (options = {}) => {
    const {objectFilter, includeUndecided} = options;
    /** @type {any} */
    let asm = assembler(options);
    let state = first ? 'first' : 'check',
      savedAsm = null;

    if (typeof objectFilter != 'function') {
      // no object filter + no first check
      if (state === 'check')
        return chunk => {
          if (asm[chunk.name]) {
            asm[chunk.name](chunk.value);
            if (asm.depth === level) {
              return push(asm);
            }
          }
          return none;
        };
      // no object filter
      return chunk => {
        switch (state) {
          case 'first':
            // a token of an extension can precede the value, such as a JSONC comment
            if (valueTokens[chunk.name] !== 1) break;
            first(chunk);
            state = 'accept';
          // fall through
          case 'accept':
            if (asm[chunk.name]) {
              asm[chunk.name](chunk.value);
              if (asm.depth === level) {
                return push(asm);
              }
            }
            break;
        }
        return none;
      };
    }

    // object filter + a possible first check
    return chunk => {
      switch (state) {
        case 'first':
          if (valueTokens[chunk.name] !== 1) break;
          first(chunk);
          state = 'check';
        // fall through
        case 'check':
          if (asm[chunk.name]) {
            asm[chunk.name](chunk.value);
            const result = objectFilter(asm);
            if (result) {
              // at the level a decision covers one whole item, except that a key's covers its value
              if (asm.depth !== level || chunk.name === 'keyValue') state = 'accept';
              if (asm.depth === level) return push(asm);
            } else if (result === false) {
              if (asm.depth === level) return push(asm, true);
              state = 'reject';
              savedAsm = asm;
              asm = new Counter(savedAsm.depth);
              savedAsm.dropToLevel(level);
            } else {
              if (asm.depth === level) return push(asm, !includeUndecided);
            }
          }
          break;
        case 'accept':
          if (asm[chunk.name]) {
            asm[chunk.name](chunk.value);
            if (asm.depth === level) {
              state = 'check';
              return push(asm);
            }
          }
          break;
        case 'reject':
          if (asm[chunk.name]) {
            asm[chunk.name](chunk.value);
            if (asm.depth === level) {
              state = 'check';
              asm = savedAsm;
              savedAsm = null;
              // the rejected value was not assembled: streamArray counts the items it finds
              if (Array.isArray(asm.current)) asm.current.push(null);
              return push(asm, true);
            }
          }
          break;
      }
      return none;
    };
  };

export default streamBase;
export {streamBase};
