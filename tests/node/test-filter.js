import test from 'tape-six';
import chain from 'stream-chain';

import filter from '../../src/filters/filter.js';
import {parser} from '../../src/index.js';
import {assembler} from '../../src/assembler.js';
import stringer from '../../src/stringer.js';

import {readString} from '../helpers.js';

test.asPromise('filter', (t, resolve, reject) => {
  const input = '{"a": 1, "b": true, "c": ["d"]}',
    pipeline = chain([readString(input), filter.withParser({packValues: false, filter: /^(|a|c)$/})]),
    result = [];

  pipeline.on('data', chunk => result.push(chunk));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(result, [
      {name: 'startObject'},
      {name: 'startKey'},
      {name: 'stringChunk', value: 'a'},
      {name: 'endKey'},
      {name: 'keyValue', value: 'a'},
      {name: 'startNumber'},
      {name: 'numberChunk', value: '1'},
      {name: 'endNumber'},
      {name: 'startKey'},
      {name: 'stringChunk', value: 'c'},
      {name: 'endKey'},
      {name: 'keyValue', value: 'c'},
      {name: 'startArray'},
      {name: 'endArray'},
      {name: 'endObject'}
    ]);
    resolve();
  });
});

test.asPromise('filter: no streaming', (t, resolve, reject) => {
  const input = '{"a": 1, "b": true, "c": ["d"]}',
    pipeline = chain([readString(input), filter.withParser({packValues: false, streamValues: false, filter: /^(a|c)$/})]),
    result = [];

  pipeline.on('data', chunk => result.push(chunk));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(result, [
      {name: 'startObject'},
      {name: 'keyValue', value: 'a'},
      {name: 'startNumber'},
      {name: 'numberChunk', value: '1'},
      {name: 'endNumber'},
      {name: 'keyValue', value: 'c'},
      {name: 'startArray'},
      {name: 'endArray'},
      {name: 'endObject'}
    ]);
    resolve();
  });
});

test.asPromise('filter: deep', (t, resolve, reject) => {
  const data = {a: {b: {c: 1}}, b: {b: {c: 2}}, c: {b: {c: 3}}},
    asm = assembler(),
    pipeline = chain([readString(JSON.stringify(data)), filter.withParser({streamValues: false, filter: /^(?:a|c)\.b\b/}), asm.tapChain]);

  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(asm.current, {a: {b: {c: 1}}, c: {b: {c: 3}}});
    resolve();
  });

  pipeline.resume();
});

test.asPromise('filter: array', (t, resolve, reject) => {
  const data = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    asm = assembler(),
    pipeline = chain([
      readString(JSON.stringify(data)),
      filter.withParser({
        filter: stack => stack.length == 1 && typeof stack[0] == 'number' && stack[0] % 2
      }),
      asm.tapChain
    ]);

  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(asm.current, [2, 4, 6, 8, 10]);
    resolve();
  });

  pipeline.resume();
});

test.asPromise('filter: array with skipped values', (t, resolve, reject) => {
  const data = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    asm = assembler(),
    pipeline = chain([
      readString(JSON.stringify(data)),
      filter.withParser({
        filter: stack => stack.length == 1 && typeof stack[0] == 'number' && stack[0] % 2,
        skippedArrayValue: [{name: 'nullValue', value: null}]
      }),
      asm.tapChain
    ]);

  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(asm.current, [null, 2, null, 4, null, 6, null, 8, null, 10]);
    resolve();
  });

  pipeline.resume();
});

test.asPromise('filter: accept objects', (t, resolve, reject) => {
  const data = {a: 1, b: true, c: ['d']},
    asm = assembler(),
    pipeline = chain([readString(JSON.stringify(data)), filter.withParser({acceptObjects: true, filter: /^(a|c)$/}), asm.tapChain]);

  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(asm.current, {a: 1, c: ['d']});
    resolve();
  });

  pipeline.resume();
});

