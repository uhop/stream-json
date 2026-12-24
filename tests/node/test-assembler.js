import fs from 'node:fs';
import zlib from 'node:zlib';

import test from 'tape-six';
import chain from 'stream-chain';
import {getManyValues} from 'stream-chain/core';

import parserStream, {parser} from '../../src/index.js';
import {jsonParser} from '../../src/parser.js';
import Assembler, {assembler} from '../../src/assembler.js';
import {flexAssembler} from '../../src/utils/flex-assembler.js';

import {readString} from '../helpers.js';

test.asPromise('assembler: general', (t, resolve, reject) => {
  let object = null;
  const parser = parserStream(),
    asm = Assembler.connectTo(parser);

  parser.on('end', () => {
    t.deepEqual(asm.current, object);
    resolve();
  });

  const fileName = new URL('../data/sample.json.gz', import.meta.url);

  fs.readFile(fileName, (err, data) => {
    if (err) return reject(err);
    zlib.gunzip(data, (err, data) => {
      if (err) return reject(err);

      object = JSON.parse(data.toString());

      fs.createReadStream(fileName).pipe(zlib.createGunzip()).pipe(parser);
    });
  });
});

test.asPromise('assembler: no streaming', (t, resolve, reject) => {
  let object = null;
  const parser = parserStream({streamValues: false}),
    asm = Assembler.connectTo(parser);

  parser.on('end', () => {
    t.deepEqual(asm.current, object);
    resolve();
  });

  const fileName = new URL('../data/sample.json.gz', import.meta.url);

  fs.readFile(fileName, (err, data) => {
    if (err) return reject(err);

    zlib.gunzip(data, (err, data) => {
      if (err) return reject(err);

      object = JSON.parse(data.toString());

      fs.createReadStream(fileName).pipe(zlib.createGunzip()).pipe(parser);
    });
  });
});

test.asPromise('assembler: json stream primitives', (t, resolve, reject) => {
  const parser = parserStream({jsonStreaming: true}),
    pattern = [1, 2, 'zzz', 'z\'z"z', null, true, false, 1, [], null, {}, true, {a: 'b'}],
    result = [],
    asm = Assembler.connectTo(parser, {onDone: asm => result.push(asm.current)});
  parser.on('end', () => {
    t.deepEqual(result, pattern);
    resolve();
  });
  parser.on('error', reject);

  readString(pattern.map(value => JSON.stringify(value)).join(' ')).pipe(parser);
});

test.asPromise('assembler: reviver', (t, resolve, reject) => {
  const reviver = (k, v) => {
    if (k === 'b' || k === '1') return;
    return v;
  };

  const source = [
      {a: 1, b: 2, c: 3},
      {a: 1, b: 2, c: 3},
      {a: 1, b: 2, c: 3}
    ],
    json = JSON.stringify(source),
    shouldBe = JSON.parse(json, reviver);

  const parser = parserStream({streamValues: false}),
    asm = Assembler.connectTo(parser, {reviver});

  parser.on('end', () => {
    t.deepEqual(asm.current, shouldBe);
    resolve();
  });
  parser.on('error', reject);

  readString(json).pipe(parser);
});

test.asPromise('assembler: no streaming with reviver', (t, resolve, reject) => {
  const reviver = (k, v) => {
    if (k.charAt(0) === '@' || /^data/.test(k)) return;
    return v;
  };

  let object = null;
  const parser = parserStream({streamValues: false}),
    asm = Assembler.connectTo(parser, {reviver});

  parser.on('end', () => {
    t.deepEqual(asm.current, object);
    resolve();
  });

  const fileName = new URL('../data/sample.json.gz', import.meta.url);

  fs.readFile(fileName, (err, data) => {
    if (err) return reject(err);

    zlib.gunzip(data, (err, data) => {
      if (err) return reject(err);

      object = JSON.parse(data.toString(), reviver);

      fs.createReadStream(fileName).pipe(zlib.createGunzip()).pipe(parser);
    });
  });
});

