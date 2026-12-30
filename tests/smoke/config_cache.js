// Run with: node tests/smoke/config_cache.js  (no DB)
// Regression: right after boot no invalidation has happened yet, and the caches must
// still fill. They did not, which left the word filter empty until a word was changed.
process.env.OREO_CONFIG_CACHE_TTL_MS = '30000'; // tests/run.js disables the cache, this test needs it

const assert = require('node:assert/strict');
const db = require('../../src/db');

let selects = 0;
db.getPool = () => ({
  execute: async (sql) => {
    selects++;
    return sql.includes('bad_words') ? [[{ word: 'badword' }]] : [[{ captcha_enabled: 1 }]];
  },
});

const config = require('../../src/config');

async function main() {
  const words = await config.getNormalizedBadWords('1');
  assert.deepEqual(words.map((w) => w.word), ['badword'], 'word filter works on the first read after boot');

  selects = 0;
  await config.getCaptchaEnabled('1');
  await config.getCaptchaEnabled('1');
  assert.equal(selects, 1, 'second guild row read comes from the cache');

  // An invalidation during a fetch must still keep the stale row out of the cache.
  const racing = config.getCaptchaEnabled('2');
  config.invalidateGuildRowCache('2');
  await racing;
  selects = 0;
  await config.getCaptchaEnabled('2');
  assert.equal(selects, 1, 'a fetch that raced an invalidation is not cached');

  console.log('OK: config cache smoke test passed');
}

main().catch((err) => {
  console.error('FAIL', err);
  process.exit(1);
});
