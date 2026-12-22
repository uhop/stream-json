// @ts-self-types="./array-splitter.d.ts"

import {flushable, gen, many, none} from 'stream-chain/core';
import fixUtf8Stream from 'stream-chain/utils/fixUtf8Stream.js';

import DEFAULT_MAX_PACKED_LENGTH from './max-packed-length.js';

const ASCII_TAB = 0x09,
  ASCII_LF = 0x0a,
  ASCII_CR = 0x0d,
  ASCII_SPACE = 0x20,
  ASCII_QUOTE = 0x22,
  ASCII_COMMA = 0x2c,
  ASCII_OPEN_BRACKET = 0x5b,
  ASCII_BACKSLASH = 0x5c,
  ASCII_CLOSE_BRACKET = 0x5d,
  ASCII_OPEN_BRACE = 0x7b,
  ASCII_CLOSE_BRACE = 0x7d;

// JSON.parse() validates each item, so the scan checks only the text around the items
const jsonArraySplitter = options => {
  const maxItemLength = options?.maxItemLength ?? DEFAULT_MAX_PACKED_LENGTH;

  let key = 0,
    depth = 0,
    opened = false,
    inItem = false,
    inString = false,
    escaped = false,
    held = '';

  const parseItem = text => {
    let value;
    try {
      value = JSON.parse(text);
    } catch (error) {
      throw new SyntaxError(`arraySplitter: cannot parse the array item ${key}`, {cause: error});
    }
    return {key: key++, value};
  };

  const unexpected = code => {
    const symbol = JSON.stringify(String.fromCharCode(code));
    if (!opened) return new SyntaxError(`arraySplitter: the input should be an array, but it starts with ${symbol}`);
    return new SyntaxError(`arraySplitter: unexpected ${symbol} ${depth ? `at the array item ${key}` : 'after the array'}`);
  };

  return flushable(chunk => {
    if (chunk === none) {
      if (!opened) throw new SyntaxError('arraySplitter: the input should be an array, but it is empty');
      if (depth) throw new SyntaxError(`arraySplitter: the input ended before the array was closed, at the array item ${key}`);
      return none;
    }

    const items = [];
    let start = 0;

    for (let i = 0; i < chunk.length; ++i) {
      const code = chunk.charCodeAt(i);
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (code === ASCII_BACKSLASH) {
          escaped = true;
        } else if (code === ASCII_QUOTE) {
          inString = false;
        }
        continue;
      }
      switch (code) {
        case ASCII_SPACE:
        case ASCII_TAB:
        case ASCII_LF:
        case ASCII_CR:
          continue;
        case ASCII_COMMA:
          if (depth > 1) continue;
          if (!inItem) throw unexpected(code);
          items.push(parseItem(held + chunk.slice(start, i)));
          held = '';
          inItem = false;
          continue;
        case ASCII_CLOSE_BRACE:
        case ASCII_CLOSE_BRACKET:
          if (depth > 1) {
            --depth;
            continue;
          }
          if (!depth || code === ASCII_CLOSE_BRACE || (key && !inItem)) throw unexpected(code);
          if (inItem) {
            items.push(parseItem(held + chunk.slice(start, i)));
            held = '';
            inItem = false;
          }
          depth = 0;
          continue;
      }
      if (!depth) {
        if (opened || code !== ASCII_OPEN_BRACKET) throw unexpected(code);
        opened = true;
        depth = 1;
        continue;
      }
      if (!inItem) {
        inItem = true;
        start = i;
      }
      if (code === ASCII_QUOTE) {
        inString = true;
      } else if (code === ASCII_OPEN_BRACE || code === ASCII_OPEN_BRACKET) {
        ++depth;
      }
    }

    if (inItem) {
      held += chunk.slice(start);
      // once per chunk: it bounds what is held between chunks and stays off the hot path
      if (held.length > maxItemLength) throw new RangeError(`arraySplitter: the array item ${key} exceeds maxItemLength (${maxItemLength})`);
    }
    return items.length ? many(items) : none;
  });
};

const arraySplitter = options => gen(fixUtf8Stream(options), jsonArraySplitter(options));

arraySplitter.arraySplitter = arraySplitter;

export default arraySplitter;
export {arraySplitter, jsonArraySplitter};
