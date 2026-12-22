import {Flushable, Many, none} from 'stream-chain/defs.js';
import type {KeyedValue} from '../streamers/stream-base.js';

/**
 * Streams elements of a top-level JSON array as `{key, value}` objects, straight from text.
 *
 * It finds where each element ends and calls `JSON.parse()` on its text, with no tokens in between.
 * The items are those of `parser()` + `streamArray()`. Use that pair when you need filters,
 * `objectFilter`, JSONC, or an array nested in a document.
 *
 * This is the pure, stream-agnostic factory — no `.asStream` / `.asWebStream` adapters
 * attached. For the Node-flavored entry (with both adapters) import from
 * `stream-json/utils/array-splitter.js`; for the Web-only entry import from
 * `stream-json/web/utils/array-splitter.js`.
 *
 * @param options - Splitter configuration.
 * @returns A composable function for use in a `chain()` pipeline.
 */
declare function arraySplitter<T = unknown>(options?: arraySplitter.ArraySplitterOptions): arraySplitter.ArraySource<T>;

declare namespace arraySplitter {
  /** Options for `arraySplitter`. */
  export interface ArraySplitterOptions {
    /**
     * Maximum length, in UTF-16 code units, of an element's text the splitter holds while it waits
     * for more input. Past it, the splitter throws a `RangeError`; the check runs once per input chunk.
     * Default: `2 ** 28` (256 Mi). Pass `Infinity` to disable the limit.
     */
    maxItemLength?: number;
    /** Keep a byte-order mark (U+FEFF) that starts the input, which is then an error. Default: `false`. */
    ignoreBOM?: boolean;
  }

  /** An item emitted by `arraySplitter`: `key` is the zero-based array index, `value` the parsed element. */
  export type ArraySplitterItem<T = unknown> = KeyedValue<number, T>;

  /** Stage shape of the splitter: `text` → items. */
  export type ArraySource<T = unknown> = Flushable<string, Many<ArraySplitterItem<T>> | typeof none>;

  /** Self-reference for `arraySplitter.arraySplitter === arraySplitter`. */
  export const arraySplitter: typeof import('./array-splitter.js').default;
}

/**
 * The splitter behind `arraySplitter()`, without its `fixUtf8Stream()` front: it consumes strings only,
 * and a leading byte-order mark is an error (`ignoreBOM` has no effect here).
 *
 * @param options - Splitter configuration.
 * @returns A flushable function for use in a `chain()` pipeline.
 */
declare function jsonArraySplitter<T = unknown>(options?: arraySplitter.ArraySplitterOptions): arraySplitter.ArraySource<T>;

type ArraySplitterOptions = arraySplitter.ArraySplitterOptions;
type ArraySplitterItem<T = unknown> = arraySplitter.ArraySplitterItem<T>;
type ArraySource<T = unknown> = arraySplitter.ArraySource<T>;

export default arraySplitter;
export {arraySplitter, jsonArraySplitter};
export type {ArraySplitterOptions, ArraySplitterItem, ArraySource};
