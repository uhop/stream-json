// Mirror of tests/node/test-array-splitter.js. See tests/web/test-stringer.js for the
// substrate-mirroring conventions.

import test from 'tape-six';
import {chain} from 'stream-chain/web';

import arraySplitter, {jsonArraySplitter} from '../../src/web/utils/array-splitter.js';

import {readWebString} from '../web-helpers.js';

const collect = async pipeline => {
  const items = [],
    reader = pipeline.readable.getReader();
  for (;;) {
    const {done, value} = await reader.read();
    if (done) return items;
    items.push(value);
  }
};

test('arraySplitter (web): items', async t => {
  const text = '[{"a": [1, "]"]}, "é😀", null]',
    expected = [
      {key: 0, value: {a: [1, ']']}},
      {key: 1, value: 'é😀'},
      {key: 2, value: null}
    ];
  t.deepEqual(await collect(chain([readWebString(text), arraySplitter()])), expected);
  t.deepEqual(await collect(chain([readWebString(text), jsonArraySplitter()])), expected);
});

test('arraySplitter (web): asWebStream', async t => {
  const pair = arraySplitter.asWebStream(),
    written = readWebString('[1, 2]').pipeTo(pair.writable);
  t.deepEqual(
    (await collect(pair)).map(item => item.value),
    [1, 2]
  );
  await written;
});

test('arraySplitter (web): malformed input', async t => {
  let error = null;
  try {
    await collect(chain([readWebString('[1,]'), arraySplitter()]));
  } catch (e) {
    error = e;
  }
  t.ok(error instanceof SyntaxError);
});
