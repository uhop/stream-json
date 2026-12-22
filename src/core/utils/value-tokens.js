// @ts-self-types="./value-tokens.d.ts"

// the tokens that open a value, or carry a whole one
const valueTokens = {
  startObject: 1,
  startArray: 1,
  startString: 1,
  startNumber: 1,
  nullValue: 1,
  trueValue: 1,
  falseValue: 1,
  stringValue: 1,
  numberValue: 1
};

export default valueTokens;