test.asPromise('assembler: reviver this binding', (t, resolve, reject) => {
  const calls = [];
  const reviver = function (k, v) {
    calls.push({key: k, self: this, value: v});
    return v;
  };

  const json = '{"a": 1, "b": [2, 3]}';

  const p = parserStream({streamValues: false}),
    asm = Assembler.connectTo(p, {reviver});

  p.on('end', () => {
    const propA = calls.find(c => c.key === 'a');
    t.ok(propA.self === asm.current, 'this for object property is the containing object');

    const elem0 = calls.find(c => c.key === '0');
    t.ok(Array.isArray(elem0.self), 'this for array element is the array');

    const rootCall = calls.find(c => c.key === '');
    t.ok(rootCall, 'root call with key "" is made for objects');
    t.ok('' in rootCall.self, 'root this has empty-string key');
    t.deepEqual(rootCall.value, asm.current, 'root call value is the assembled object');

    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('assembler: reviver root call for array', (t, resolve, reject) => {
  const calls = [];
  const reviver = function (k, v) {
    calls.push({key: k, self: this, value: v});
    return v;
  };

  const json = '[1, 2, 3]';

  const p = parserStream({streamValues: false}),
    asm = Assembler.connectTo(p, {reviver});

  p.on('end', () => {
    const rootCall = calls.find(c => c.key === '');
    t.ok(rootCall, 'root call with key "" is made for arrays');
    t.ok(Array.isArray(rootCall.value), 'root call value is the assembled array');
    t.deepEqual(rootCall.value, [1, 2, 3]);

    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('assembler: reviver root call can transform value', (t, resolve, reject) => {
  const reviver = function (k, v) {
    if (k === '') return {wrapped: v};
    return v;
  };

  const json = '[1, 2, 3]';

  const p = parserStream({streamValues: false}),
    asm = Assembler.connectTo(p, {reviver});

  p.on('end', () => {
    t.deepEqual(asm.current, {wrapped: [1, 2, 3]});
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('assembler: reviver this binding for root primitive', (t, resolve, reject) => {
  let rootThis = null;
  const reviver = function (k, v) {
    rootThis = this;
    return v;
  };

  const json = '42';

  const p = parserStream({streamValues: false, jsonStreaming: true}),
    asm = Assembler.connectTo(p, {
      reviver,
      onDone: () => {
        t.equal(asm.current, 42);
        t.ok('' in rootThis, 'root this has empty-string key');
        t.equal(rootThis[''], 42, 'root this[""] is the value');
        resolve();
      }
    });
  p.on('error', reject);

  readString(json).pipe(p);
});

test('assembler: reviver removes a repeated key, like JSON.parse', t => {
  const reviver = (_key, value) => (value === 2 ? undefined : value);
  for (const json of ['{"a": 1, "a": 2}', '{"a": 2, "a": 1}', '{"a": {"b": 1, "b": 2}, "c": 3}', '{"__proto__": 1, "__proto__": 2}']) {
    for (const make of [assembler, flexAssembler]) {
      const asm = make({reviver}),
        tokens = jsonParser({streamValues: false})(json);
      for (const token of getManyValues(tokens)) asm.consume(token);
      t.deepEqual(asm.current, JSON.parse(json, reviver), json);
      t.deepEqual(Object.keys(asm.current), Object.keys(JSON.parse(json, reviver)), json);
    }
  }
});

test.asPromise('assembler: numberAsString', (t, resolve, reject) => {
  const source = [
      {a: 1, b: 2, c: 3},
      {a: 1, b: 2, c: 3},
      {a: 1, b: 2, c: 3}
    ],
    json = JSON.stringify(source),
    shouldBe = [
      {a: '1', b: '2', c: '3'},
      {a: '1', b: '2', c: '3'},
      {a: '1', b: '2', c: '3'}
    ];

  const parser = parserStream({streamValues: false}),
    asm = Assembler.connectTo(parser, {numberAsString: true});

  parser.on('end', () => {
    t.deepEqual(asm.current, shouldBe);
    resolve();
  });
  parser.on('error', reject);

  readString(json).pipe(parser);
});

test.asPromise('assembler: chain', (t, resolve, reject) => {
  let object = null;
  const asm = assembler();

  const fileName = new URL('../data/sample.json.gz', import.meta.url);

  fs.readFile(fileName, (err, data) => {
    if (err) return reject(err);
    zlib.gunzip(data, (err, data) => {
      if (err) return reject(err);

      object = JSON.parse(data.toString());

      const pipeline = chain([fs.createReadStream(fileName), zlib.createGunzip(), parser(), asm.tapChain]);
      pipeline.on('error', reject);
      pipeline.on('end', () => {
        t.deepEqual(asm.current, object);
        resolve();
      });
      pipeline.on('data', value => {
        t.deepEqual(value, object);
      });
    });
  });
});

const PROTO_VECTORS = [
  '{"__proto__":{"isAdmin":true},"name":"bob"}',
  '{"__proto__":null,"name":"bob"}',
  '{"__proto__":{"hasOwnProperty":1},"name":"bob"}',
  '{"user":{"__proto__":{"isAdmin":true},"name":"alice"}}'
];

const checkProtoParity = (t, actual, expected) => {
  const inner = actual.user || actual,
    innerExpected = expected.user || expected;
  t.deepEqual(actual, expected);
  t.deepEqual(Object.keys(inner), Object.keys(innerExpected), 'same own keys as JSON.parse');
  t.ok(Object.hasOwn(inner, '__proto__'), '__proto__ is an own property');
  t.equal(Object.getPrototypeOf(inner), Object.prototype, 'prototype untouched');
  t.equal(inner.isAdmin, undefined, 'nothing inherited');
  t.equal(typeof inner.hasOwnProperty, 'function', 'Object.prototype methods intact');
};

const assembleProto = (text, options) =>
  new Promise((resolve, reject) => {
    const asm = assembler(options),
      pipeline = chain([readString(text), parser(), asm.tapChain]);
    pipeline.on('error', reject);
    pipeline.on('end', () => resolve(asm.current));
    pipeline.resume();
  });

test.asPromise('assembler: __proto__ key becomes an own property, like JSON.parse', async (t, resolve, reject) => {
  try {
    for (const text of PROTO_VECTORS) {
      checkProtoParity(t, await assembleProto(text), JSON.parse(text));
      checkProtoParity(t, await assembleProto(text, {reviver: (_key, value) => value}), JSON.parse(text));
    }
    resolve();
  } catch (e) {
    reject(e);
  }
});
