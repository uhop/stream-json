// Property-based tests (tape-six-fast-check): the streaming invariants that
// example-based tests structurally miss — the same document split at arbitrary
// chunk boundaries must yield the same tokens (GHSA-hqr4-qq8f-hg3x was exactly
// this class), and the parser/assembler and disassembler/stringer pairs must
// round-trip against JSON.parse / JSON.stringify.
import test from 'tape-six';
import * as fc from 'fast-check';
import 'tape-six-fast-check';
import chain from 'stream-chain';
import {getManyValues, isMany, none} from 'stream-chain/core';
import {Readable} from 'node:stream';

import {parser} from '../../src/index.js';
import {jsonParser} from '../../src/parser.js';
import {parser as jsoncParser, jsoncParser as rawJsoncParser} from '../../src/jsonc/parser.js';
import Assembler from '../../src/assembler.js';
import {disassembler} from '../../src/disassembler.js';
import {stringer} from '../../src/stringer.js';
import {stringer as jsoncStringer} from '../../src/jsonc/stringer.js';
import {ignore} from '../../src/filters/ignore.js';
import {replace} from '../../src/filters/replace.js';
import {filter} from '../../src/filters/filter.js';
import {streamArray} from '../../src/streamers/stream-array.js';
import {streamBase} from '../../src/streamers/stream-base.js';
import {streamObject} from '../../src/streamers/stream-object.js';
import {streamValues} from '../../src/streamers/stream-values.js';
import {verifier, jsonVerifier} from '../../src/utils/verifier.js';
import {verifier as jsoncVerifier, jsoncVerifier as rawJsoncVerifier} from '../../src/jsonc/verifier.js';

import {chunksOf} from '../helpers.js';

// a Buffer is split at byte offsets, inside UTF-8 sequences too
const splitAt = (text, offsets) => {
  const cuts = [...new Set(offsets.map(o => o % (text.length + 1)))].sort((a, b) => a - b);
  const piece = (from, to) => (typeof text == 'string' ? text.slice(from, to) : text.subarray(from, to));
  const chunks = [];
  let prev = 0;
  for (const cut of cuts) {
    if (cut > prev) chunks.push(piece(prev, cut));
    prev = cut;
  }
  if (prev < text.length) chunks.push(piece(prev));
  return chunks;
};

const tokensOf = (chunks, factory, options) =>
  new Promise((resolve, reject) => {
    const tokens = [],
      pipeline = chain([Readable.from(chunks), factory(options)]);
    pipeline.on('data', token => tokens.push(token));
    pipeline.on('error', reject);
    pipeline.on('end', () => resolve(tokens));
  });

