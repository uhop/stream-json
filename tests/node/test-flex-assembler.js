import test from 'tape-six';
import chain from 'stream-chain';

import parserStream, {parser} from '../../src/index.js';
import {disassembler} from '../../src/disassembler.js';
import FlexAssembler, {flexAssembler} from '../../src/utils/flex-assembler.js';

import {readString} from '../helpers.js';

test.asPromise('flexAssembler: no rules matches Assembler', (t, resolve, reject) => {
  const json = JSON.stringify({a: 1, b: [2, 3], c: {d: true, e: null}});
  const p = parserStream({streamValues: false}),
    asm = FlexAssembler.connectTo(p);

  p.on('end', () => {
    t.deepEqual(asm.current, JSON.parse(json));
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('flexAssembler: object rule — Map', (t, resolve, reject) => {
  const json = JSON.stringify({a: 1, b: {c: 2}});
  const p = parserStream({streamValues: false}),
    asm = FlexAssembler.connectTo(p, {
      objectRules: [{filter: () => true, create: () => new Map(), add: (m, k, v) => m.set(k, v)}]
    });

  p.on('end', () => {
    t.ok(asm.current instanceof Map);
    t.equal(asm.current.get('a'), 1);
    t.ok(asm.current.get('b') instanceof Map);
    t.equal(asm.current.get('b').get('c'), 2);
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('flexAssembler: array rule — Set', (t, resolve, reject) => {
  const json = JSON.stringify({tags: [1, 2, 2, 3]});
  const p = parserStream({streamValues: false}),
    asm = FlexAssembler.connectTo(p, {
      arrayRules: [{filter: () => true, create: () => new Set(), add: (s, v) => s.add(v)}]
    });

  p.on('end', () => {
    t.ok(asm.current.tags instanceof Set);
    t.equal(asm.current.tags.size, 3);
    t.deepEqual([...asm.current.tags], [1, 2, 3]);
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('flexAssembler: root-level custom object', (t, resolve, reject) => {
  const json = JSON.stringify({a: 1, b: 2});
  const p = parserStream({streamValues: false}),
    asm = FlexAssembler.connectTo(p, {
      objectRules: [{filter: () => true, create: () => new Map(), add: (m, k, v) => m.set(k, v)}]
    });

  p.on('end', () => {
    t.ok(asm.current instanceof Map);
    t.equal(asm.current.get('a'), 1);
    t.equal(asm.current.get('b'), 2);
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('flexAssembler: root-level array as Set', (t, resolve, reject) => {
  const json = JSON.stringify([1, 2, 2, 3]);
  const p = parserStream({streamValues: false}),
    asm = FlexAssembler.connectTo(p, {
      arrayRules: [{filter: () => true, create: () => new Set(), add: (s, v) => s.add(v)}]
    });

  p.on('end', () => {
    t.ok(asm.current instanceof Set);
    t.deepEqual([...asm.current], [1, 2, 3]);
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('flexAssembler: nested custom objects (Map containing Set)', (t, resolve, reject) => {
  const json = JSON.stringify({items: [1, 2, 2], meta: {x: 10}});
  const p = parserStream({streamValues: false}),
    asm = FlexAssembler.connectTo(p, {
      objectRules: [{filter: () => true, create: () => new Map(), add: (m, k, v) => m.set(k, v)}],
      arrayRules: [{filter: () => true, create: () => new Set(), add: (s, v) => s.add(v)}]
    });

  p.on('end', () => {
    t.ok(asm.current instanceof Map);
    t.ok(asm.current.get('items') instanceof Set);
    t.deepEqual([...asm.current.get('items')], [1, 2]);
    t.ok(asm.current.get('meta') instanceof Map);
    t.equal(asm.current.get('meta').get('x'), 10);
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('flexAssembler: finalize callback', (t, resolve, reject) => {
  const json = JSON.stringify({x: 1, y: 2});
  const p = parserStream({streamValues: false}),
    asm = FlexAssembler.connectTo(p, {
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

  p.on('end', () => {
    t.ok(Object.isFrozen(asm.current));
    t.equal(asm.current.x, 1);
    t.equal(asm.current.y, 2);
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('flexAssembler: reviver composes with custom containers', (t, resolve, reject) => {
  const json = JSON.stringify({a: 1, b: 2});
  const p = parserStream({streamValues: false}),
    asm = FlexAssembler.connectTo(p, {
      objectRules: [{filter: () => true, create: () => new Map(), add: (m, k, v) => m.set(k, v)}],
      reviver: (k, v) => (typeof v === 'number' ? v * 10 : v)
    });

  p.on('end', () => {
    t.ok(asm.current instanceof Map);
    t.equal(asm.current.get('a'), 10);
    t.equal(asm.current.get('b'), 20);
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('flexAssembler: reviver undefined skips add', (t, resolve, reject) => {
  const json = JSON.stringify({a: 1, b: 2, c: 3});
  const p = parserStream({streamValues: false}),
    asm = FlexAssembler.connectTo(p, {
      objectRules: [{filter: () => true, create: () => new Map(), add: (m, k, v) => m.set(k, v)}],
      reviver: (k, v) => (k === 'b' ? undefined : v)
    });

  p.on('end', () => {
    t.ok(asm.current instanceof Map);
    t.equal(asm.current.get('a'), 1);
    t.ok(!asm.current.has('b'));
    t.equal(asm.current.get('c'), 3);
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

const assemble = (value, options) => {
  const asm = flexAssembler(options);
  for (const token of disassembler()(value)) asm.consume(token);
  return asm.current;
};

test('flexAssembler: containers in an array have their own index in the path', t => {
  const input = [{a: 1}, [2], 3, {b: [[4], {c: 5}]}],
    expected = ['', '0', '1', '3', '3.b', '3.b.0', '3.b.1'];

  const paths = [],
    filter = path => {
      paths.push(path.join('.'));
      return false;
    };
  const rules = [{filter, create: () => null, add() {}}];
  t.deepEqual(assemble(input, {objectRules: rules, arrayRules: rules}), input);
  t.deepEqual(paths, expected, 'predicate');

  const rule = {create: () => new Set(), add: (set, value) => set.add(value)};
  for (const filter of ['1', /^1$/]) {
    const result = assemble([[1], [2], [3]], {arrayRules: [{filter, ...rule}]});
    t.deepEqual(
      result.map(item => item instanceof Set),
      [false, true, false],
      typeof filter == 'string' ? 'string' : 'RegExp'
    );
  }
});

test('flexAssembler: a reviver receives the index of every array item', t => {
  const input = [[1, [2]], {a: 3}, 4, [5]],
    collect = keys => (key, value) => {
      keys.push(key);
      return value;
    };
  const keys = [],
    expected = [];
  t.deepEqual(assemble(input, {reviver: collect(keys)}), input);
  JSON.parse(JSON.stringify(input), collect(expected));
  t.deepEqual(keys, expected);
});

test.asPromise('flexAssembler: string filter', (t, resolve, reject) => {
  const json = JSON.stringify({data: {x: 1, y: 2}, other: {z: 3}});
  const p = parserStream({streamValues: false}),
    asm = FlexAssembler.connectTo(p, {
      objectRules: [{filter: 'data', create: () => new Map(), add: (m, k, v) => m.set(k, v)}]
    });

  p.on('end', () => {
    t.equal(typeof asm.current, 'object');
    t.ok(!(asm.current instanceof Map));
    t.ok(asm.current.data instanceof Map);
    t.equal(asm.current.data.get('x'), 1);
    t.deepEqual(asm.current.other, {z: 3});
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('flexAssembler: RegExp filter', (t, resolve, reject) => {
  const json = JSON.stringify({items: [{name: 'a'}, {name: 'b'}]});
  const p = parserStream({streamValues: false}),
    asm = FlexAssembler.connectTo(p, {
      objectRules: [{filter: /^items\.\d+$/, create: () => new Map(), add: (m, k, v) => m.set(k, v)}]
    });

  p.on('end', () => {
    t.ok(!(asm.current instanceof Map));
    t.ok(Array.isArray(asm.current.items));
    t.ok(asm.current.items[0] instanceof Map);
    t.equal(asm.current.items[0].get('name'), 'a');
    t.ok(asm.current.items[1] instanceof Map);
    t.equal(asm.current.items[1].get('name'), 'b');
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('flexAssembler: function filter with path', (t, resolve, reject) => {
  const json = JSON.stringify({a: {deep: 1}, b: {deep: 2}});
  const p = parserStream({streamValues: false}),
    asm = FlexAssembler.connectTo(p, {
      objectRules: [{filter: path => path.length === 1 && path[0] === 'a', create: () => new Map(), add: (m, k, v) => m.set(k, v)}]
    });

  p.on('end', () => {
    t.ok(asm.current.a instanceof Map);
    t.equal(asm.current.a.get('deep'), 1);
    t.ok(!(asm.current.b instanceof Map));
    t.deepEqual(asm.current.b, {deep: 2});
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('flexAssembler: pathSeparator option', (t, resolve, reject) => {
  const json = JSON.stringify({data: {x: 1}});
  const p = parserStream({streamValues: false}),
    asm = FlexAssembler.connectTo(p, {
      pathSeparator: '/',
      objectRules: [{filter: 'data', create: () => new Map(), add: (m, k, v) => m.set(k, v)}]
    });

  p.on('end', () => {
    t.ok(asm.current.data instanceof Map);
    t.equal(asm.current.data.get('x'), 1);
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('flexAssembler: numberAsString option', (t, resolve, reject) => {
  const json = JSON.stringify({a: 1, b: 2});
  const p = parserStream({streamValues: false}),
    asm = FlexAssembler.connectTo(p, {numberAsString: true});

  p.on('end', () => {
    t.deepEqual(asm.current, {a: '1', b: '2'});
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('flexAssembler: tapChain', (t, resolve, reject) => {
  const asm = flexAssembler({
    objectRules: [{filter: () => true, create: () => new Map(), add: (m, k, v) => m.set(k, v)}]
  });

  const json = JSON.stringify({a: 1, b: 2});
  const pipeline = chain([readString(json), parser(), asm.tapChain]);

  pipeline.on('error', reject);
  pipeline.on('data', value => {
    t.ok(value instanceof Map);
    t.equal(value.get('a'), 1);
    t.equal(value.get('b'), 2);
  });
  pipeline.on('end', () => {
    t.ok(asm.done);
    resolve();
  });
});

test.asPromise('flexAssembler: connectTo fires onDone', (t, resolve, reject) => {
  const json = JSON.stringify({x: 1});
  const p = parserStream({streamValues: false});
  const asm = new FlexAssembler({
    objectRules: [{filter: () => true, create: () => new Map(), add: (m, k, v) => m.set(k, v)}],
    onDone: a => {
      t.ok(a.current instanceof Map);
      t.equal(a.current.get('x'), 1);
      resolve();
    }
  });

  asm.connectTo(p);
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('flexAssembler: jsonStreaming with multiple values', (t, resolve, reject) => {
  const results = [];
  const asm = flexAssembler({
    objectRules: [{filter: () => true, create: () => new Map(), add: (m, k, v) => m.set(k, v)}],
    onDone: a => results.push(a.current)
  });

  const json = '{"a":1} {"b":2} {"c":3}';
  const p = parserStream({jsonStreaming: true, streamValues: false});
  asm.connectTo(p);

  p.on('end', () => {
    t.equal(results.length, 3);
    t.ok(results.every(r => r instanceof Map));
    t.equal(results[0].get('a'), 1);
    t.equal(results[1].get('b'), 2);
    t.equal(results[2].get('c'), 3);
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('flexAssembler: first matching rule wins', (t, resolve, reject) => {
  const json = JSON.stringify({a: 1});
  const p = parserStream({streamValues: false}),
    asm = FlexAssembler.connectTo(p, {
      objectRules: [
        {filter: () => true, create: () => new Map(), add: (m, k, v) => m.set(k, v)},
        {
          filter: () => true,
          create: () => new Set(),
          add: (s, v) => s.add(v)
        }
      ]
    });

  p.on('end', () => {
    t.ok(asm.current instanceof Map);
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('flexAssembler: depth and path', (t, resolve, reject) => {
  const depths = [],
    paths = [];
  const json = JSON.stringify({a: {b: 1}});
  const p = parserStream({streamValues: false});
  const asm = new FlexAssembler();

  const origKV = asm.keyValue.bind(asm);
  asm.keyValue = function (v) {
    origKV(v);
    depths.push(this.depth);
    paths.push(this.path);
  };

  asm.connectTo(p);
  p.on('end', () => {
    t.equal(depths[0], 1);
    t.deepEqual(paths[0], []);
    t.equal(depths[1], 2);
    t.deepEqual(paths[1], ['a']);
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('flexAssembler: reviver root call', (t, resolve, reject) => {
  const calls = [];
  const reviver = function (k, v) {
    calls.push({key: k, value: v});
    return v;
  };

  const json = JSON.stringify({a: 1});
  const p = parserStream({streamValues: false}),
    asm = FlexAssembler.connectTo(p, {reviver});

  p.on('end', () => {
    const rootCall = calls.find(c => c.key === '');
    t.ok(rootCall, 'root call with key "" is made');
    t.deepEqual(rootCall.value, {a: 1});
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
});

test.asPromise('flexAssembler: string filter matches descendants', (t, resolve, reject) => {
  const json = JSON.stringify({data: {inner: {x: 1}}});
  const p = parserStream({streamValues: false}),
    asm = FlexAssembler.connectTo(p, {
      objectRules: [{filter: 'data', create: () => new Map(), add: (m, k, v) => m.set(k, v)}]
    });

  p.on('end', () => {
    t.ok(asm.current.data instanceof Map);
    t.ok(asm.current.data.get('inner') instanceof Map);
    t.equal(asm.current.data.get('inner').get('x'), 1);
    resolve();
  });
  p.on('error', reject);

  readString(json).pipe(p);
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

const assembleText = (text, options) =>
  new Promise((resolve, reject) => {
    const asm = flexAssembler(options),
      // the parser's own cap is lifted, so the depth tests reach FlexAssembler's
      pipeline = chain([readString(text), parser({maxDepth: Infinity}), asm.tapChain]);
    pipeline.on('error', reject);
    pipeline.on('end', () => resolve(asm.current));
    pipeline.resume();
  });

test.asPromise('flexAssembler: __proto__ key becomes an own property, like JSON.parse', async (t, resolve, reject) => {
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

test.asPromise('flexAssembler: maxDepth throws on over-deep input', async (t, resolve, reject) => {
  try {
    for (const filter of ['x', /^x$/, () => false]) {
      await expectRangeError(t, deepObject(50), {objectRules: mapRules(filter), maxDepth: 10});
    }
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler: maxDepth passes at the limit and throws past it', async (t, resolve, reject) => {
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

test.asPromise('flexAssembler: maxDepth defaults to a finite limit', async (t, resolve, reject) => {
  try {
    await expectRangeError(t, deepObject(2000), {objectRules: mapRules('x')});
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler: maxDepth Infinity disables the limit', async (t, resolve, reject) => {
  try {
    const text = deepObject(2000);
    t.deepEqual(await assembleText(text, {objectRules: mapRules('x'), maxDepth: Infinity}), JSON.parse(text));
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('flexAssembler: maxDepth applies only when rules are configured', async (t, resolve, reject) => {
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

test('flexAssembler: a reviver leaves an empty slot in an array, like JSON.parse', async t => {
  const reviver = (_key, value) => (value === 4 || value?.drop ? undefined : value);
  for (const text of ['[4, 5, 6]', '[5, 4, 6]', '[5, 6, 4]', '[4]', '[{"drop": 1}, {"list": [4, 7]}, [4]]']) {
    const actual = await assembleText(text, {reviver}),
      expected = JSON.parse(text, reviver);
    t.deepEqual(actual, expected, text);
    t.equal(actual.length, expected.length, text);
    t.deepEqual(Object.keys(actual), Object.keys(expected), text);
  }
});

test('flexAssembler: a reviver keeps an item out of a custom array container', async t => {
  const result = await assembleText('[4, 5, 6]', {
    arrayRules: [{filter: () => true, create: () => new Set(), add: (set, value) => set.add(value)}],
    reviver: (_key, value) => (value === 4 ? undefined : value)
  });
  t.deepEqual([...result], [5, 6]);
});
