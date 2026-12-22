'use strict';

import {Readable, Writable} from 'node:stream';

import {chunksOf} from './web-helpers.js';

export {Counter, chunksOf, drain, everySplit, readWebString, watchEnd, webStreamToArray, writeAndCollect} from './web-helpers.js';
export {default as default} from './web-helpers.js';

export const readString = (input, quant, options) =>
  new Readable({
    objectMode: true,
    ...options,
    read() {
      const parts = Array.isArray(input) ? input : quant ? chunksOf(input, quant) : [input];
      for (const part of parts) this.push(part, 'utf8');
      this.push(null);
    }
  });

export const streamToArray = array =>
  new Writable({
    objectMode: true,
    write(chunk, _, callback) {
      array.push(chunk);
      callback(null);
    }
  });

export const writeToArray = array =>
  new Writable({
    write(chunk, _, callback) {
      if (typeof chunk == 'string') {
        array.push(chunk);
      } else {
        array.push(chunk.toString('utf8'));
      }
      callback(null);
    }
  });