// merge streamed pieces so two splits of the same text compare equal
const coalesce = tokens => {
  const out = [];
  for (const token of tokens) {
    const last = out[out.length - 1];
    if (last && last.name === token.name && (token.name === 'stringChunk' || token.name === 'numberChunk' || token.name === 'commentChunk')) {
      out[out.length - 1] = {name: last.name, value: last.value + token.value};
    } else {
      out.push(token);
    }
  }
  return out.filter(token => token.name !== 'whitespace');
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// The defaults are short ASCII strings: 'binary' adds full Unicode and control
// characters (escapes), and size 'max' strings pass the parser's 256-unit runs.
const longString = () => fc.string({unit: 'binary', maxLength: 600, size: 'max'});
const json = () =>
  fc.oneof(fc.jsonValue({maxDepth: 4, stringUnit: 'binary'}), fc.array(longString(), {maxLength: 3}), fc.dictionary(longString(), longString(), {maxKeys: 3}));
const offsets = () => fc.array(fc.nat(1 << 16), {maxLength: 12});

test('parser: chunk boundaries do not change the token stream', async t => {
  await t.prop(
    [json(), offsets()],
    async (value, cuts) => {
      const text = JSON.stringify(value);
      return same(await tokensOf([text], parser, {streamValues: false}), await tokensOf(splitAt(text, cuts), parser, {streamValues: false}));
    },
    {numRuns: 100},
    'packed tokens are split-invariant'
  );
  await t.prop(
    [json(), offsets()],
    async (value, cuts) => {
      const text = JSON.stringify(value);
      return same(coalesce(await tokensOf([text], parser)), coalesce(await tokensOf(splitAt(text, cuts), parser)));
    },
    {numRuns: 100},
    'streamed chunks coalesce to the same tokens'
  );
});

test('parser → assembler round-trips against JSON.parse', async t => {
  await t.prop(
    [json(), offsets()],
    async (value, cuts) => {
      const asm = new Assembler();
      for (const token of await tokensOf(splitAt(JSON.stringify(value), cuts), parser)) asm.consume(token);
      return same(asm.current, value);
    },
    {numRuns: 100},
    'assembled value equals the original'
  );
});

test('disassembler → stringer round-trips against JSON.stringify', async t => {
  await t.prop(
    [json()],
    value => {
      const write = stringer();
      let text = '';
      for (const token of disassembler()(value)) {
        const piece = write(token);
        if (piece !== none) text += piece;
      }
      const tail = write(none);
      if (tail !== none) text += tail;
      return same(JSON.parse(text), value);
    },
    {numRuns: 200},
    'stringer output parses back to the original'
  );
});

// JSONC: comments and whitespace inserted between tokens, then split anywhere —
// comments may straddle chunk boundaries, including their delimiters
const commentBody = () => fc.string({unit: 'binary', maxLength: 12}).filter(s => !s.includes('*/') && !/[\r\n]/.test(s));
const decorate = (pretty, kinds, bodies) => {
  let i = 0;
  return pretty.replace(/\n/g, () => {
    const kind = kinds[i % kinds.length],
      body = bodies[i % bodies.length];
    ++i;
    return kind === 1 ? ' /*' + body + '*/\n' : kind === 2 ? ' //' + body + '\n' : '\n';
  });
};

test('jsonc parser: comments survive arbitrary chunk boundaries', async t => {
  await t.prop(
    [json(), fc.array(fc.constantFrom(0, 1, 2), {minLength: 1, maxLength: 8}), fc.array(commentBody(), {minLength: 1, maxLength: 8}), offsets()],
    async (value, kinds, bodies, cuts) => {
      const text = decorate(JSON.stringify(value, null, 1), kinds, bodies);
      const whole = coalesce(await tokensOf([text], jsoncParser)),
        chunked = coalesce(await tokensOf(splitAt(text, cuts), jsoncParser));
      if (!same(whole, chunked)) return false;
      const asm = new Assembler();
      for (const token of chunked) asm.consume(token);
      return same(asm.current, value);
    },
    {numRuns: 100},
    'tokens and comments are split-invariant'
  );
});

// A sink that encodes each chunk alone (fs.WriteStream) needs every surrogate pair
// whole within one chunk. Strings past the parser's 256-unit runs, pairs written as
// escapes, and input split inside a pair are the three ways a pair could be cut.
// Lone halves, which JSON.stringify writes as escapes, must come out escaped too.
const astralUnit = () => fc.constantFrom('a', ' ', '*', 'é', '\u{1F600}', '\u{10FFFF}', '\ud83d', '\ude00', '"', '\\');
// size 'max': the default size never lets a string reach the 256-unit runs
const astralString = () => fc.string({unit: astralUnit(), maxLength: 600, size: 'max'});
const astralValue = () => fc.oneof(astralString(), fc.array(astralString(), {maxLength: 3}), fc.dictionary(astralString(), astralString(), {maxKeys: 3}));
const escapeFlags = () => fc.array(fc.boolean(), {minLength: 1, maxLength: 8});
const astralCommentBody = () => fc.string({unit: fc.constantFrom('a', '*', '/', '\u{1F600}', '\u{10FFFF}'), maxLength: 300}).filter(s => !s.includes('*/'));

const escapePairs = (text, flags) => {
  let i = 0;
  return text.replace(/[\u{10000}-\u{10FFFF}]/gu, ch =>
    flags[i++ % flags.length] ? '\\u' + ch.charCodeAt(0).toString(16) + '\\u' + ch.charCodeAt(1).toString(16) : ch
  );
};

const endsHigh = s => {
  const c = s.charCodeAt(s.length - 1);
  return c >= 0xd800 && c <= 0xdbff;
};
const startsLow = s => {
  const c = s.charCodeAt(0);
  return c >= 0xdc00 && c <= 0xdfff;
};
// a lone high half may end a chunk; a pair's halves may not sit in two
const cutsPair = tokens =>
  tokens.some(
    (token, i) =>
      (token.name === 'stringChunk' || token.name === 'commentChunk') &&
      tokens[i + 1]?.name === token.name &&
      endsHigh(token.value) &&
      startsLow(tokens[i + 1].value)
  );

const assembled = tokens => {
  const asm = new Assembler();
  for (const token of tokens) asm.consume(token);
  return asm.current;
};

const outputOf = (chunks, stages) =>
  new Promise((resolve, reject) => {
    const pieces = [],
      pipeline = chain([Readable.from(chunks), ...stages]);
    pipeline.on('data', piece => pieces.push(piece));
    pipeline.on('error', reject);
    pipeline.on('end', () => resolve(pieces));
  });

const encodesAlone = pieces => Buffer.concat(pieces.map(piece => Buffer.from(piece))).equals(Buffer.from(pieces.join('')));
// UTF-8 has no lone surrogate: one written raw comes back as U+FFFD
const survivesUtf8 = text => Buffer.from(text).toString() === text;

test('parser: no chunk boundary cuts a surrogate pair', async t => {
  await t.prop(
    [astralValue(), escapeFlags(), offsets()],
    async (value, flags, cuts) => {
      const tokens = await tokensOf(splitAt(escapePairs(JSON.stringify(value), flags), cuts), parser);
      return !cutsPair(tokens) && same(assembled(tokens), value);
    },
    {numRuns: 200},
    'string and key chunks keep each pair whole'
  );
  await t.prop(
    [
      astralValue(),
      escapeFlags(),
      fc.array(fc.constantFrom(0, 1, 2), {minLength: 1, maxLength: 8}),
      fc.array(astralCommentBody(), {minLength: 1, maxLength: 8}),
      offsets()
    ],
    async (value, flags, kinds, bodies, cuts) => {
      const text = decorate(escapePairs(JSON.stringify(value, null, 1), flags), kinds, bodies),
        tokens = await tokensOf(splitAt(text, cuts), jsoncParser);
      return !cutsPair(tokens) && same(assembled(tokens), value);
    },
    {numRuns: 200},
    'jsonc string, key, and comment chunks keep each pair whole'
  );
});

test('parser → stringer: each output piece encodes alone to the same bytes', async t => {
  await t.prop(
    [astralValue(), escapeFlags(), offsets()],
    async (value, flags, cuts) => {
      const pieces = await outputOf(splitAt(escapePairs(JSON.stringify(value), flags), cuts), [parser(), stringer()]);
      return encodesAlone(pieces) && survivesUtf8(pieces.join('')) && same(JSON.parse(pieces.join('')), value);
    },
    {numRuns: 200},
    'stringer pieces keep each pair whole and escape lone halves'
  );
  await t.prop(
    [
      astralValue(),
      escapeFlags(),
      fc.array(fc.constantFrom(0, 1, 2), {minLength: 1, maxLength: 8}),
      fc.array(astralCommentBody(), {minLength: 1, maxLength: 8}),
      offsets()
    ],
    async (value, flags, kinds, bodies, cuts) => {
      const text = decorate(escapePairs(JSON.stringify(value, null, 1), flags), kinds, bodies),
        pieces = await outputOf(splitAt(text, cuts), [jsoncParser(), jsoncStringer()]);
      return encodesAlone(pieces) && survivesUtf8(pieces.join(''));
    },
    {numRuns: 200},
    'jsonc stringer pieces keep each pair whole and escape lone halves'
  );
});

// exact only while astralUnit holds no U+007F-U+009F, which the stringer escapes and JSON.stringify does not
test('disassembler → stringer writes what JSON.stringify writes', async t => {
  await t.prop(
    [astralValue()],
    value => {
      const write = stringer();
      let text = '';
      for (const token of disassembler()(value)) {
        const piece = write(token);
        if (piece !== none) text += piece;
      }
      const tail = write(none);
      if (tail !== none) text += tail;
      return text === JSON.stringify(value);
    },
    {numRuns: 200},
    'the same text, lone halves escaped'
  );
});

test('parser: byte boundaries inside UTF-8 sequences do not change the value', async t => {
  for (const [name, factory] of [
    ['parser', parser],
    ['jsonc parser', jsoncParser]
  ]) {
    await t.prop(
      [json(), offsets()],
      async (value, cuts) => same(assembled(await tokensOf(splitAt(Buffer.from(JSON.stringify(value)), cuts), factory)), value),
      {numRuns: 100},
      `${name}: assembled value equals the original`
    );
  }
});

// a small key alphabet, so a listed key often meets a property
const listedKey = () => fc.constantFrom('a', 'b', 'c', '0', '1');
const {keyed} = fc.letrec(tie => ({
  keyed: fc.oneof(
    {depthSize: 'small'},
    fc.integer(),
    fc.string(),
    fc.boolean(),
    fc.constant(null),
    fc.array(tie('keyed'), {maxLength: 3}),
    fc.dictionary(listedKey(), tie('keyed'), {maxKeys: 4})
  )
}));
const replacerList = () => fc.array(fc.oneof(listedKey(), fc.constantFrom(0, 1, '__proto__')), {maxLength: 6});

test('disassembler with an array replacer writes what JSON.stringify writes', async t => {
  await t.prop(
    [keyed, replacerList()],
    (value, replacer) => {
      const write = stringer();
      let text = '';
      for (const token of disassembler({replacer})(value)) {
        const piece = write(token);
        if (piece !== none) text += piece;
      }
      const tail = write(none);
      if (tail !== none) text += tail;
      return text === JSON.stringify(value, replacer);
    },
    {numRuns: 300},
    'keys in the list order, read through the prototype'
  );
});

// Documents generated from JSON's grammar, not from JSON.stringify, which writes one
// spelling of each value. Swarm testing: each run draws its own weights over the
// spellings, so rare forms meet each other. Each document comes with a JSONC twin:
// the same text with comments where whitespace may go and trailing commas.
const spellings = () =>
  fc.record({
    ws: fc.nat(3),
    escape: fc.nat(3),
    unicode: fc.nat(3),
    astral: fc.nat(3),
    fraction: fc.nat(3),
    exponent: fc.nat(3),
    comment: fc.nat(3),
    trailing: fc.nat(3)
  });

const textsOf = weights => {
  const pick = entries => fc.oneof(...entries.filter(([, weight]) => weight > 0).map(([arbitrary, weight]) => ({arbitrary, weight})));
  const twin = text => text.map(s => [s, s]);
  const anyCase = s => fc.boolean().map(upper => (upper ? s.toUpperCase() : s));
  const blank = weights.ws ? fc.string({unit: fc.constantFrom(' ', '\t', '\n', '\r'), maxLength: weights.ws}) : fc.constant('');
  const commentBody = fc.string({unit: fc.constantFrom('a', ' ', '*', '/', '\u{1F600}'), maxLength: 6}).filter(s => !s.includes('*/'));
  const comment = pick([
    [fc.constant(''), 3],
    [commentBody.map(s => '/*' + s + '*/'), weights.comment],
    [commentBody.map(s => '//' + s + '\n'), weights.comment]
  ]);
  const ws = fc.tuple(blank, comment, blank).map(([a, c, b]) => [a + b, a + c + b]);
  const unit = pick([
    [fc.constantFrom('a', 'Z', '0', ' ', '/', '\u007f', 'é', '字'), 4],
    [fc.constantFrom('\\"', '\\\\', '\\/', '\\b', '\\f', '\\n', '\\r', '\\t'), weights.escape],
    [
      fc
        .constantFrom('0041', '0000', '001f', '00e9', '0022', '005c', '002f', 'feff', 'd83d', 'de00')
        .chain(anyCase)
        .map(h => '\\u' + h),
      weights.unicode
    ],
    [fc.constantFrom('\u{1F600}', '\u{10FFFF}'), weights.astral],
    [fc.tuple(anyCase('d83d'), anyCase('de00')).map(([h, l]) => '\\u' + h + '\\u' + l), weights.astral]
  ]);
  const string = fc.array(unit, {maxLength: 8}).map(units => '"' + units.join('') + '"');
  const digits = (minLength, maxLength) => fc.string({unit: fc.constantFrom(...'0123456789'), minLength, maxLength});
  const number = fc
    .tuple(
      fc.constantFrom('', '-'),
      fc.oneof(
        fc.constant('0'),
        fc.tuple(fc.constantFrom(...'123456789'), digits(0, 4)).map(([a, b]) => a + b)
      ),
      pick([
        [fc.constant(''), 3],
        [digits(1, 4).map(d => '.' + d), weights.fraction]
      ]),
      pick([
        [fc.constant(''), 3],
        [fc.tuple(fc.constantFrom('e', 'E'), fc.constantFrom('', '+', '-'), digits(1, 3)).map(parts => parts.join('')), weights.exponent]
      ])
    )
    .map(parts => parts.join(''));
  const trailing = pick([
    [fc.constant(''), 3],
    [ws.map(([, w]) => ',' + w), weights.trailing]
  ]);
  const container = (open, close, items) =>
    fc
      .tuple(ws, items, trailing)
      .map(([w, list, comma]) =>
        list.length
          ? [open + list.map(([json]) => json).join(',') + close, open + list.map(([, jsonc]) => jsonc).join(',') + comma + close]
          : [open + w[0] + close, open + w[1] + close]
      );
  const {value} = fc.letrec(tie => ({
    value: fc.oneof({depthSize: 'small', maxDepth: 4}, twin(number), twin(string), twin(fc.constantFrom('true', 'false', 'null')), tie('array'), tie('object')),
    array: container(
      '[',
      ']',
      fc.array(
        fc.tuple(ws, tie('value'), ws).map(([a, v, b]) => [a[0] + v[0] + b[0], a[1] + v[1] + b[1]]),
        {maxLength: 4}
      )
    ),
    object: container(
      '{',
      '}',
      fc
        .array(fc.tuple(ws, string, ws, ws, tie('value'), ws), {maxLength: 4})
        .map(entries => entries.map(([a, k, b, c, v, d]) => [a[0] + k + b[0] + ':' + c[0] + v[0] + d[0], a[1] + k + b[1] + ':' + c[1] + v[1] + d[1]]))
    )
  }));
  return fc.tuple(ws, value, ws).map(([a, v, b]) => [a[0] + v[0] + b[0], a[1] + v[1] + b[1]]);
};
const grammarTexts = () => spellings().chain(textsOf);

// every chunk size up to 12, and a random set of cuts
const splitsOf = (text, cuts) => [[text], ...Array.from({length: Math.min(text.length, 12)}, (_, i) => chunksOf(text, i + 1)), splitAt(text, cuts)];

const outcomeOf = async (chunks, factory) => {
  try {
    return {ok: true, value: JSON.stringify(assembled(await tokensOf(chunks, factory)))};
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return {ok: false};
  }
};
const nativeOutcome = text => {
  try {
    return {ok: true, value: JSON.stringify(JSON.parse(text))};
  } catch {
    return {ok: false};
  }
};
const sameOutcome = (a, b) => a.ok === b.ok && a.value === b.value;

test('parser: documents generated from the grammar parse as JSON.parse parses them', async t => {
  await t.prop(
    [grammarTexts(), offsets()],
    async ([json], cuts) => {
      const expected = nativeOutcome(json),
        whole = coalesce(await tokensOf([json], parser));
      for (const chunks of splitsOf(json, cuts)) {
        if (!sameOutcome(await outcomeOf(chunks, parser), expected)) return false;
        if (!same(coalesce(await tokensOf(chunks, parser)), whole)) return false;
      }
      return true;
    },
    {numRuns: 200},
    'the value and the streamed tokens at every split'
  );
  await t.prop(
    [grammarTexts(), offsets()],
    async ([json, jsonc], cuts) => {
      const expected = nativeOutcome(json);
      for (const chunks of splitsOf(jsonc, cuts)) {
        if (!sameOutcome(await outcomeOf(chunks, jsoncParser), expected)) return false;
      }
      return true;
    },
    {numRuns: 200},
    'jsonc: comments and trailing commas leave the value of the plain text'
  );
});

const textOutcome = async (chunks, stages) => {
  try {
    return {ok: true, value: (await outputOf(chunks, stages)).join('')};
  } catch {
    return {ok: false};
  }
};

test('jsonc parser → stringer: JSONC comes out as the plain JSON', async t => {
  await t.prop(
    [grammarTexts(), fc.boolean(), fc.boolean(), offsets()],
    async ([json, jsonc], streamCommas, useValues, cuts) =>
      sameOutcome(
        await textOutcome(splitAt(jsonc, cuts), [jsoncParser({streamCommas}), stringer({useValues})]),
        await textOutcome([json], [parser(), stringer({useValues})])
      ),
    {numRuns: 200},
    'whitespace, comment, and comma tokens leave no trace'
  );
});

test('stringers: a sequence of values stays a sequence of the same values', async t => {
  const flag = fc.boolean(),
    options = fc.record({useKeyValues: flag, useStringValues: flag, useNumberValues: flag});
  await t.prop(
    [fc.array(fc.oneof(fc.integer(), json()), {maxLength: 6}), options, flag, offsets()],
    async (values, useOptions, streamWhitespace, cuts) => {
      // the stringers escape U+007F-U+009F, and JSON.stringify does not
      const text = values
          .map(value => JSON.stringify(value))
          .join(' ')
          .replace(/[\x7f-\x9f]/g, ch => '\\u00' + ch.charCodeAt(0).toString(16)),
        chunks = splitAt(text, cuts),
        jsonText = (await outputOf(chunks, [parser({jsonStreaming: true}), stringer(useOptions)])).join(''),
        jsoncText = (await outputOf(chunks, [jsoncParser({jsonStreaming: true, streamWhitespace}), jsoncStringer(useOptions)])).join(''),
        expected = await tokensOf([text], parser, {jsonStreaming: true, streamValues: false});
      for (const output of [jsonText, jsoncText]) {
        if (!same(await tokensOf([output], parser, {jsonStreaming: true, streamValues: false}), expected)) return false;
      }
      return !streamWhitespace || jsoncText === text;
    },
    {numRuns: 200},
    'no two values merge, and JSONC keeps the whitespace as it came'
  );
});

// JSONC by its grammar: comments and commas before a closer go, and JSON.parse judges the rest
const jsoncToJson = text => {
  const lexemes = text.match(/"(?:[^"\\]|\\[^])*"|\/\/[^\n\r]*|\/\*[^]*?\*\/|[ \t\n\r]+|[^]/g) || [],
    isBlank = lexeme => /^(?:[ \t\n\r]|\/[/*])/.test(lexeme),
    solid = lexemes.filter(lexeme => !isBlank(lexeme));
  let index = 0;
  return lexemes
    .map(lexeme => {
      if (isBlank(lexeme)) return ' ';
      const previous = solid[index - 1],
        next = solid[++index];
      return lexeme === ',' && /^[\]}]$/.test(next) && !/^[[{,]$/.test(previous) ? '' : lexeme;
    })
    .join('');
};

const edits = () =>
  fc.array(fc.record({at: fc.nat(), remove: fc.nat(3), insert: fc.constantFrom('', ...'{}[],:"\\01-+.eEtnux /*\n\r', '//', '/*', '*/', '\x01', 'é')}), {
    minLength: 1,
    maxLength: 3
  });
const edited = (text, changes) => {
  for (const {at, remove, insert} of changes) {
    const i = at % (text.length + 1);
    text = text.slice(0, i) + insert + text.slice(i + remove);
  }
  return text;
};

const verdictOf = async (chunks, factory) => {
  try {
    await outputOf(chunks, [factory()]);
    return true;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return false;
  }
};

for (const [name, index, reference, parse, verify] of [
  ['json', 0, nativeOutcome, parser, verifier],
  ['jsonc', 1, text => nativeOutcome(jsoncToJson(text)), jsoncParser, jsoncVerifier]
]) {
  test(`${name}: a mutated document is accepted or rejected as the reference does`, async t => {
    await t.prop(
      [grammarTexts(), edits(), offsets()],
      async (texts, changes, cuts) => {
        const text = edited(texts[index], changes),
          expected = reference(text);
        for (const chunks of [[text], chunksOf(text, 1), splitAt(text, cuts)]) {
          if (!sameOutcome(await outcomeOf(chunks, parse), expected)) return false;
          if ((await verdictOf(chunks, verify)) !== expected.ok) return false;
        }
        return true;
      },
      {numRuns: 300},
      'the parser and the verifier agree with it, and so does the value, at every split'
    );
  });
}

const everySequence = function* (lexemes, maxLength, prefix = []) {
  if (prefix.length) yield prefix;
  if (prefix.length === maxLength) return;
  for (const lexeme of lexemes) yield* everySequence(lexemes, maxLength, [...prefix, lexeme]);
};

// synchronous, without streams: there are too many texts for a pipeline each
const rawOutcome = (chunks, factory) => {
  const stage = factory(),
    tokens = [];
  try {
    for (const chunk of [...chunks, none]) {
      const output = stage(chunk);
      if (isMany(output)) tokens.push(...getManyValues(output));
      else if (output !== none) tokens.push(output);
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return {ok: false};
  }
  return {ok: true, value: JSON.stringify(assembled(tokens))};
};

const jsonLexemes = ['{', '}', '[', ']', ',', ':', '"a"', '1'];
for (const [name, lexemes, reference, parse, verify] of [
  ['json', jsonLexemes, nativeOutcome, jsonParser, jsonVerifier],
  ['jsonc', [...jsonLexemes, '/**/'], text => nativeOutcome(jsoncToJson(text)), rawJsoncParser, rawJsoncVerifier]
]) {
  test(`${name}: every short sequence of lexemes is accepted or rejected as the reference does`, t => {
    const wrong = [];
    for (const sequence of everySequence(lexemes, 5)) {
      const text = sequence.join(''),
        expected = reference(text);
      for (const chunks of [[text], sequence]) {
        if (!sameOutcome(rawOutcome(chunks, parse), expected)) wrong.push(['parser', ...chunks]);
        if (rawOutcome(chunks, verify).ok !== expected.ok) wrong.push(['verifier', ...chunks]);
      }
    }
    t.deepEqual(wrong.slice(0, 10), [], 'the parser and the verifier agree with it, whole and lexeme by lexeme');
  });
}

// a document that can repeat a key, which JSON.parse would collapse: an array is {items}, an object is {entries}
const documents = () =>
  fc.letrec(tie => ({
    node: fc.oneof({maxDepth: 3}, tie('leaf'), tie('array'), tie('object')),
    leaf: fc.oneof(fc.constant(null), fc.boolean(), fc.integer(), fc.string({maxLength: 3})),
    array: fc.array(tie('node'), {maxLength: 3}).map(items => ({items})),
    object: fc.array(fc.tuple(fc.constantFrom('a', 'b', 'c'), tie('node')), {maxLength: 4}).map(entries => ({entries}))
  })).object;

const isContainer = node => node !== null && typeof node == 'object';

const textOf = node => {
  if (!isContainer(node)) return JSON.stringify(node);
  if (node.items) return '[' + node.items.map(textOf).join(',') + ']';
  return '{' + node.entries.map(([key, value]) => JSON.stringify(key) + ':' + textOf(value)).join(',') + '}';
};

const childPath = (path, key) => (path ? path + '.' + key : '' + key);

// ignore and replace drop or swap the matched values; filter keeps them with their envelope
const expectedEdit = (root, target, kind, once) => {
  let done = false;
  const matches = path => {
    if (done || (path !== target && !path.startsWith(target + '.'))) return false;
    done = once;
    return true;
  };
  const edit = (node, path) => {
    if (matches(path))
      return kind === 'ignore' ? [] : kind === 'replace' ? [null] : [once && isContainer(node) ? (node.items ? {items: []} : {entries: []}) : node];
    if (!isContainer(node)) return kind === 'filter' ? [] : [node];
    if (node.items) {
      const items = node.items.flatMap((item, i) => edit(item, childPath(path, i)));
      return kind === 'filter' && !items.length ? [] : [{items}];
    }
    const entries = node.entries.flatMap(([key, value]) => edit(value, childPath(path, key)).map(kept => [key, kept]));
    return kind === 'filter' && !entries.length ? [] : [{entries}];
  };
  return edit(root, '').map(textOf).join('');
};

const editedText = (chunks, stage) =>
  new Promise((resolve, reject) => {
    const out = [],
      pipeline = chain([Readable.from(chunks), parser(), stage, stringer()]);
    pipeline.on('data', text => out.push(text));
    pipeline.on('error', reject);
    pipeline.on('end', () => resolve(out.join('')));
  });

test('filters: the edited stream is the expected document', async t => {
  const stages = {ignore: options => ignore(options), replace: options => replace({...options, replacement: null}), filter: options => filter(options)};
  await t.prop(
    [
      documents(),
      fc.array(fc.constantFrom('a', 'b', 'c', '0', '1'), {minLength: 1, maxLength: 3}).map(parts => parts.join('.')),
      fc.constantFrom('ignore', 'replace', 'filter'),
      fc.boolean(),
      offsets()
    ],
    async (root, target, kind, once, cuts) => {
      const text = textOf(root);
      return (await editedText(splitAt(text, cuts), stages[kind]({filter: target, once}))) === expectedEdit(root, target, kind, once);
    },
    {numRuns: 500},
    'repeated keys and once, at every split'
  );
});

test('filter: matches in separate top-level values keep their own parents', async t => {
  await t.prop(
    [fc.array(keyed, {minLength: 2, maxLength: 5}), fc.boolean(), fc.boolean(), offsets()],
    async (values, arrays, acceptObjects, cuts) => {
      const input = values.map(value => JSON.stringify(arrays ? [value, 0] : {a: value, b: 0})).join('\n');
      const output = await outputOf(splitAt(input, cuts), [parser({jsonStreaming: true}), filter({filter: arrays ? '0' : 'a', acceptObjects}), streamValues()]);
      return same(
        output,
        values.map((value, key) => ({key, value: arrays ? [value] : {a: value}}))
      );
    },
    {numRuns: 100},
    'one filtered object or array per input value'
  );
});

// the items of the arrays in a top-level object, with the property that holds them
const streamItems = streamBase({
  level: 2,
  first(token) {
    if (token.name !== 'startObject') throw new SyntaxError('Top-level value should be an object.');
  },
  push(asm, discard) {
    if (!Array.isArray(asm.current) || !asm.current.length) return none;
    const value = asm.current.pop();
    return discard ? none : {key: asm.path[0], value};
  }
});

// above the level of streamItems only the key counts: the rest holds what came before
const viewOf = asm => JSON.stringify(asm.depth === 1 && asm.key !== null ? [asm.key] : [asm.depth, asm.key, asm.current]);

// the first answer that is not undefined decides, for the whole item
const firstAnswer = (opening, tokens, decide) => {
  const asm = new Assembler();
  for (const token of opening) asm.consume(token);
  for (const token of tokens) {
    const answer = decide(viewOf(asm.consume(token)));
    if (answer !== undefined) return answer;
  }
  return undefined;
};

// from the text, so a repeated key stays; the space ends a number
const packedTokens = node => {
  const tokens = jsonParser({streamValues: false})(textOf(node) + ' ');
  return isMany(tokens) ? getManyValues(tokens) : [tokens];
};
const startObject = {name: 'startObject'},
  startArray = {name: 'startArray'};
const keyToken = value => ({name: 'keyValue', value});

const itemOf = ([key, node]) => ({key, value: JSON.parse(textOf(node))});

// how each streamer reads a document's values: its input, and the tokens before an item that the filter doesn't judge and does
const streamers = {
  streamObject: {streamer: streamObject, input: textOf, opening: [startObject], prefix: key => [keyToken(key)]},
  streamArray: {
    streamer: streamArray,
    input: ({entries}) => textOf({items: entries.map(([, node]) => node)}),
    opening: [startArray],
    prefix: () => []
  },
  streamValues: {streamer: streamValues, input: ({entries}) => entries.map(([, node]) => textOf(node)).join(' '), opening: [], prefix: () => []}
};

test('streamers: true accepts, false rejects, and undefined asks again', async t => {
  const answers = () => fc.func(fc.constantFrom(true, false, undefined, undefined, undefined));
  for (const [name, {streamer, input, opening, prefix}] of Object.entries(streamers)) {
    await t.prop(
      [documents(), answers(), fc.boolean(), offsets()],
      async (root, decide, includeUndecided, cuts) => {
        const expected = root.entries
          .map(([key, node], i) => [name === 'streamObject' ? key : i, node])
          .filter(([key, node]) => firstAnswer(opening, [...prefix(key), ...packedTokens(node)], decide) ?? includeUndecided)
          .map(itemOf);
        const stage = streamer({objectFilter: asm => decide(viewOf(asm)), includeUndecided});
        return same(await outputOf(splitAt(input(root), cuts), [parser({jsonStreaming: true}), stage]), expected);
      },
      {numRuns: 300},
      name
    );
  }

  await t.prop(
    [documents(), answers(), fc.boolean(), offsets()],
    async (root, decide, includeUndecided, cuts) => {
      const expected = root.entries.flatMap(([key, node]) => {
        const answer = firstAnswer([startObject], [keyToken(key)], decide);
        return (node?.items ?? [])
          .filter(item => answer ?? firstAnswer([startObject, keyToken(key), startArray], packedTokens(item), decide) ?? includeUndecided)
          .map(item => itemOf([key, item]));
      });
      const stage = streamItems({objectFilter: asm => decide(viewOf(asm)), includeUndecided});
      return same(await outputOf(splitAt(textOf(root), cuts), [parser(), stage]), expected);
    },
    {numRuns: 300},
    'a custom streamer at level 2'
  );
});
