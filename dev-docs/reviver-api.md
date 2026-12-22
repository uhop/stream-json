# The reviver's `this` and `context`

The `JSON.parse()` reviver gained `this` binding and a third `context` parameter. We implement a scaled-down version: `this` binding only, no `context`.

See: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/parse

## How it works

`src/core/assembler.js` &mdash; `_saveValueWithReviver` now calls `reviver.call(container, key, value)`:

- **Object properties:** `this` = partially assembled containing object.
- **Array elements:** `this` = the array.
- **Root primitives:** `this` = `{'': value}`, key = `''`.
- **Root objects/arrays:** `this` = `{'': value}`, key = `''`. The reviver can transform or replace the root value.

Also: `stringValue` is aliased to `_saveValue` on the prototype. When a reviver is active, both are swapped to `_saveValueWithReviver`.

## Deviations from spec

1. **`this` is partially assembled.** Node's `JSON.parse` gives the reviver a fully assembled containing object. Ours has only the properties seen so far. Intentional for streaming performance.
2. **No `context` parameter.** The spec passes `{source}` with raw text for primitives. We omit it — adding it later is backward-compatible.

## Not done

- The `reviver` type in `src/core/assembler.d.ts` is `(key: string, value: any) => any`, with no `this` parameter. Callers that use `this` in TypeScript declare it themselves.
