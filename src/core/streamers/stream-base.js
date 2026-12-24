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
    let end = level; // the depth where the last decision stops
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
            const result = objectFilter(asm),
              depth = asm.depth;
            // a decision covers a whole item, or a key's whole value; one between items is ignored
            if (result) {
              if (depth > level || chunk.name === 'keyValue') {
                state = 'accept';
                end = depth < level ? depth : level;
              }
              if (depth === level) return push(asm);
            } else if (result === false) {
              if (depth > level) {
                state = 'reject';
                end = level;
                savedAsm = asm;
                asm = new Counter(depth);
                savedAsm.dropToLevel(level);
              } else if (chunk.name === 'keyValue') {
                state = 'rejectValue';
                end = depth;
                if (depth === level) return push(asm);
              } else {
                if (depth === level) return push(asm, true);
              }
            } else {
              if (depth === level) return push(asm, !includeUndecided);
            }
          }
          break;
        case 'accept':
          if (asm[chunk.name]) {
            asm[chunk.name](chunk.value);
            const depth = asm.depth;
            if (depth > level) break; // inside an item
            if (depth === end) state = 'check';
            if (depth === level) return push(asm);
          }
          break;
        case 'rejectValue': // the value of a rejected key
          if (asm[chunk.name]) {
            if (chunk.name === 'startObject' || chunk.name === 'startArray') {
              state = 'reject';
              savedAsm = asm;
              asm = new Counter(level + 1);
              break;
            }
            state = 'check';
            if (end === level) return push(asm, true);
          }
          break;
        case 'reject':
          if (asm[chunk.name]) {
            asm[chunk.name](chunk.value);
            if (asm.depth === level) {
              state = 'check';
              asm = savedAsm;
              savedAsm = null;
              if (end < level) break;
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
