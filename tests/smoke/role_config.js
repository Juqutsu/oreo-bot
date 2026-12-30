// Run with: node --env-file=.env tests/smoke/role_config.js  (needs MySQL)
// Join and verified roles live in the list columns only. The old single-role columns are
// moved into the lists at boot, so a removed role cannot come back through a fallback.
const assert = require('node:assert/strict');
const { getPool } = require('../../src/db');
const { ensureSchema } = require('../../src/schema');
const config = require('../../src/config');
const configCommand = require('../../src/commands/config');

const GUILD = '999999999999999960';
const A = '999999999999999961';
const B = '999999999999999962';
const C = '999999999999999963';

const KINDS = [
  { single: 'join_role_id', list: 'join_role_ids', get: 'getJoinRoleIds', set: 'setJoinRoleId', remove: 'removeJoinRoleId' },
  { single: 'verified_role_id', list: 'verified_role_ids', get: 'getVerifiedRoleIds', set: 'setVerifiedRoleId', remove: 'removeVerifiedRoleId' },
];

async function main() {
  // The automod switch had no effect: only /automod controls the filters.
  assert.ok(!JSON.stringify(configCommand.data.toJSON()).includes('"value":"automod"'), '/config offers no dead automod switch');

  const pool = getPool();
  await pool.execute('INSERT IGNORE INTO guilds (guild_id) VALUES (?)', [GUILD]);

  for (const k of KINDS) {
    const seed = async (single, list) => {
      await pool.query(`UPDATE guilds SET ${k.single} = ?, ${k.list} = ? WHERE guild_id = ?`, [single, list, GUILD]);
      config.invalidateGuildRowCache(GUILD);
      await ensureSchema();
    };

    await seed(A, null);
    assert.deepEqual(await config[k.get](GUILD), [A], `${k.single} is moved into the list with its exact id`);
    await config[k.remove](GUILD, A);
    assert.deepEqual(await config[k.get](GUILD), [], `${k.single}: a removed role stays removed`);

    await seed(A, `${B},${C}`);
    assert.deepEqual(await config[k.get](GUILD), [B, C], `${k.list} wins over the old column`);
    await config[k.remove](GUILD, B);
    await config[k.remove](GUILD, C);
    assert.deepEqual(await config[k.get](GUILD), [], `${k.single}: the old role does not reappear`);

    await seed(null, `${B},${C}`);
    await config[k.set](GUILD, A);
    assert.deepEqual(await config[k.get](GUILD), [A], `${k.set} takes effect when a list exists`);
  }

  await pool.query('DELETE FROM guilds WHERE guild_id = ?', [GUILD]);
  console.log('OK: role config smoke test passed');
  process.exit(0);
}

main().catch((err) => {
  console.error('FAIL', err);
  process.exit(1);
});
