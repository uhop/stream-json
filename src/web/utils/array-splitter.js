// @ts-self-types="./array-splitter.d.ts"

import {asWebStream} from 'stream-chain/web';

import factory from '../../core/utils/array-splitter.js';

/** @type {any} */ (factory).asWebStream = options => asWebStream(factory(options), {writableObjectMode: true, readableObjectMode: true, ...options});

export default factory;
export {factory as arraySplitter};
export * from '../../core/utils/array-splitter.js';
