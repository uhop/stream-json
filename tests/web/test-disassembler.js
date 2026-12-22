// Mirror of tests/node/test-disassembler.js. See tests/web/test-stringer.js for the
// substrate-mirroring conventions.

import test from 'tape-six';
import {chain} from 'stream-chain/web';

import {parser} from '../../src/web/parser.js';
import disassembler from '../../src/web/disassembler.js';
import pick from '../../src/web/filters/pick.js';
import streamArray from '../../src/web/streamers/stream-array.js';
import streamValues from '../../src/web/streamers/stream-values.js';
import {stringer} from '../../src/web/stringer.js';

import {readWebString, drain} from '../web-helpers.js';

const sanitize = x => {
  x = JSON.stringify(x);
  return typeof x == 'string' ? JSON.parse(x) : x;
};

const sanitizeWithReplacer = replacer => x => {
  x = JSON.stringify(x, replacer);
  return typeof x == 'string' ? JSON.parse(x) : x;
};

// Wrap an array of JS values as a ReadableStream — equivalent of pushing
// values directly into a chain's writable side on Node.
const fromArray = values => {
  let i = 0;
  return new ReadableStream({
    pull(controller) {
      if (i < values.length) controller.enqueue(values[i++]);
      else controller.close();
    }
  });
};

test.asPromise('disassembler (web): roundtrip', async (t, resolve, reject) => {
  try {
    const input = [1, 2, null, true, false, {}, [], {a: {b: {c: [{d: 1}]}}}, [[[]]]];
    const pipeline = chain([readWebString(JSON.stringify(input)), parser(), streamArray(), disassembler(), pick({filter: 'value'}), streamValues()]);
    const out = await drain(pipeline);
    const result = out.map(item => item.value);
    t.deepEqual(result, input);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('disassembler (web): bad top-level values', async (t, resolve, reject) => {
  try {
    const input = [1, () => {}, 2, undefined, 3, Symbol(), 4];
    const pipeline = chain([fromArray(input), disassembler(), streamValues()]);
    const out = await drain(pipeline);
    const result = out.map(item => item.value);
    t.deepEqual(result, [1, 2, 3, 4]);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('disassembler (web): bad values in object', async (t, resolve, reject) => {
  try {
    const input = [{a: 1, b: () => {}, c: 2, d: undefined, e: 3, f: Symbol(), g: 4}];
    const pipeline = chain([fromArray(input), disassembler(), streamValues()]);
    const out = await drain(pipeline);
    const result = out.map(item => item.value);
    t.deepEqual(result, [{a: 1, c: 2, e: 3, g: 4}]);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('disassembler (web): bad values in array', async (t, resolve, reject) => {
  try {
    const input = [[1, () => {}, 2, undefined, 3, Symbol(), 4]];
    const pipeline = chain([fromArray(input), disassembler(), streamValues()]);
    const out = await drain(pipeline);
    const result = out.map(item => item.value);
    t.deepEqual(result, [[1, null, 2, null, 3, null, 4]]);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('disassembler (web): dates', async (t, resolve, reject) => {
  try {
    const date = new Date();
    const input = [1, date, 2];
    const pipeline = chain([fromArray(input), disassembler(), streamValues()]);
    const out = await drain(pipeline);
    const result = out.map(item => item.value);
    t.deepEqual(result, [1, date.toJSON(''), 2]);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('disassembler (web): chained toJSON', async (t, resolve, reject) => {
  try {
    const x = {a: 1};
    const y = {
      b: 2,
      toJSON() {
        return x;
      }
    };
    const z = {
      c: 3,
      toJSON() {
        return y;
      }
    };

    const input = [x, y, z];
    const shouldBe = input.map(sanitize);
    const pipeline = chain([fromArray(input), disassembler(), streamValues()]);
    const out = await drain(pipeline);
    const result = out.map(item => item.value);
    t.deepEqual(result, shouldBe);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('disassembler (web): custom toJSON', async (t, resolve, reject) => {
  try {
    const x = {
      a: 1,
      toJSON(k) {
        if (k !== '1' && k !== 'b') return 5;
      }
    };

    const input = [x, x, {a: x, b: x}, [x, x]];
    const shouldBe = input.map(sanitize);
    const pipeline = chain([fromArray(input), disassembler(), streamValues()]);
    const out = await drain(pipeline);
    const result = out.map(item => item.value);
    t.deepEqual(result, shouldBe);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('disassembler (web): custom toJSON filter top level', async (t, resolve, reject) => {
  try {
    const x = {
      a: 1,
      toJSON(k) {
        if (k !== '') return 5;
      }
    };

    const input = [x, x, {a: x, b: x}, [x, x]];
    const shouldBe = input.map(sanitize).filter(item => item !== undefined);
    const pipeline = chain([fromArray(input), disassembler(), streamValues()]);
    const out = await drain(pipeline);
    const result = out.map(item => item.value);
    t.deepEqual(result, shouldBe);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('disassembler (web): custom replacer', async (t, resolve, reject) => {
  try {
    const replacer = (k, v) => {
      if (k === '1' || k === 'b') return 5;
      if (k === '0' || k === 'c') return;
      return v;
    };

    const input = [1, 2, {a: 3, b: 4, c: 7}, [5, 6]];
    const shouldBe = input.map(sanitizeWithReplacer(replacer));
    const pipeline = chain([fromArray(input), disassembler({replacer}), streamValues()]);
    const out = await drain(pipeline);
    const result = out.map(item => item.value);
    t.deepEqual(result, shouldBe);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('disassembler (web): custom replacer filter top level', async (t, resolve, reject) => {
  try {
    const replacer = (k, v) => {
      if (k === '' && typeof v == 'number') return;
      if (k === '1' || k === 'b') return 5;
      if (k === '0' || k === 'c') return;
      return v;
    };

    const input = [1, 2, {a: 3, b: 4, c: 7}, [5, 6]];
    const shouldBe = input.map(sanitizeWithReplacer(replacer)).filter(item => item !== undefined);
    const pipeline = chain([fromArray(input), disassembler({replacer}), streamValues()]);
    const out = await drain(pipeline);
    const result = out.map(item => item.value);
    t.deepEqual(result, shouldBe);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('disassembler (web): custom replacer array', async (t, resolve, reject) => {
  try {
    const replacer = ['a', 'b'];

    const input = [1, 2, {a: 3, b: {a: 8, b: 9, c: 10}, c: 7}, [5, 6]];
    const shouldBe = input.map(sanitizeWithReplacer(replacer));
    const pipeline = chain([fromArray(input), disassembler({replacer}), streamValues()]);
    const out = await drain(pipeline);
    const result = out.map(item => item.value);
    t.deepEqual(result, shouldBe);
    resolve();
  } catch (e) {
    reject(e);
  }
});

test('disassembler (web): NaN streamValues=false yields only nullValue', t => {
  const fn = disassembler({streamValues: false});
  const tokens = [...fn(NaN)];
  t.equal(tokens.length, 1);
  t.equal(tokens[0].name, 'nullValue');
  t.equal(tokens[0].value, null);
});

test('disassembler (web): NaN yields only nullValue', t => {
  const fn = disassembler();
  const tokens = [...fn(NaN)];
  t.equal(tokens.length, 1);
  t.equal(tokens[0].name, 'nullValue');
  t.equal(tokens[0].value, null);
});

test('disassembler (web): Infinity yields only nullValue', t => {
  const fn = disassembler();
  const tokens = [...fn(Infinity)];
  t.equal(tokens.length, 1);
  t.equal(tokens[0].name, 'nullValue');
  t.equal(tokens[0].value, null);
});

test('disassembler (web): -Infinity yields only nullValue', t => {
  const fn = disassembler();
  const tokens = [...fn(-Infinity)];
  t.equal(tokens.length, 1);
  t.equal(tokens[0].name, 'nullValue');
  t.equal(tokens[0].value, null);
});

test('disassembler (web): bigint yields number tokens with all digits', t => {
  const fn = disassembler();
  t.deepEqual(
    [...fn(12345678901234567890n)],
    [{name: 'startNumber'}, {name: 'numberChunk', value: '12345678901234567890'}, {name: 'endNumber'}, {name: 'numberValue', value: '12345678901234567890'}]
  );
});

test('disassembler (web): bigint streamValues=false yields only numberValue', t => {
  const fn = disassembler({streamValues: false});
  t.deepEqual([...fn(-5n)], [{name: 'numberValue', value: '-5'}]);
});

test('disassembler (web): bigint in containers', t => {
  const fn = disassembler({streamValues: false});
  t.deepEqual(
    [...fn({a: 1n, b: [2n]})],
    [
      {name: 'startObject'},
      {name: 'keyValue', value: 'a'},
      {name: 'numberValue', value: '1'},
      {name: 'keyValue', value: 'b'},
      {name: 'startArray'},
      {name: 'numberValue', value: '2'},
      {name: 'endArray'},
      {name: 'endObject'}
    ]
  );
});

test.asPromise('disassembler (web): bigint round trip through stringer', async (t, resolve, reject) => {
  try {
    const input = [{a: 12345678901234567890n, b: [-1n, 9007199254740993n]}];
    const pipeline = chain([fromArray(input), disassembler(), stringer()]);
    const out = await drain(pipeline);
    t.equal(out.join(''), '{"a":12345678901234567890,"b":[-1,9007199254740993]}');
    resolve();
  } catch (e) {
    reject(e);
  }
});

test.asPromise('disassembler (web): holder-aware replacer through Web streams', async (t, resolve, reject) => {
  try {
    const replacer = function (key, value) {
      return key === 'a' ? this.b : value;
    };
    const pipeline = chain([fromArray([{a: 1, b: 2}]), disassembler({replacer}), stringer()]);
    const out = await drain(pipeline);
    t.equal(out.join(''), JSON.stringify({a: 1, b: 2}, replacer));
    resolve();
  } catch (error) {
    reject(error);
  }
});

test('disassembler (web): boxed primitives unwrap like JSON.stringify', t => {
  const fn = disassembler({streamValues: false});
  t.deepEqual(
    [...fn({a: new Number(1), b: [new String('y'), new Boolean(false)]})],
    [
      {name: 'startObject'},
      {name: 'keyValue', value: 'a'},
      {name: 'numberValue', value: '1'},
      {name: 'keyValue', value: 'b'},
      {name: 'startArray'},
      {name: 'stringValue', value: 'y'},
      {name: 'falseValue', value: false},
      {name: 'endArray'},
      {name: 'endObject'}
    ]
  );
});
