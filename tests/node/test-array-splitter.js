import {readFile, readdir} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

import test from 'tape-six';
import fc from 'fast-check';
import 'tape-six-fast-check';
import chain from 'stream-chain';
import asyncBlockReader from 'stream-chain/utils/asyncBlockReader.js';
import drain from 'stream-chain/utils/drain.js';
import pipe from 'stream-chain/utils/pipe.js';
import {none} from 'stream-chain/core';

import arraySplitter, {jsonArraySplitter} from '../../src/utils/array-splitter.js';
import {parser} from '../../src/index.js';
import {streamArray} from '../../src/streamers/stream-array.js';

const suite = fileURLToPath(new URL('../data/json-test-suite/test_parsing', import.meta.url));

const collect = async (chunks, ...stages) => {
  const items = [];
  for await (const item of chain([Readable.from(chunks), ...stages])) items.push(item);
  return items;
};

// a string or a Buffer; a Buffer is split inside UTF-8 sequences too
const split = (input, size) => {
  const chunks = [];
  for (let i = 0; i < input.length; i += size) chunks.push(typeof input == 'string' ? input.slice(i, i + size) : input.subarray(i, i + size));
  return chunks;
};

const failure = async (chunks, options) => {
  try {
    await collect(chunks, arraySplitter(options));
  } catch (error) {
    return error;
  }
  return null;
};

const outcome = async chunks => {
  try {
    return JSON.stringify(await collect(chunks, arraySplitter()));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return 'error';
  }
};

const expected = text => {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return 'error';
  }
  return Array.isArray(value) ? JSON.stringify(value.map((value, key) => ({key, value}))) : 'error';
};

test('arraySplitter: items match parser() + streamArray() at every chunk size', async t => {
  const value = [0, -0.5, 1e21, '', 'a,]}"\\', 'é漢😀', null, true, false, [], {}, [[], [1, [2]]], {'k"]': {a: [1, '\\"', {}]}}],
    text = JSON.stringify(value, null, 2),
    reference = await collect([text], parser(), streamArray());
  t.deepEqual(
    reference.map(item => item.value),
    value
  );
  for (const input of [text, Buffer.from(text)]) {
    const wrong = [];
    for (let size = 1; size <= input.length; ++size) {
      const items = await collect(split(input, size), arraySplitter());
      if (JSON.stringify(items) !== JSON.stringify(reference)) wrong.push(size);
    }
    t.deepEqual(wrong, [], typeof input == 'string' ? 'strings' : 'buffers');
  }
});

test('arraySplitter: empty arrays and surrounding whitespace', async t => {
  t.deepEqual(await collect(['[]'], arraySplitter()), []);
  t.deepEqual(await collect([' \t\r\n[ ', '\n ] ', ' \n'], arraySplitter()), []);
  t.deepEqual(await collect([' [ 1 ', ' , 2 ] '], arraySplitter()), [
    {key: 0, value: 1},
    {key: 1, value: 2}
  ]);
});

test('arraySplitter: __proto__ is an own property', async t => {
  const [{value}] = await collect(['[{"__proto__": {"x": 1}}]'], arraySplitter());
  t.ok(Object.hasOwn(value, '__proto__'));
  t.equal(value.x, undefined);
});

test('arraySplitter: malformed input', async t => {
  const cases = ['', '  ', '{}', '1', 'null', ']', '}', ',', '[', '[1', '[1,', '[1,]', '[,]', '[,1]', '[1,,2]', '[1 2]', '[}', '[1}', '[{]}]', '[[}]'];
  cases.push('["a]', '["\n"]', '[1]]', '[1],', '[][]', '[1] 2', '[01]', '[nul]', "['a']", '[\u{a0}1]', '[// c\n1]');
  for (const text of cases) {
    t.equal(expected(text), 'error', `reference rejects ${JSON.stringify(text)}`);
    t.equal(await outcome([text]), 'error', `one chunk: ${JSON.stringify(text)}`);
    t.equal(await outcome(split(text, 1)), 'error', `one unit per chunk: ${JSON.stringify(text)}`);
  }
});

