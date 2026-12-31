import test from 'tape-six';
import chain from 'stream-chain';

import streamArray from '../../src/streamers/stream-array.js';

import {readString} from '../helpers.js';

test.asPromise('parser: stream array', (t, resolve, reject) => {
  const pattern = [0, 1, true, false, null, {}, [], {a: 'b'}, ['c']],
    result = [],
    pipeline = chain([readString(JSON.stringify(pattern)), streamArray.withParser()]);

  pipeline.on('data', object => (result[object.key] = object.value));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(result, pattern);
    resolve();
  });
});

test.asPromise('parser: stream array - fail', (t, resolve, reject) => {
  const stream = streamArray.withParserAsStream();

  stream.on('data', value => t.fail("We shouldn't be here."));
  stream.on('error', e => {
    t.ok(e instanceof SyntaxError);
    resolve();
  });
  stream.on('end', value => {
    t.fail("We shouldn't be here.");
    reject();
  });

  readString(' true ').pipe(stream);
});

test.asPromise('parser: stream - array filter', (t, resolve, reject) => {
  const f = assembler => {
    if (assembler.depth == 2 && assembler.key === null) {
      if (assembler.current instanceof Array) {
        return false; // reject
      }
      switch (assembler.current.a) {
        case 'accept':
          return true; // accept
        case 'reject':
          return false; // reject
      }
    }
    // undecided
  };

  const stream = streamArray.withParserAsStream({objectFilter: f}),
    input = [
      0,
      1,
      true,
      false,
      null,
      {},
      [],
      {a: 'reject', b: [[[]]]},
      ['c'],
      {a: 'accept'},
      {a: 'neutral'},
      {x: true, a: 'reject'},
      {y: null, a: 'accept'},
      {z: 1234, a: 'neutral'},
      {w: '12', a: 'neutral'}
    ],
    result = [];

  stream.on('data', object => result.push(object.value));
  stream.on('error', reject);
  stream.on('end', () => {
    result.forEach(o => {
      if (typeof o == 'object' && o) {
        t.notOk(o instanceof Array);
        t.equal(o.a, 'accept');
      } else {
        t.fail("We shouldn't be here.");
      }
    });
    resolve();
  });

  readString(JSON.stringify(input)).pipe(stream);
});

test.asPromise('parser: stream array - filter keeps the indices after a rejected object', (t, resolve, reject) => {
  const input = [{a: 1, ok: true}, {a: 2, ok: false, b: [{}]}, [], {a: 3, ok: true}, 4, {ok: false}, {ok: true}],
    objectFilter = asm => {
      if (Array.isArray(asm.current)) return asm.depth > 1 ? false : undefined;
      return asm.current.ok;
    },
    pipeline = chain([readString(JSON.stringify(input)), streamArray.withParser({objectFilter})]),
    result = [];

  pipeline.on('data', item => result.push(item));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(
      result,
      [0, 3, 6].map(key => ({key, value: input[key]}))
    );
    resolve();
  });
});

test.asPromise('parser: stream array - filter include undecided', (t, resolve, reject) => {
  const f = assembler => {
    if (assembler.depth == 2 && assembler.key === null) {
      if (assembler.current instanceof Array) {
        return false; // reject
      }
      switch (assembler.current.a) {
        case 'accept':
          return true; // accept
        case 'reject':
          return false; // reject
      }
    }
    // undecided
  };

  const stream = streamArray.withParserAsStream({objectFilter: f, includeUndecided: true}),
    input = [
      0,
      1,
      true,
      false,
      null,
      {},
      [],
      {a: 'reject', b: [[[]]]},
      ['c'],
      {a: 'accept'},
      {a: 'neutral'},
      {x: true, a: 'reject'},
      {y: null, a: 'accept'},
      {z: 1234, a: 'neutral'},
      {w: '12', a: 'neutral'}
    ],
    result = [];

  stream.on('data', object => result.push(object.value));
  stream.on('error', reject);
  stream.on('end', () => {
    result.forEach(o => {
      if (typeof o == 'object' && o) {
        t.notOk(o instanceof Array);
        t.notEqual(o.a, 'reject');
      } else {
        t.ok(o === null || typeof o != 'object');
      }
    });
    resolve();
  });

  readString(JSON.stringify(input)).pipe(stream);
});

test.asPromise('parser: stream array - filter checks the item after an accepted one', (t, resolve, reject) => {
  const pipeline = chain([
      readString('[5, 1, 1, 5, {"a": 1}, 5]'),
      streamArray.withParser({objectFilter: ({depth, current}) => depth === 1 && current[0] === 5})
    ]),
    result = [];

  pipeline.on('data', item => result.push(item.value));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(result, [5, 5, 5]);
    resolve();
  });
});

test.asPromise('parser: stream array - reviver gets the item index', (t, resolve, reject) => {
  const json = '[10, {"a": [1, 2]}, [7, 8], 20]',
    expected = [],
    keys = [],
    values = [];
  const spy = list => (k, v) => {
    list.push(k);
    return v;
  };
  JSON.parse(json, spy(expected));

  const stream = streamArray.withParserAsStream({reviver: spy(keys)});

  stream.on('data', item => values.push(item));
  stream.on('error', reject);
  stream.on('end', () => {
    t.deepEqual(keys, expected);
    t.deepEqual(
      values,
      JSON.parse(json).map((value, key) => ({key, value}))
    );
    resolve();
  });

  readString(json).pipe(stream);
});

test.asPromise('parser: stream array - reviver gets the item index after rejected items', (t, resolve, reject) => {
  const keys = [];
  const stream = streamArray.withParserAsStream({
    objectFilter: asm => asm.current.keep,
    reviver(k, v) {
      if (typeof v == 'object') keys.push(k);
      return v;
    }
  });
  const result = [];

  stream.on('data', item => result.push(item));
  stream.on('error', reject);
  stream.on('end', () => {
    t.deepEqual(result, [{key: 1, value: {keep: true}}]);
    t.deepEqual(keys, ['1', '']);
    resolve();
  });

  readString('[{"keep": false}, {"keep": true}]').pipe(stream);
});

test.asPromise('parser: stream array - replacer and reviver', (t, resolve, reject) => {
  const reviver = (k, v) => {
    if (/Date$/.test(k) && typeof v == 'string') return new Date(Date.parse(v));
    return v;
  };

  const source = [{createdDate: new Date(), updatedDate: new Date(), user: 'bob', life: 42}],
    json = JSON.stringify(source);

  const stream = streamArray.withParserAsStream({reviver}),
    result = [];

  stream.on('data', object => result.push(object.value));
  stream.on('error', reject);
  stream.on('end', () => {
    t.deepEqual(result, source);
    resolve();
  });

  readString(json).pipe(stream);
});
