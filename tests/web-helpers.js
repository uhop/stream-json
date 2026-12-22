'use strict';

// Pure + Web-Streams test helpers. Importing this file must not pull `node:*`
// — these helpers back the browser-safe `tests/web/` test set.

// Slice a string by UTF-16 unit or a `Uint8Array` by byte.
export const chunksOf = (input, size) => Array.from({length: Math.ceil(input.length / size)}, (_, i) => input.slice(i * size, (i + 1) * size));

// Every chunk size from 1 to the whole input, over the text and over its UTF-8
// bytes, so some chunk ends at every offset, inside a character too.
export const everySplit = function* (text) {
  for (const [unit, input] of [
    ['unit', text],
    ['byte', new TextEncoder().encode(text)]
  ]) {
    for (let size = 1; size <= input.length; ++size) yield [`${size}-${unit} chunks`, chunksOf(input, size)];
  }
};

// Wrap a string, or an array of ready chunks, as a Web `ReadableStream`: the
// mirror of `readString` from `tests/helpers.js`. `quant` is a chunk size.
//
// Usage: `chain([readWebString(input), parser(), stringer()])` is the Web
// equivalent of `chain([readString(input), parser(), stringer()])` on Node.
export const readWebString = (input, quant) => {
  const parts = Array.isArray(input) ? input : quant ? chunksOf(input, quant) : [input];
  let i = 0;
  return new ReadableStream({
    pull(controller) {
      if (i < parts.length) controller.enqueue(parts[i++]);
      else controller.close();
    }
  });
};

// For a consumer that gives nothing to await, such as `connectTo()` or `emit()`:
// `ended` settles once the consumer has taken every chunk and asks for more.
export const watchEnd = source => {
  const reader = source.getReader(),
    {promise: ended, resolve, reject} = Promise.withResolvers();
  const readable = new ReadableStream(
    {
      async pull(controller) {
        try {
          const {done, value} = await reader.read();
          if (!done) return controller.enqueue(value);
          controller.close();
          resolve();
        } catch (error) {
          controller.error(error);
          reject(error);
        }
      }
    },
    // no read-ahead: a pull means that the consumer is done with the last chunk
    {highWaterMark: 0}
  );
  return {readable, ended};
};

// Drain any async-iterable token / chunk source to an array. Substrate-agnostic:
// works on a Node `Duplex` (iterable via `[Symbol.asyncIterator]` since Node 10)
// AND on a `stream-chain/web` chain output (which exposes `.readable` —
// the helper detects which shape it received).
//
// Replaces the Node `.on('data')` + `.on('end')` pattern AND the manual
// `getReader().read()` loop on Web with a single `await drain(pipeline)` call
// usable on either substrate.
export const drain = async source => {
  const readable = source[Symbol.asyncIterator] ? source : source.readable;
  const out = [];
  for await (const chunk of readable) out.push(chunk);
  return out;
};

export const webStreamToArray = array =>
  new WritableStream({
    write(chunk) {
      array.push(chunk);
    }
  });

// Feed values into a TransformStream's writable, close it, drain the readable,
// return the collected output. Mirrors the Node-side `stream.write(...); stream.end()`
// + `stream.on('data', …)` pattern in a substrate-agnostic shape.
export const writeAndCollect = async (transform, values) => {
  const writer = transform.writable.getWriter();
  const reader = transform.readable.getReader();
  const out = [];
  const readP = (async () => {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      out.push(value);
    }
  })();
  const writeP = (async () => {
    for (const v of values) await writer.write(v);
    await writer.close();
  })();
  await Promise.all([writeP, readP]);
  return out;
};

// Build a web chain from a list of TransformStream pairs (each `{readable, writable}`),
// feed it the given inputs (an iterable), and collect outputs. Mirrors the Node-side
// `chain([readString(input), ...stages])` + `on('data')` drain shape, but routes
// through `pipeThrough` to keep the dependency on `stream-chain/web` out of helpers.
export const runWebChain = async (transforms, inputs) => {
  if (!transforms.length) throw new Error('runWebChain: need at least one transform');
  const head = transforms[0];
  const tailReadable = transforms.slice(1).reduce((readable, t) => readable.pipeThrough(t), head.readable);
  const writer = head.writable.getWriter();
  const reader = tailReadable.getReader();
  const out = [];
  const readP = (async () => {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      out.push(value);
    }
  })();
  const writeP = (async () => {
    for (const v of inputs) await writer.write(v);
    await writer.close();
  })();
  await Promise.all([writeP, readP]);
  return out;
};

// Pure JS object-walker used by emitter / main tests. No streams involved,
// browser-safe by construction.
export class Counter {
  constructor() {
    this.objects = this.keys = this.arrays = this.nulls = this.trues = this.falses = this.numbers = this.strings = 0;
  }
  static walk(o, counter) {
    switch (typeof o) {
      case 'string':
        ++counter.strings;
        return;
      case 'number':
        ++counter.numbers;
        return;
      case 'boolean':
        if (o) {
          ++counter.trues;
        } else {
          ++counter.falses;
        }
        return;
    }
    if (o === null) {
      ++counter.nulls;
      return;
    }
    if (o instanceof Array) {
      ++counter.arrays;
      o.forEach(function (o) {
        Counter.walk(o, counter);
      });
      return;
    }
    ++counter.objects;
    for (let key in o) {
      if (o.hasOwnProperty(key)) {
        ++counter.keys;
        Counter.walk(o[key], counter);
      }
    }
  }
}

export default Counter;
