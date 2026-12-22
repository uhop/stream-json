import {Readable} from 'node:stream';

import test from 'tape-six';
import chain from 'stream-chain';

import verifier from '../../src/utils/verifier.js';

import {drain, everySplit, readString} from '../helpers.js';

test.asPromise('verifier: valid array', (t, resolve, reject) => {
  const stream = verifier.asStream(),
    pipeline = readString('[1,2,3]').pipe(stream);

  pipeline.on('error', reject);
  pipeline.on('finish', resolve);
});

test.asPromise('verifier: valid array with newlines', (t, resolve, reject) => {
  const stream = verifier.asStream(),
    pipeline = readString('[\n1,\n2,\n3\n]').pipe(stream);

  pipeline.on('error', reject);
  pipeline.on('finish', resolve);
});

test.asPromise('verifier: valid array with CRLF', (t, resolve, reject) => {
  const stream = verifier.asStream(),
    pipeline = readString('[\r\n1,\r\n2,\r\n3\r\n]').pipe(stream);

  pipeline.on('error', reject);
  pipeline.on('finish', resolve);
});

test.asPromise('verifier: valid jsonStreaming', (t, resolve, reject) => {
  const stream = verifier.asStream({jsonStreaming: true}),
    pipeline = readString('1 2 3').pipe(stream);

  pipeline.on('error', reject);
  pipeline.on('finish', resolve);
});

test.asPromise('verifier: error position - missing comma', (t, resolve, reject) => {
  const stream = verifier.asStream(),
    pipeline = readString('[1,2 3]').pipe(stream);

  pipeline.on('error', error => {
    t.equal(error.line, 1);
    t.equal(error.pos, 6);
    t.equal(error.offset, 5);
    resolve();
  });
  pipeline.on('finish', () => {
    t.fail("We shouldn't be here.");
    reject();
  });
});

test.asPromise('verifier: error position - missing comma with newlines', (t, resolve, reject) => {
  const stream = verifier.asStream(),
    pipeline = readString('[\n1,\n2\n3\n]').pipe(stream);

  pipeline.on('error', error => {
    t.equal(error.line, 4);
    t.equal(error.pos, 1);
    t.equal(error.offset, 7);
    resolve();
  });
  pipeline.on('finish', () => {
    t.fail("We shouldn't be here.");
    reject();
  });
});

test.asPromise('verifier: error position - missing comma with CRLF', (t, resolve, reject) => {
  const stream = verifier.asStream(),
    pipeline = readString('[\r\n1,\r\n2\r\n3\r\n]').pipe(stream);

  pipeline.on('error', error => {
    t.equal(error.line, 4);
    t.equal(error.pos, 1);
    t.equal(error.offset, 10);
    resolve();
  });
  pipeline.on('finish', () => {
    t.fail("We shouldn't be here.");
    reject();
  });
});

test.asPromise('verifier: error - comma in jsonStreaming', (t, resolve, reject) => {
  const stream = verifier.asStream({jsonStreaming: true}),
    pipeline = readString('1 , 3').pipe(stream);

  pipeline.on('error', error => {
    t.equal(error.line, 1);
    t.equal(error.pos, 3);
    t.equal(error.offset, 2);
    resolve();
  });
  pipeline.on('finish', () => {
    t.fail("We shouldn't be here.");
    reject();
  });
});

test.asPromise('verifier: error - mismatched bracket', (t, resolve, reject) => {
  const stream = verifier.asStream({jsonStreaming: true}),
    pipeline = readString('{"x":1]').pipe(stream);

  pipeline.on('error', error => {
    t.equal(error.line, 1);
    t.equal(error.pos, 7);
    t.equal(error.offset, 6);
    resolve();
  });
  pipeline.on('finish', () => {
    t.fail("We shouldn't be here.");
    reject();
  });
});

test.asPromise('verifier: infinite fail', (t, resolve, reject) => {
  const sample = '{"key1":1}garbage{"key3":2}',
    stream = verifier.asStream({jsonStreaming: true});

  stream.on('error', () => resolve());
  stream.on('finish', () => {
    t.fail("We shouldn't be here.");
    reject();
  });

  Readable.from(
    (function* () {
      while (true) yield sample;
    })()
  ).pipe(stream);
});

test.asPromise('verifier: issue #167 - zero byte', (t, resolve, reject) => {
  const stream = verifier.asStream(),
    pipeline = readString('"a\x00a"').pipe(stream);

  pipeline.on('error', () => resolve());
  pipeline.on('finish', () => {
    t.fail("We shouldn't be here.");
    reject();
  });
});

test.asPromise('verifier: issue #167 - newline in string', (t, resolve, reject) => {
  const stream = verifier.asStream(),
    pipeline = readString('"a\na"').pipe(stream);

  pipeline.on('error', () => resolve());
  pipeline.on('finish', () => {
    t.fail("We shouldn't be here.");
    reject();
  });
});

test.asPromise('verifier: issue #167 - tab in string', (t, resolve, reject) => {
  const stream = verifier.asStream(),
    pipeline = readString('"a\ta"').pipe(stream);

  pipeline.on('error', () => resolve());
  pipeline.on('finish', () => {
    t.fail("We shouldn't be here.");
    reject();
  });
});

test.asPromise('verifier: exponent followed by EOF', (t, resolve, reject) => {
  const stream = verifier.asStream(),
    pipeline = readString('1e2').pipe(stream);

  pipeline.on('error', reject);
  pipeline.on('finish', resolve);
});

test('verifier: every split gives the same error location', async t => {
  for (const [text, line, pos] of [
    ['[1,2 3]', 1, 6],
    ['[\n1,\n2\n3\n]', 4, 1],
    ['[\r\n1,\r\n2\r\n3\r\n]', 4, 1],
    ['[\r1,\r2\r3\r]', 4, 1],
    ['\r\n\r\n\n\r\r\n  x', 6, 3],
    ['[\r\n"é😀",\r\n  x]', 3, 3]
  ]) {
    for (const [title, parts] of everySplit(text)) {
      const error = await drain(chain([readString(parts), verifier()])).then(
        () => null,
        error => error
      );
      t.deepEqual([error?.line, error?.pos], [line, pos], JSON.stringify(text) + ', ' + title);
    }
  }
});