test('arraySplitter: errors name the item and keep the cause', async t => {
  const error = await failure(['[1, {"a": tru}, 3]']);
  t.ok(error instanceof SyntaxError);
  t.ok(error.message.includes('item 1'));
  t.ok(error.cause instanceof SyntaxError);
  t.ok((await failure(['{"a": 1}'])).message.includes('should be an array'));
  t.ok((await failure(['[1,]'])).message.includes('item 1'));
  t.ok((await failure(['[1] 2'])).message.includes('after the array'));
});

test('arraySplitter: maxItemLength bounds the held item', async t => {
  const chunks = ['["', 'x'.repeat(50), 'x'.repeat(50), '"]'];
  t.ok((await failure(chunks, {maxItemLength: 100})) instanceof RangeError);
  t.equal((await collect(chunks, arraySplitter({maxItemLength: 101})))[0].value.length, 100);
  t.equal((await collect(chunks, arraySplitter({maxItemLength: Infinity})))[0].value.length, 100);
  const short = split(JSON.stringify(Array(100).fill('xxxx')), 3);
  t.equal((await collect(short, arraySplitter({maxItemLength: 6}))).length, 100, 'the cap is per item');
});

test('arraySplitter: byte-order mark', async t => {
  const input = Buffer.from('\u{feff}[1]');
  t.deepEqual(await collect([input], arraySplitter()), [{key: 0, value: 1}]);
  t.ok((await failure([input], {ignoreBOM: true})) instanceof SyntaxError);
});

test('arraySplitter: adapters and the raw export', async t => {
  t.equal(arraySplitter.arraySplitter, arraySplitter);

  const items = [];
  for await (const item of Readable.from(['[1,', '2]']).pipe(arraySplitter.asStream())) items.push(item.value);
  t.deepEqual(items, [1, 2]);

  const {readable, writable} = arraySplitter.asWebStream(),
    written = new Blob(['[3, 4]']).stream().pipeTo(writable),
    webItems = [];
  for await (const item of readable) webItems.push(item.value);
  await written;
  t.deepEqual(webItems, [3, 4]);

  const file = join(suite, 'y_array_with_several_null.json'),
    values = [];
  const collectValue = ({value}) => {
    values.push(value);
    return none;
  };
  await drain(pipe(asyncBlockReader(), jsonArraySplitter(), collectValue)(file));
  t.deepEqual(values, JSON.parse(await readFile(file, 'utf8')));
});

test('arraySplitter: JSONTestSuite outcomes match JSON.parse', async t => {
  const names = (await readdir(suite)).filter(name => name.endsWith('.json'));
  t.ok(names.length > 0);
  for (const name of names) {
    const buffer = await readFile(join(suite, name)),
      reference = expected(new TextDecoder().decode(buffer));
    t.equal(await outcome([buffer]), reference, `${name}: one chunk`);
    t.equal(await outcome(split(buffer, 1)), reference, `${name}: one byte per chunk`);
  }
});

test('arraySplitter: mutated and split arrays have the outcome of JSON.parse', async t => {
  const mutation = fc.record({at: fc.nat(1 << 16), remove: fc.nat(2), insert: fc.constantFrom('', ',', '[', ']', '{', '}', '"', '\\', ' ', '1', ':', '\n')});
  await t.prop(
    [fc.array(fc.jsonValue({maxDepth: 3, stringUnit: 'binary'}), {maxLength: 5}), fc.option(mutation), fc.integer({min: 1, max: 40})],
    async (value, change, size) => {
      let text = JSON.stringify(value);
      if (change) {
        const at = change.at % (text.length + 1);
        text = text.slice(0, at) + change.insert + text.slice(at + change.remove);
      }
      const reference = expected(text);
      return (await outcome([text])) === reference && (await outcome(split(text, size))) === reference;
    },
    {numRuns: 1000}
  );
});
