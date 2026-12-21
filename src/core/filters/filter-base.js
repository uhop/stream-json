// @ts-self-types="./filter-base.d.ts"

import {flushable, many, none, stop, isMany, getManyValues} from 'stream-chain/core';

import PathMatcher from '../utils/path-matcher.js';
import DEFAULT_MAX_DEPTH from '../utils/max-depth.js';

const checkableTokens = {
    startObject: 1,
    startArray: 1,
    startString: 1,
    startNumber: 1,
    nullValue: 1,
    trueValue: 1,
    falseValue: 1,
    stringValue: 1,
    numberValue: 1
  },
  stopTokens = {
    startObject: 'endObject',
    startArray: 'endArray',
    startString: 'endString',
    startNumber: 'endNumber'
  },
  optionalTokens = {endString: 'stringValue', endNumber: 'numberValue'};

const defaultFilter = () => true;

// in place: combineManyMut would wrap the same values in a new Many on every token
const appendToken = (tokens, chunk) => {
  if (tokens === none) return chunk;
  if (isMany(tokens)) {
    getManyValues(tokens).push(chunk);
    return tokens;
  }
  return many([tokens, chunk]);
};

/** @type {any} */
const filterBase =
  (
    /** @type {import('./filter-base.d.ts').FilterBaseConfig} */ {
      specialAction = 'accept',
      defaultAction = 'ignore',
      nonCheckableAction = 'process-key',
      transition
    } = {}
  ) =>
  (/** @type {import('./filter-base.d.ts').FilterBaseOptions=} */ options) => {
    const once = options?.once,
      separator = options?.pathSeparator || '.',
      maxDepth = options?.maxDepth ?? DEFAULT_MAX_DEPTH;
    // the filter as authored: a string or a RegExp is matched by PathMatcher, never called
    /** @type {((stack: any[], chunk?: any) => boolean) | string | RegExp} */
    let filter = defaultFilter;
    let streamKeys = false,
      mirrorStreamKeys = true;
    if (options) {
      if (typeof options.filter == 'function' || typeof options.filter == 'string' || options.filter instanceof RegExp) {
        filter = options.filter;
      }
      if ('streamValues' in options) {
        streamKeys = options.streamValues;
        mirrorStreamKeys = false;
      }
      if ('streamKeys' in options) {
        streamKeys = options.streamKeys;
        mirrorStreamKeys = false;
      }
    }
    const sanitizedOptions = {...options, filter, streamKeys, separator},
      matcher = new PathMatcher(options?.filter, separator),
      // 'pass' never emits again; a transition still owes its closers at the flush
      passToken = transition ? none : stop;
    let state = 'check',
      stack = [],
      depth = 0,
      previousToken = '',
      endToken = '',
      optionalToken = '',
      startTransition = false,
      matched = false,
      // after a once match: the next value takes its envelope from the transition, then the rest passes verbatim
      resync = false,
      // the shallowest level whose key arrived since the last transition: a repeated key is still a new property
      keyLevel = Infinity;
    const callTransition = (chunk, action) => {
        const result = transition(stack, chunk, action, sanitizedOptions, keyLevel);
        keyLevel = Infinity;
        return result || none;
      },
      passRest = () => {
        if (!transition) return 'all';
        resync = true;
        return 'check';
      },
      setKey = key => {
        const level = stack.length - 1;
        stack[level] = key;
        if (level < keyLevel) keyLevel = level;
      };
    return flushable(chunk => {
      // the flush; in 'all' the tokens passed verbatim, closers included
      if (chunk === none) return transition && state !== 'all' ? transition([], null, 'flush', sanitizedOptions, keyLevel) : none;

      // process the optional value token (unfinished)
      if (optionalToken) {
        if (optionalToken === chunk.name) {
          /** @type {any} */
          let returnToken = none;
          switch (state) {
            case 'process-key':
              setKey(chunk.value);
              state = 'check';
              break;
            case 'accept-value':
              returnToken = chunk;
              state = once && matched ? 'pass' : 'check';
              break;
            default:
              state = once ? passRest() : 'check';
              break;
          }
          optionalToken = '';
          return returnToken;
        }
        optionalToken = '';
        state = once && matched ? (state === 'reject-value' ? passRest() : 'pass') : 'check';
      }

      /** @type {any} */
      let returnToken = none;

      recheck: for (;;) {
        // accept/reject tokens
        switch (state) {
          case 'process-key':
            if (chunk.name === 'endKey') optionalToken = 'keyValue';
            return none;
          case 'pass':
            return passToken;
          case 'all':
            return chunk;
          case 'accept':
          case 'reject':
            if (startTransition) {
              startTransition = false;
              returnToken = callTransition(chunk, state);
            }
            switch (chunk.name) {
              case 'startObject':
              case 'startArray':
                ++depth;
                break;
              case 'endObject':
              case 'endArray':
                --depth;
                break;
            }
            if (state === 'accept') {
              returnToken = appendToken(returnToken, chunk);
            }
            if (!depth) {
              if (once) {
                state = state === 'accept' ? 'pass' : passRest();
              } else {
                state = 'check';
              }
            }
            return returnToken;
          case 'accept-value':
          case 'reject-value':
            if (startTransition) {
              startTransition = false;
              returnToken = callTransition(chunk, state);
            }
            if (state === 'accept-value') {
              returnToken = appendToken(returnToken, chunk);
            }
            if (chunk.name === endToken) {
              // these states are entered only for an end token with an optional token
              optionalToken = optionalTokens[endToken];
              endToken = '';
            }
            return returnToken;
        }

        // update the last index in the stack
        if (typeof stack[stack.length - 1] == 'number') {
          // array
          switch (chunk.name) {
            case 'startObject':
            case 'startArray':
            case 'startString':
            case 'startNumber':
            case 'nullValue':
            case 'trueValue':
            case 'falseValue':
              ++stack[stack.length - 1];
              break;
            case 'numberValue':
              if (previousToken !== 'endNumber') ++stack[stack.length - 1];
              break;
            case 'stringValue':
              if (previousToken !== 'endString') ++stack[stack.length - 1];
              break;
          }
        } else {
          if (chunk.name === 'keyValue') setKey(chunk.value);
        }
        previousToken = chunk.name;

        // check the token
        let action = nonCheckableAction;
        if (checkableTokens[chunk.name] === 1) {
          if (stack.length > maxDepth) throw new RangeError(`filter: JSON nesting depth exceeds maxDepth (${maxDepth})`);
          if (resync) {
            state = 'all';
            return appendToken(callTransition(chunk, defaultAction), chunk);
          }
          action = matcher.test(stack, chunk) ? specialAction : defaultAction;
        }

        endToken = stopTokens[chunk.name] || '';
        matched = action === specialAction;
        switch (action) {
          case 'process-key':
            if (chunk.name === 'startKey') {
              if (mirrorStreamKeys) sanitizedOptions.streamKeys = true; // replay keys in the forms received
              state = 'process-key';
              continue recheck;
            }
            break;
          case 'accept-token':
            if (endToken && optionalTokens[endToken]) {
              state = 'accept-value';
              startTransition = !!transition;
              continue recheck;
            }
            if (transition) returnToken = callTransition(chunk, action);
            returnToken = appendToken(returnToken, chunk);
            if (once && matched) state = 'pass';
            break;
          case 'accept':
            if (endToken) {
              state = optionalTokens[endToken] ? 'accept-value' : 'accept';
              startTransition = !!transition;
              continue recheck;
            }
            if (transition) returnToken = callTransition(chunk, action);
            returnToken = appendToken(returnToken, chunk);
            if (once) state = 'pass';
            break;
          case 'reject':
            if (endToken) {
              state = optionalTokens[endToken] ? 'reject-value' : 'reject';
              startTransition = !!transition;
              continue recheck;
            }
            if (transition) returnToken = callTransition(chunk, action);
            if (once) state = passRest();
            break;
          case 'pass':
            state = 'pass';
            continue recheck;
        }

        break;
      }

      // update the stack
      switch (chunk.name) {
        case 'startObject':
          matcher.extend(stack);
          stack.push(null);
          break;
        case 'startArray':
          matcher.extend(stack);
          stack.push(-1);
          break;
        case 'endObject':
        case 'endArray':
          stack.pop();
          break;
      }

      return returnToken;
    });
  };

