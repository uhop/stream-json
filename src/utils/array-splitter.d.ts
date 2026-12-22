/// <reference types="node" />

import {Duplex, DuplexOptions} from 'node:stream';
import type {
  ArraySplitterOptions as CoreArraySplitterOptions,
  ArraySplitterItem as CoreArraySplitterItem,
  ArraySource as CoreArraySource
} from '../core/utils/array-splitter.js';

/**
 * Streams elements of a top-level JSON array as `{key, value}` objects, straight from text.
 *
 * Node-flavored entry: the returned factory has both `arraySplitter.asStream(options)`
 * (Node Duplex) and `arraySplitter.asWebStream(options)` (Web `{readable, writable}` pair) attached.
 *
 * @param options - Splitter configuration.
 * @returns A composable function for use in a `chain()` pipeline.
 */
declare function arraySplitter<T = unknown>(options?: arraySplitter.ArraySplitterOptions): arraySplitter.ArraySource<T>;

declare namespace arraySplitter {
  /** Options for `arraySplitter`. Extends Node.js `DuplexOptions`. */
  export interface ArraySplitterOptions extends CoreArraySplitterOptions, DuplexOptions {}
  /** An item emitted by `arraySplitter`: `key` is the zero-based array index, `value` the parsed element. */
  export type ArraySplitterItem<T = unknown> = CoreArraySplitterItem<T>;
  /** Stage shape of the splitter: `text` → items. */
  export type ArraySource<T = unknown> = CoreArraySource<T>;
  /** Creates a splitter wrapped as a Node Duplex stream. */
  export function asStream(options?: ArraySplitterOptions): Duplex;
  /** Creates a splitter wrapped as a Web `TransformStream`-shaped pair. */
  export function asWebStream(options?: ArraySplitterOptions): {readable: ReadableStream; writable: WritableStream};
  /** Self-reference for `arraySplitter.arraySplitter === arraySplitter`. */
  export const arraySplitter: typeof import('./array-splitter.js').default;
}

type ArraySplitterOptions = arraySplitter.ArraySplitterOptions;
type ArraySplitterItem<T = unknown> = arraySplitter.ArraySplitterItem<T>;
type ArraySource<T = unknown> = arraySplitter.ArraySource<T>;

export default arraySplitter;
export {arraySplitter};
export {jsonArraySplitter} from '../core/utils/array-splitter.js';
export type {ArraySplitterOptions, ArraySplitterItem, ArraySource};
