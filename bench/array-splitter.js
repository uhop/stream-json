import chain from 'stream-chain';
import {Readable} from 'node:stream';

import parser from '../src/parser.js';
import {streamArray} from '../src/streamers/stream-array.js';
import arraySplitter from '../src/utils/array-splitter.js';

// ~100KB array (1000 items) in 16KB chunks
const items = [];
for (let i = 0; i < 1000; ++i) {
  items.push({
    id: i,
    name: `item-${i}-${'x'.repeat(20)}`,
    active: i % 2 === 0,
    score: i * 1.5,
    tags: ['alpha', 'beta', 'gamma'],
    nested: {x: i, y: i * 2, label: `nested-${i}`}
  });
}
const text = JSON.stringify(items),
  chunks = [];
for (let i = 0; i < text.length; i += 1 << 14) chunks.push(text.slice(i, i + (1 << 14)));

const drain = pipeline =>
  new Promise((resolve, reject) => {
    pipeline.on('data', () => {});
    pipeline.on('end', resolve);
    pipeline.on('error', reject);
  });

export default {
  async ['parser + streamArray'](n) {
    for (let i = 0; i < n; ++i) {
      await drain(chain([Readable.from(chunks), parser({streamValues: false}), streamArray()]));
    }
  },
  async ['arraySplitter'](n) {
    for (let i = 0; i < n; ++i) {
      await drain(chain([Readable.from(chunks), arraySplitter()]));
    }
  }
};
