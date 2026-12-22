// Mirror of tests/node/test-assembler.js, scoped to inline JSON (no fs/zlib).
// See tests/web/test-stringer.js for the substrate-mirroring conventions.

import test from 'tape-six';
import {chain} from 'stream-chain/web';

import parserWebStream, {parser} from '../../src/web/index.js';
import Assembler, {assembler} from '../../src/web/assembler.js';

import {readWebString, drain, watchEnd} from '../web-helpers.js';

const sample = {
  a: [[[]]],
  b: {a: 1},
  c: {a: 1, b: 2},
  d: [true, 1, 'x', null, false, true, {}, [], ''],
  e: 1,
  f: '',
  g: true,
  h: false,
  i: null,
  j: [],
  k: {}
};

test.asPromise('assembler (web): general', async (t, resolve, reject) => {
  try {
    const pipeline = chain([readWebString(JSON.stringify(sample)), parser()]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = Assembler.connectTo(readable);
    await ended;
    t.deepEqual(asm.current, sample);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('assembler (web): no streaming', async (t, resolve, reject) => {
  try {
    const pipeline = chain([readWebString(JSON.stringify(sample)), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = Assembler.connectTo(readable);
    await ended;
    t.deepEqual(asm.current, sample);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('assembler (web): json stream primitives', async (t, resolve, reject) => {
  try {
    const pattern = [1, 2, 'zzz', 'z\'z"z', null, true, false, 1, [], null, {}, true, {a: 'b'}];
    const result = [];
    const pipeline = chain([readWebString(pattern.map(v => JSON.stringify(v)).join(' ')), parser({jsonStreaming: true})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    Assembler.connectTo(readable, {onDone: asm => result.push(asm.current)});
    await ended;
    t.deepEqual(result, pattern);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('assembler (web): reviver', async (t, resolve, reject) => {
  try {
    const reviver = (k, v) => {
      if (k === 'b' || k === '1') return;
      return v;
    };

    const source = [
      {a: 1, b: 2, c: 3},
      {a: 1, b: 2, c: 3},
      {a: 1, b: 2, c: 3}
    ];
    const json = JSON.stringify(source);
    const shouldBe = JSON.parse(json, reviver);

    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = Assembler.connectTo(readable, {reviver});
    await ended;
    t.deepEqual(asm.current, shouldBe);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('assembler (web): reviver this binding', async (t, resolve, reject) => {
  try {
    const calls = [];
    const reviver = function (k, v) {
      calls.push({key: k, self: this, value: v});
      return v;
    };

    const json = '{"a": 1, "b": [2, 3]}';
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = Assembler.connectTo(readable, {reviver});
    await ended;

    const propA = calls.find(c => c.key === 'a');
    t.ok(propA.self === asm.current);

    const elem0 = calls.find(c => c.key === '0');
    t.ok(Array.isArray(elem0.self));

    const rootCall = calls.find(c => c.key === '');
    t.ok(rootCall);
    t.ok('' in rootCall.self);
    t.deepEqual(rootCall.value, asm.current);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('assembler (web): reviver root call for array', async (t, resolve, reject) => {
  try {
    const calls = [];
    const reviver = function (k, v) {
      calls.push({key: k, self: this, value: v});
      return v;
    };

    const json = '[1, 2, 3]';
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    Assembler.connectTo(readable, {reviver});
    await ended;

    const rootCall = calls.find(c => c.key === '');
    t.ok(rootCall);
    t.ok(Array.isArray(rootCall.value));
    t.deepEqual(rootCall.value, [1, 2, 3]);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('assembler (web): reviver root call can transform value', async (t, resolve, reject) => {
  try {
    const reviver = function (k, v) {
      if (k === '') return {wrapped: v};
      return v;
    };

    const json = '[1, 2, 3]';
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = Assembler.connectTo(readable, {reviver});
    await ended;
    t.deepEqual(asm.current, {wrapped: [1, 2, 3]});
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('assembler (web): reviver this binding for root primitive', async (t, resolve, reject) => {
  try {
    let rootThis = null;
    const reviver = function (_k, v) {
      rootThis = this;
      return v;
    };

    const json = '42';
    const pipeline = chain([readWebString(json), parser({streamValues: false, jsonStreaming: true})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = Assembler.connectTo(readable, {reviver});
    await ended;
    t.equal(asm.current, 42);
    t.ok('' in rootThis);
    t.equal(rootThis[''], 42);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('assembler (web): numberAsString', async (t, resolve, reject) => {
  try {
    const source = [
      {a: 1, b: 2, c: 3},
      {a: 1, b: 2, c: 3},
      {a: 1, b: 2, c: 3}
    ];
    const json = JSON.stringify(source);
    const shouldBe = [
      {a: '1', b: '2', c: '3'},
      {a: '1', b: '2', c: '3'},
      {a: '1', b: '2', c: '3'}
    ];

    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = Assembler.connectTo(readable, {numberAsString: true});
    await ended;
    t.deepEqual(asm.current, shouldBe);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('assembler (web): chain', async (t, resolve, reject) => {
  try {
    const asm = assembler();
    const pipeline = chain([readWebString(JSON.stringify(sample)), parser(), asm.tapChain]);
    const out = await drain(pipeline);
    t.deepEqual(asm.current, sample);
    t.equal(out.length, 1);
    t.deepEqual(out[0], sample);
    resolve();
  } catch (e) {
    reject(e);
  }
});

// Smoke test that the default `stream-json/web` export resolves correctly.
test.asPromise('assembler (web): default export from stream-json/web', async (t, resolve, reject) => {
  try {
    const pair = parserWebStream();
    t.ok(pair.readable);
    t.ok(pair.writable);
    resolve();
  } catch (e) {
    reject(e);
  }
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

const assembleProto = async (text, options) => {
  const asm = assembler(options);
  await drain(chain([readWebString(text), parser(), asm.tapChain]));
  return asm.current;
};

test.asPromise('assembler (web): __proto__ key becomes an own property, like JSON.parse', async (t, resolve, reject) => {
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
