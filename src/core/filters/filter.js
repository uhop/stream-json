// @ts-self-types="./filter.d.ts"

import {filterBase, makeStackDiffer} from './filter-base.js';
const filter = options => {
  const specialAction = options?.acceptObjects ? 'accept' : 'accept-token',
    stackDiffer = makeStackDiffer();
  return filterBase({
    specialAction,
    // An unmatched root has no opening transition to close parents left over from the previous document.
    flushOnRootEnd: true,
    transition(stack, chunk, action, options, keyLevel) {
      // an accepted object/array passes through whole, its end token included: do not track it as open
      return stackDiffer(stack, action === 'accept' ? null : chunk, options, keyLevel);
    }
  })(options);
};

filter.filter = filter;

export default filter;
export {filter};
