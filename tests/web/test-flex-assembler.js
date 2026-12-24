// Mirror of tests/node/test-flex-assembler.js. See tests/web/test-stringer.js
// for the substrate-mirroring conventions.

import test from 'tape-six';
import {chain} from 'stream-chain/web';

import {parser} from '../../src/web/parser.js';
import FlexAssembler, {flexAssembler} from '../../src/web/utils/flex-assembler.js';

import {readWebString, drain, watchEnd} from '../web-helpers.js';

test.asPromise('flexAssembler (web): no rules matches Assembler', async (t, resolve, reject) => {
  try {
    const json = JSON.stringify({a: 1, b: [2, 3], c: {d: true, e: null}});
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = FlexAssembler.connectTo(readable);
    await ended;
    t.deepEqual(asm.current, JSON.parse(json));
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): object rule — Map', async (t, resolve, reject) => {
  try {
    const json = JSON.stringify({a: 1, b: {c: 2}});
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = FlexAssembler.connectTo(readable, {
      objectRules: [{filter: () => true, create: () => new Map(), add: (m, k, v) => m.set(k, v)}]
    });
    await ended;
    t.ok(asm.current instanceof Map);
    t.equal(asm.current.get('a'), 1);
    t.ok(asm.current.get('b') instanceof Map);
    t.equal(asm.current.get('b').get('c'), 2);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): array rule — Set', async (t, resolve, reject) => {
  try {
    const json = JSON.stringify({tags: [1, 2, 2, 3]});
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = FlexAssembler.connectTo(readable, {
      arrayRules: [{filter: () => true, create: () => new Set(), add: (s, v) => s.add(v)}]
    });
    await ended;
    t.ok(asm.current.tags instanceof Set);
    t.equal(asm.current.tags.size, 3);
    t.deepEqual([...asm.current.tags], [1, 2, 3]);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): root-level custom object', async (t, resolve, reject) => {
  try {
    const json = JSON.stringify({a: 1, b: 2});
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = FlexAssembler.connectTo(readable, {
      objectRules: [{filter: () => true, create: () => new Map(), add: (m, k, v) => m.set(k, v)}]
    });
    await ended;
    t.ok(asm.current instanceof Map);
    t.equal(asm.current.get('a'), 1);
    t.equal(asm.current.get('b'), 2);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): root-level array as Set', async (t, resolve, reject) => {
  try {
    const json = JSON.stringify([1, 2, 2, 3]);
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = FlexAssembler.connectTo(readable, {
      arrayRules: [{filter: () => true, create: () => new Set(), add: (s, v) => s.add(v)}]
    });
    await ended;
    t.ok(asm.current instanceof Set);
    t.deepEqual([...asm.current], [1, 2, 3]);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): nested custom objects (Map containing Set)', async (t, resolve, reject) => {
  try {
    const json = JSON.stringify({items: [1, 2, 2], meta: {x: 10}});
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = FlexAssembler.connectTo(readable, {
      objectRules: [{filter: () => true, create: () => new Map(), add: (m, k, v) => m.set(k, v)}],
      arrayRules: [{filter: () => true, create: () => new Set(), add: (s, v) => s.add(v)}]
    });
    await ended;
    t.ok(asm.current instanceof Map);
    t.ok(asm.current.get('items') instanceof Set);
    t.deepEqual([...asm.current.get('items')], [1, 2]);
    t.ok(asm.current.get('meta') instanceof Map);
    t.equal(asm.current.get('meta').get('x'), 10);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): finalize callback', async (t, resolve, reject) => {
  try {
    const json = JSON.stringify({x: 1, y: 2});
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = FlexAssembler.connectTo(readable, {
      objectRules: [
        {
          filter: () => true,
          create: () => ({}),
          add: (o, k, v) => {
            o[k] = v;
          },
          finalize: o => Object.freeze(o)
        }
      ]
    });
    await ended;
    t.ok(Object.isFrozen(asm.current));
    t.equal(asm.current.x, 1);
    t.equal(asm.current.y, 2);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): reviver composes with custom containers', async (t, resolve, reject) => {
  try {
    const json = JSON.stringify({a: 1, b: 2});
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = FlexAssembler.connectTo(readable, {
      objectRules: [{filter: () => true, create: () => new Map(), add: (m, k, v) => m.set(k, v)}],
      reviver: (_k, v) => (typeof v === 'number' ? v * 10 : v)
    });
    await ended;
    t.ok(asm.current instanceof Map);
    t.equal(asm.current.get('a'), 10);
    t.equal(asm.current.get('b'), 20);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): reviver undefined skips add', async (t, resolve, reject) => {
  try {
    const json = JSON.stringify({a: 1, b: 2, c: 3});
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = FlexAssembler.connectTo(readable, {
      objectRules: [{filter: () => true, create: () => new Map(), add: (m, k, v) => m.set(k, v)}],
      reviver: (k, v) => (k === 'b' ? undefined : v)
    });
    await ended;
    t.ok(asm.current instanceof Map);
    t.equal(asm.current.get('a'), 1);
    t.ok(!asm.current.has('b'));
    t.equal(asm.current.get('c'), 3);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): string filter', async (t, resolve, reject) => {
  try {
    const json = JSON.stringify({data: {x: 1, y: 2}, other: {z: 3}});
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = FlexAssembler.connectTo(readable, {
      objectRules: [{filter: 'data', create: () => new Map(), add: (m, k, v) => m.set(k, v)}]
    });
    await ended;
    t.equal(typeof asm.current, 'object');
    t.ok(!(asm.current instanceof Map));
    t.ok(asm.current.data instanceof Map);
    t.equal(asm.current.data.get('x'), 1);
    t.deepEqual(asm.current.other, {z: 3});
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): RegExp filter', async (t, resolve, reject) => {
  try {
    const json = JSON.stringify({items: [{name: 'a'}, {name: 'b'}]});
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = FlexAssembler.connectTo(readable, {
      objectRules: [{filter: /^items\.\d+$/, create: () => new Map(), add: (m, k, v) => m.set(k, v)}]
    });
    await ended;
    t.ok(!(asm.current instanceof Map));
    t.ok(Array.isArray(asm.current.items));
    t.ok(asm.current.items[0] instanceof Map);
    t.equal(asm.current.items[0].get('name'), 'a');
    t.ok(asm.current.items[1] instanceof Map);
    t.equal(asm.current.items[1].get('name'), 'b');
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): function filter with path', async (t, resolve, reject) => {
  try {
    const json = JSON.stringify({a: {deep: 1}, b: {deep: 2}});
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = FlexAssembler.connectTo(readable, {
      objectRules: [{filter: path => path.length === 1 && path[0] === 'a', create: () => new Map(), add: (m, k, v) => m.set(k, v)}]
    });
    await ended;
    t.ok(asm.current.a instanceof Map);
    t.equal(asm.current.a.get('deep'), 1);
    t.ok(!(asm.current.b instanceof Map));
    t.deepEqual(asm.current.b, {deep: 2});
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): pathSeparator option', async (t, resolve, reject) => {
  try {
    const json = JSON.stringify({data: {x: 1}});
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = FlexAssembler.connectTo(readable, {
      pathSeparator: '/',
      objectRules: [{filter: 'data', create: () => new Map(), add: (m, k, v) => m.set(k, v)}]
    });
    await ended;
    t.ok(asm.current.data instanceof Map);
    t.equal(asm.current.data.get('x'), 1);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): numberAsString option', async (t, resolve, reject) => {
  try {
    const json = JSON.stringify({a: 1, b: 2});
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = FlexAssembler.connectTo(readable, {numberAsString: true});
    await ended;
    t.deepEqual(asm.current, {a: '1', b: '2'});
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): tapChain', async (t, resolve, reject) => {
  try {
    const asm = flexAssembler({
      objectRules: [{filter: () => true, create: () => new Map(), add: (m, k, v) => m.set(k, v)}]
    });

    const json = JSON.stringify({a: 1, b: 2});
    const pipeline = chain([readWebString(json), parser(), asm.tapChain]);
    const out = await drain(pipeline);
    t.ok(asm.done);
    t.equal(out.length, 1);
    t.ok(out[0] instanceof Map);
    t.equal(out[0].get('a'), 1);
    t.equal(out[0].get('b'), 2);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test('flexAssembler (web): connectTo fires onDone', async t => {
  const {readable, ended} = watchEnd(chain([readWebString('{"x":1}'), parser({streamValues: false})]).readable),
    values = [];
  new FlexAssembler({
    objectRules: [{filter: () => true, create: () => new Map(), add: (m, k, v) => m.set(k, v)}],
    onDone: asm => values.push(asm.current)
  }).connectTo(readable);
  await ended;
  t.equal(values.length, 1);
  t.ok(values[0] instanceof Map);
  t.equal(values[0]?.get('x'), 1);
});

test.asPromise('flexAssembler (web): jsonStreaming with multiple values', async (t, resolve, reject) => {
  try {
    const results = [];
    const asm = flexAssembler({
      objectRules: [{filter: () => true, create: () => new Map(), add: (m, k, v) => m.set(k, v)}],
      onDone: a => results.push(a.current)
    });

    const json = '{"a":1} {"b":2} {"c":3}';
    const pipeline = chain([readWebString(json), parser({jsonStreaming: true, streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    asm.connectTo(readable);
    await ended;
    t.equal(results.length, 3);
    t.ok(results.every(r => r instanceof Map));
    t.equal(results[0].get('a'), 1);
    t.equal(results[1].get('b'), 2);
    t.equal(results[2].get('c'), 3);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): first matching rule wins', async (t, resolve, reject) => {
  try {
    const json = JSON.stringify({a: 1});
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = FlexAssembler.connectTo(readable, {
      objectRules: [
        {filter: () => true, create: () => new Map(), add: (m, k, v) => m.set(k, v)},
        {
          filter: () => true,
          create: () => new Set(),
          add: (s, v) => s.add(v)
        }
      ]
    });
    await ended;
    t.ok(asm.current instanceof Map);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): depth and path', async (t, resolve, reject) => {
  try {
    const depths = [];
    const paths = [];
    const json = JSON.stringify({a: {b: 1}});
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = new FlexAssembler();

    const origKV = asm.keyValue.bind(asm);
    asm.keyValue = function (v) {
      origKV(v);
      depths.push(this.depth);
      paths.push(this.path);
    };

    asm.connectTo(readable);
    await ended;
    t.equal(depths[0], 1);
    t.deepEqual(paths[0], []);
    t.equal(depths[1], 2);
    t.deepEqual(paths[1], ['a']);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): reviver root call', async (t, resolve, reject) => {
  try {
    const calls = [];
    const reviver = function (k, v) {
      calls.push({key: k, value: v});
      return v;
    };

    const json = JSON.stringify({a: 1});
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    FlexAssembler.connectTo(readable, {reviver});
    await ended;
    const rootCall = calls.find(c => c.key === '');
    t.ok(rootCall);
    t.deepEqual(rootCall.value, {a: 1});
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): string filter matches descendants', async (t, resolve, reject) => {
  try {
    const json = JSON.stringify({data: {inner: {x: 1}}});
    const pipeline = chain([readWebString(json), parser({streamValues: false})]);
    const {readable, ended} = watchEnd(pipeline.readable);
    const asm = FlexAssembler.connectTo(readable, {
      objectRules: [{filter: 'data', create: () => new Map(), add: (m, k, v) => m.set(k, v)}]
    });
    await ended;
    t.ok(asm.current.data instanceof Map);
    t.ok(asm.current.data.get('inner') instanceof Map);
    t.equal(asm.current.data.get('inner').get('x'), 1);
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

const assembleText = async (text, options) => {
  const asm = flexAssembler(options);
  // the parser's own cap is lifted, so the depth tests reach FlexAssembler's
  await drain(chain([readWebString(text), parser({maxDepth: Infinity}), asm.tapChain]));
  return asm.current;
};

test.asPromise('flexAssembler (web): __proto__ key becomes an own property, like JSON.parse', async (t, resolve, reject) => {
  try {
    for (const text of PROTO_VECTORS) {
      checkProtoParity(t, await assembleText(text), JSON.parse(text));
      checkProtoParity(t, await assembleText(text, {reviver: (_key, value) => value}), JSON.parse(text));
    }
    resolve();
  } catch (e) {
    reject(e);
  }
});

const deepObject = depth => '{"a":'.repeat(depth) + '1' + '}'.repeat(depth);

const mapRules = filter => [{filter, create: () => new Map(), add: (m, k, v) => m.set(k, v)}];

const expectRangeError = async (t, text, options) => {
  try {
    await assembleText(text, options);
  } catch (e) {
    t.ok(e instanceof RangeError);
    return;
  }
  t.fail('expected a RangeError, but the stream ended');
};

test.asPromise('flexAssembler (web): maxDepth throws on over-deep input', async (t, resolve, reject) => {
  try {
    for (const filter of ['x', /^x$/, () => false]) {
      await expectRangeError(t, deepObject(50), {objectRules: mapRules(filter), maxDepth: 10});
    }
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): maxDepth passes at the limit and throws past it', async (t, resolve, reject) => {
  try {
    const result = await assembleText(deepObject(3), {objectRules: mapRules('a'), maxDepth: 2});
    t.ok(result.a instanceof Map);
    t.equal(result.a.get('a').get('a'), 1);
    await expectRangeError(t, deepObject(4), {objectRules: mapRules('a'), maxDepth: 2});
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): maxDepth defaults to a finite limit', async (t, resolve, reject) => {
  try {
    await expectRangeError(t, deepObject(2000), {objectRules: mapRules('x')});
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): maxDepth Infinity disables the limit', async (t, resolve, reject) => {
  try {
    const text = deepObject(2000);
    t.deepEqual(await assembleText(text, {objectRules: mapRules('x'), maxDepth: Infinity}), JSON.parse(text));
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler (web): maxDepth applies only when rules are configured', async (t, resolve, reject) => {
  try {
    const objects = deepObject(2000),
      arrays = '['.repeat(2000) + ']'.repeat(2000);
    t.deepEqual(await assembleText(objects), JSON.parse(objects));
    await expectRangeError(t, arrays, {objectRules: mapRules('x')});
    resolve();
  } catch (e) {
    reject(e);
  }
});

test('flexAssembler (web): a reviver leaves an empty slot in an array, like JSON.parse', async t => {
  const reviver = (_key, value) => (value === 4 || value?.drop ? undefined : value);
  for (const text of ['[4, 5, 6]', '[5, 4, 6]', '[5, 6, 4]', '[4]', '[{"drop": 1}, {"list": [4, 7]}, [4]]']) {
    const actual = await assembleText(text, {reviver}),
      expected = JSON.parse(text, reviver);
    t.deepEqual(actual, expected, text);
    t.equal(actual.length, expected.length, text);
    t.deepEqual(Object.keys(actual), Object.keys(expected), text);
  }
});

test('flexAssembler (web): a reviver keeps an item out of a custom array container', async t => {
  const result = await assembleText('[4, 5, 6]', {
    arrayRules: [{filter: () => true, create: () => new Set(), add: (set, value) => set.add(value)}],
    reviver: (_key, value) => (value === 4 ? undefined : value)
  });
  t.deepEqual([...result], [5, 6]);
});
