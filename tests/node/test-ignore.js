import test from 'tape-six';
import chain from 'stream-chain';

import ignore from '../../src/filters/ignore.js';
import {parser} from '../../src/index.js';
import streamArray from '../../src/streamers/stream-array.js';
import stringer from '../../src/stringer.js';

import {readString} from '../helpers.js';

test.asPromise('ignore', (t, resolve, reject) => {
  const input = [{a: {}}, {b: []}, {c: null}, {d: 1}, {e: 'e'}],
    pipeline = chain([readString(JSON.stringify(input)), ignore.withParser({packKeys: true, packValues: false, filter: stack => stack[0] % 2})]),
    expected = [
      'startArray',
      'startObject',
      'startKey',
      'stringChunk',
      'endKey',
      'keyValue',
      'startObject',
      'endObject',
      'endObject',
      'startObject',
      'startKey',
      'stringChunk',
      'endKey',
      'keyValue',
      'nullValue',
      'endObject',
      'startObject',
      'startKey',
      'stringChunk',
      'endKey',
      'keyValue',
      'startString',
      'stringChunk',
      'endString',
      'endObject',
      'endArray'
    ],
    result = [];

  pipeline.on('data', chunk => result.push(chunk.name));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(result, expected);
    resolve();
  });
});

test.asPromise('ignore: no streaming', (t, resolve, reject) => {
  const input = [{a: {}}, {b: []}, {c: null}, {d: 1}, {e: 'e'}],
    pipeline = chain([
      readString(JSON.stringify(input)),
      ignore.withParser({packKeys: true, packValues: false, streamValues: false, filter: stack => stack[0] % 2})
    ]),
    expected = [
      'startArray',
      'startObject',
      'keyValue',
      'startObject',
      'endObject',
      'endObject',
      'startObject',
      'keyValue',
      'nullValue',
      'endObject',
      'startObject',
      'keyValue',
      'startString',
      'stringChunk',
      'endString',
      'endObject',
      'endArray'
    ],
    result = [];

  pipeline.on('data', chunk => result.push(chunk.name));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(result, expected);
    resolve();
  });
});

test.asPromise('ignore: objects', (t, resolve, reject) => {
  const input = [{a: {}}, {b: []}, {c: null}, {d: 1}, {e: 'e'}],
    pipeline = chain([readString(JSON.stringify(input)), ignore.withParser({filter: stack => stack[0] % 2}), streamArray()]),
    expected = [{a: {}}, {c: null}, {e: 'e'}],
    result = [];

  pipeline.on('data', chunk => result.push(chunk.value));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(result, expected);
    resolve();
  });
});

test.asPromise('ignore: objects with a string filter', (t, resolve, reject) => {
  const input = [{a: {}}, {b: []}, {c: null}, {d: 1}, {e: 'e'}],
    pipeline = chain([readString(JSON.stringify(input)), ignore.withParser({filter: '1'}), streamArray()]),
    expected = [{a: {}}, {c: null}, {d: 1}, {e: 'e'}],
    result = [];

  pipeline.on('data', chunk => result.push(chunk.value));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(result, expected);
    resolve();
  });
});

test.asPromise('ignore: objects with a RegExp filter', (t, resolve, reject) => {
  const input = [{a: {}}, {b: []}, {c: null}, {d: 1}, {e: 'e'}],
    pipeline = chain([readString(JSON.stringify(input)), ignore.withParser({filter: /\b[1-5]\.[a-d]\b/}), streamArray()]),
    expected = [{a: {}}, {}, {}, {}, {e: 'e'}],
    result = [];

  pipeline.on('data', chunk => result.push(chunk.value));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(result, expected);
    resolve();
  });
});

test.asPromise('ignore: empty', (t, resolve, reject) => {
  const input = [{a: {}}, {b: []}, {c: null}, {d: 1}, {e: 'e'}],
    pipeline = chain([readString(JSON.stringify(input)), ignore.withParser({filter: stack => stack.length}), streamArray()]),
    expected = [],
    result = [];

  pipeline.on('data', chunk => result.push(chunk.value));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(result, expected);
    resolve();
  });
});

test.asPromise('ignore: flat object property removal (bug175)', (t, resolve, reject) => {
  const input = {StatusCode: 200, StatusMessage: 'Success', Results: 'test'},
    pipeline = chain([readString(JSON.stringify(input)), ignore.withParser({filter: 'Results'}), stringer()]),
    chunks = [];

  pipeline.on('data', chunk => chunks.push(chunk));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    const result = JSON.parse(chunks.join(''));
    t.deepEqual(result, {StatusCode: 200, StatusMessage: 'Success'});
    resolve();
  });
});

test.asPromise('ignore: once', (t, resolve, reject) => {
  const input = [{a: {}}, {b: []}, {c: null}, {d: 1}, {e: 'e'}],
    pipeline = chain([readString(JSON.stringify(input)), ignore.withParser({filter: /\b[1-5]\.[a-d]\b/, once: true}), streamArray()]),
    expected = [{a: {}}, {}, {c: null}, {d: 1}, {e: 'e'}],
    result = [];

  pipeline.on('data', chunk => result.push(chunk.value));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(result, expected);
    resolve();
  });
});

test.asPromise('ignore: default options keep keys for a streamer (#216)', (t, resolve, reject) => {
  const input = [{a: {b: 1}, c: 2, d: 3}],
    result = [],
    pipeline = chain([readString(JSON.stringify(input)), parser(), ignore({filter: '0.c'}), streamArray()]);

  pipeline.on('data', item => result.push(item.value));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(result, [{a: {b: 1}, d: 3}]);
    resolve();
  });
});

const edit = (text, stage) =>
  new Promise((resolve, reject) => {
    const chunks = [],
      pipeline = chain([readString(text), parser(), stage, stringer()]);
    pipeline.on('data', chunk => chunks.push(chunk));
    pipeline.on('error', reject);
    pipeline.on('end', () => resolve(chunks.join('')));
  });

test('ignore: a repeated key is replayed', async t => {
  t.equal(await edit('{"role":"admin","role":"user","meta":{"v":1}}', ignore({filter: 'meta'})), '{"role":"admin","role":"user"}');
  t.equal(await edit('{"a":1,"m":0,"a":2}', ignore({filter: 'm'})), '{"a":1,"a":2}');
  t.equal(await edit('{"a":{"x":1},"a":2,"m":3}', ignore({filter: 'm'})), '{"a":{"x":1},"a":2}');
  t.equal(await edit('{"a":{"x":1},"a":{"x":2,"m":3}}', ignore({filter: 'a.m'})), '{"a":{"x":1},"a":{"x":2}}');
});

test('ignore: once closes the containers before the match', async t => {
  t.equal(await edit('{"user":{"name":"bob"},"secret":"S","isAdmin":true}', ignore({filter: 'secret', once: true})), '{"user":{"name":"bob"},"isAdmin":true}');
  t.equal(
    await edit('{"user":{"name":"bob"},"secret":{"a":1},"isAdmin":true}', ignore({filter: 'secret', once: true})),
    '{"user":{"name":"bob"},"isAdmin":true}'
  );
  t.equal(await edit('{"user":{"name":"bob"},"secret":"S","secret":"T"}', ignore({filter: 'secret', once: true})), '{"user":{"name":"bob"},"secret":"T"}');
  t.equal(await edit('[{"x":1},"S","keep"]', ignore({filter: '1', once: true})), '[{"x":1},"keep"]');
  t.equal(await edit('{"a":{"b":[1]},"secret":2}', ignore({filter: 'secret', once: true})), '{"a":{"b":[1]}}');
});
