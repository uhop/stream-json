import test from 'tape-six';
import chain from 'stream-chain';

import streamObject from '../../src/streamers/stream-object.js';

import {readString} from '../helpers.js';

test.asPromise('parser: stream object', (t, resolve, reject) => {
  const pattern = {
      str: 'bar',
      baz: null,
      t: true,
      f: false,
      zero: 0,
      one: 1,
      obj: {},
      arr: [],
      deepObj: {a: 'b'},
      deepArr: ['c'],
      '': '' // tricky, yet legal
    },
    result = {},
    pipeline = chain([readString(JSON.stringify(pattern)), streamObject.withParser()]);

  pipeline.on('data', data => (result[data.key] = data.value));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(result, pattern);
    resolve();
  });
});

test.asPromise('parser: stream object - fail', (t, resolve, reject) => {
  const stream = streamObject.withParserAsStream();

  stream.on('data', value => t.fail("We shouldn't be here."));
  stream.on('error', err => {
    t.ok(err instanceof SyntaxError);
    resolve();
  });
  stream.on('end', value => {
    t.fail("We shouldn't be here.");
    reject();
  });

  readString(' true ').pipe(stream);
});

test.asPromise('parser: stream object - no streaming', (t, resolve, reject) => {
  const stream = streamObject.withParserAsStream({streamValues: false}),
    pattern = {
      str: 'bar',
      baz: null,
      t: true,
      f: false,
      zero: 0,
      one: 1,
      obj: {},
      arr: [],
      deepObj: {a: 'b'},
      deepArr: ['c'],
      '': '' // tricky, yet legal
    },
    result = {};

  stream.on('data', data => (result[data.key] = data.value));
  stream.on('error', reject);
  stream.on('end', () => {
    t.deepEqual(result, pattern);
    resolve();
  });

  readString(JSON.stringify(pattern)).pipe(stream);
});

test.asPromise('parser: stream object - filter', (t, resolve, reject) => {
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

  const stream = streamObject.withParserAsStream({objectFilter: f}),
    input = {
      a: 0,
      b: 1,
      c: true,
      d: false,
      e: null,
      f: {},
      g: [],
      h: {a: 'reject', b: [[[]]]},
      i: ['c'],
      j: {a: 'accept'},
      k: {a: 'neutral'},
      l: {x: true, a: 'reject'},
      m: {y: null, a: 'accept'},
      n: {z: 1234, a: 'neutral'},
      o: {w: '12', a: 'neutral'}
    },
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

test.asPromise('parser: stream object - filter include undecided', (t, resolve, reject) => {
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

  const stream = streamObject.withParserAsStream({objectFilter: f, includeUndecided: true}),
    input = {
      a: 0,
      b: 1,
      c: true,
      d: false,
      e: null,
      f: {},
      g: [],
      h: {a: 'reject', b: [[[]]]},
      i: ['c'],
      j: {a: 'accept'},
      k: {a: 'neutral'},
      l: {x: true, a: 'reject'},
      m: {y: null, a: 'accept'},
      n: {z: 1234, a: 'neutral'},
      o: {w: '12', a: 'neutral'}
    },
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

test.asPromise('parser: stream object - reviver removes a property with an inherited name', (t, resolve, reject) => {
  const reviver = (_key, value) => (value === 1 ? undefined : value),
    pipeline = chain([readString('{"constructor": 1, "__proto__": 1, "a": 1, "toString": 2}'), streamObject.withParser({reviver})]),
    result = [];

  pipeline.on('data', item => result.push(item));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(result, [
      {key: 'constructor', value: undefined},
      {key: '__proto__', value: undefined},
      {key: 'a', value: undefined},
      {key: 'toString', value: 2}
    ]);
    resolve();
  });
});

test.asPromise('parser: stream object - replacer and reviver', (t, resolve, reject) => {
  const reviver = (k, v) => {
    if (/Date$/.test(k) && typeof v == 'string') return new Date(Date.parse(v));
    return v;
  };

  const source = {
      createdDate: new Date(),
      updatedDate: new Date(),
      user: 'bob',
      life: 42
    },
    json = JSON.stringify(source);

  const stream = streamObject.withParserAsStream({reviver}),
    result = {};

  stream.on('data', object => (result[object.key] = object.value));
  stream.on('error', reject);
  stream.on('end', () => {
    t.deepEqual(result, source);
    resolve();
  });

  readString(json).pipe(stream);
});

test.asPromise('parser: stream object - filter accepts a property by its key', (t, resolve, reject) => {
  const input = {a: 1, b: 2, c: {d: 3}, e: {a: 4}, f: 5},
    pipeline = chain([
      readString(JSON.stringify(input)),
      streamObject.withParser({objectFilter: asm => asm.depth === 1 && (asm.key === 'a' || asm.key === 'c')})
    ]),
    result = [];

  pipeline.on('data', item => result.push(item));
  pipeline.on('error', reject);
  pipeline.on('end', () => {
    t.deepEqual(result, [
      {key: 'a', value: 1},
      {key: 'c', value: {d: 3}}
    ]);
    resolve();
  });
});

const secrets = {a: 1, secret: 2, b: {secret: 3}, c: [4]};
const deepSecrets = {a: 1, secret: {a: {b: 5}, c: [6]}, b: {secret: 3}, c: [4]};
const isSecret = asm => asm.depth === 1 && asm.key === 'secret';
const openItems = [
  {key: 'a', value: 1},
  {key: 'b', value: {secret: 3}},
  {key: 'c', value: [4]}
];

test('parser: stream object - filter rejects a property by its key', async t => {
  for (const input of [secrets, deepSecrets]) {
    for (const options of [{objectFilter: asm => !isSecret(asm)}, {objectFilter: asm => (isSecret(asm) ? false : undefined), includeUndecided: true}]) {
      const result = [];
      for await (const item of chain([readString(JSON.stringify(input)), streamObject.withParser(options)])) result.push(item);
      t.deepEqual(result, openItems);
    }
  }
});