test.asPromise('filter: accept objects closes each accepted container once', (t, resolve, reject) => {
  const data = {total: 3, meta: {page: 1}, data: [{id: 1}, {id: 2}], cursor: 'x'},
    pipeline = chain([readString(JSON.stringify(data)), filter.withParser({acceptObjects: true, filter: /^(meta|data)$/}), stringer()]),
    output = [];

  pipeline.on('data', chunk => output.push(chunk));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.equal(output.join(''), '{"meta":{"page":1},"data":[{"id":1},{"id":2}]}');
    resolve();
  });
});

test.asPromise('filter: accept objects as array elements', (t, resolve, reject) => {
  const data = [{a: 1}, 2, {b: [3]}],
    pipeline = chain([
      readString(JSON.stringify(data)),
      filter.withParser({acceptObjects: true, filter: stack => stack.length == 1 && stack[0] !== 1}),
      stringer()
    ]),
    output = [];

  pipeline.on('data', chunk => output.push(chunk));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.equal(output.join(''), '[{"a":1},{"b":[3]}]');
    resolve();
  });
});

test.asPromise('filter: bug46', (t, resolve, reject) => {
  const data = [
      {data: {a: 1, b: 2}, x: 1},
      {data: {a: 3, b: 4}, y: 2}
    ],
    asm = assembler(),
    pipeline = chain([readString(JSON.stringify(data)), filter.withParser({filter: /data/}), asm.tapChain]);

  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(asm.current, [{data: {a: 1, b: 2}}, {data: {a: 3, b: 4}}]);
    resolve();
  });

  pipeline.resume();
});

test.asPromise('filter: default options keep keys for a streamer (#216)', (t, resolve, reject) => {
  const data = [{a: {b: 1}, c: 2}],
    asm = assembler(),
    pipeline = chain([readString(JSON.stringify(data)), parser(), filter({filter: () => true}), asm.tapChain]);

  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(asm.current, data);
    resolve();
  });

  pipeline.resume();
});

test.asPromise('filter: replayed keys mirror upstream streaming (#216)', (t, resolve, reject) => {
  const names = [],
    pipeline = chain([readString('{"a": {"b": 1}}'), parser({streamKeys: false}), filter({filter: 'a.b'})]);

  pipeline.on('data', token => names.push(token.name));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.ok(names.includes('keyValue'), 'replayed keys are packed');
    t.notOk(names.includes('startKey'), 'no streamed keys when upstream sent none');
    resolve();
  });
});

test.asPromise('filter: packKeys: false is ignored, keys stay packed (#216)', (t, resolve, reject) => {
  const data = [{a: {b: 1}, c: 2}],
    asm = assembler(),
    pipeline = chain([readString(JSON.stringify(data)), parser(), filter({filter: () => true, packKeys: false}), asm.tapChain]);

  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(asm.current, data);
    resolve();
  });

  pipeline.resume();
});

const edit = (text, stage) =>
  new Promise((resolve, reject) => {
    const chunks = [],
      pipeline = chain([readString(text), parser(), stage, stringer()]);
    pipeline.on('data', chunk => chunks.push(chunk));
    pipeline.on('error', reject);
    pipeline.on('end', () => resolve(chunks.join('')));
  });

test('filter: a repeated key is replayed', async t => {
  t.equal(await edit('{"role":"admin","role":"user"}', filter({filter: () => true})), '{"role":"admin","role":"user"}');
  t.equal(await edit('{"a":{"x":1},"a":{"x":2}}', filter({filter: 'a.x'})), '{"a":{"x":1},"a":{"x":2}}');
  t.equal(await edit('{"a":[1],"a":[2]}', filter({filter: 'a.0'})), '{"a":[1],"a":[2]}');
  t.equal(await edit('{"a":{"x":1},"a":{"x":2}}', filter({filter: 'a', acceptObjects: true})), '{"a":{"x":1},"a":{"x":2}}');
});