const makeStackDiffer =
  (previousStack = []) =>
  (stack, chunk, options, keyLevel = Infinity) => {
    const returnTokens = [];

    // find the common part; a level whose key arrived anew differs even when the key repeats
    let commonLength = 0;
    for (
      const n = Math.min(stack.length, previousStack.length, keyLevel);
      commonLength < n && stack[commonLength] === previousStack[commonLength];
      ++commonLength
    );

    // close old objects
    for (let i = previousStack.length - 1; i > commonLength; --i) {
      returnTokens.push({name: typeof previousStack[i] == 'number' ? 'endArray' : 'endObject'});
    }

    // update the index
    if (commonLength < previousStack.length) {
      if (commonLength < stack.length) {
        const key = stack[commonLength];
        if (typeof key == 'string') {
          if (options?.streamKeys) {
            returnTokens.push({name: 'startKey'}, {name: 'stringChunk', value: key}, {name: 'endKey'});
          }
          returnTokens.push({name: 'keyValue', value: key});
        } else if (typeof key == 'number' && options?.skippedArrayValue) {
          for (let i = Math.max(0, previousStack[commonLength] + 1); i < key; ++i) {
            returnTokens.push(...options.skippedArrayValue);
          }
        }
        previousStack[commonLength] = key;
        ++commonLength;
      } else {
        returnTokens.push({name: typeof previousStack[commonLength] == 'number' ? 'endArray' : 'endObject'});
      }
    }

    // remove old elements
    previousStack.splice(commonLength);

    // open new objects
    for (let i = commonLength; i < stack.length; ++i) {
      const key = stack[i];
      previousStack.push(key);
      if (typeof key == 'number') {
        if (key >= 0) {
          returnTokens.push({name: 'startArray'});
          if (options?.skippedArrayValue) {
            for (let j = 0; j < key; ++j) {
              returnTokens.push(...options.skippedArrayValue);
            }
          }
        }
      } else if (typeof key == 'string') {
        returnTokens.push({name: 'startObject'});
        if (options?.streamKeys) {
          returnTokens.push({name: 'startKey'}, {name: 'stringChunk', value: key}, {name: 'endKey'});
        }
        returnTokens.push({name: 'keyValue', value: key});
      }
    }

    // save the stack
    switch (chunk?.name) {
      case 'startObject':
        previousStack.push(null);
        break;
      case 'startArray':
        previousStack.push(-1);
        break;
    }

    return many(returnTokens);
  };

filterBase.filterBase = filterBase;
filterBase.makeStackDiffer = makeStackDiffer;

export default filterBase;
export {filterBase, makeStackDiffer};
