// Run with: node --env-file=.env tests/smoke/report_guards.js  (needs MySQL)
// Actions taken through a report must respect the same target rules as the slash commands.
const assert = require('node:assert/strict');
const { getPool } = require('../../src/db');
const reports = require('../../src/reports');
const report = require('../../src/interactions/report');

const GUILD = '999999999999999970';
const MOD = '999999999999999971';
const TARGET = '999999999999999972';
const OWNER = '999999999999999973';
const MOD_ROLE = '999999999999999974';

const rank = (position) => ({ position, comparePositionTo: (other) => position - other.position });

// Resolves a fresh report against a target of the given rank and returns what happened.
async function resolve({ action, targetRank, inGuild = true }) {
  const reportId = await reports.createReport({
    guildId: GUILD, reporterId: OWNER, reportedUserId: TARGET, reason: 'smoke', evidenceUrl: null,
  });
  const done = [];
  const replies = [];
  const user = { id: TARGET, tag: 'target#0001', displayAvatarURL: () => 'https://example.com/a.png' };
  const target = {
    id: TARGET, user, moderatable: true, kickable: true, bannable: true,
    roles: { highest: rank(targetRank) },
    timeout: async () => done.push('timeout'),
    kick: async () => done.push('kick'),
  };
  const guild = {
    id: GUILD,
    ownerId: OWNER,
    members: { fetch: async () => (inGuild ? target : null), ban: async () => done.push('ban') },
    channels: { fetch: async () => null },
  };
  const fields = { duration: '10m', reason: 'smoke' };

  await report.dispatch({
    customId: `report:modal-resolve:${reportId}:${action}`,
    isButton: () => false,
    isStringSelectMenu: () => false,
    isModalSubmit: () => true,
    guildId: GUILD,
    guild,
    user: { id: MOD, tag: 'mod#0001', displayAvatarURL: () => 'https://example.com/m.png' },
    member: { id: MOD, guild, roles: { highest: rank(5), cache: new Map([[MOD_ROLE, true]]) } },
    client: { user: { id: '1' }, users: { fetch: async () => user } },
    channel: null,
    fields: { getTextInputValue: (name) => fields[name] },
    deferReply: async () => {},
    editReply: async (payload) => { replies.push(payload.content); },
    followUp: async () => {},
  });
  const { status } = await reports.getReport(reportId);
  return { done, status, reply: replies.at(-1) };
}

async function main() {
  const pool = getPool();
  await pool.execute('INSERT IGNORE INTO guilds (guild_id) VALUES (?)', [GUILD]);
  await pool.query('DELETE FROM infractions WHERE guild_id = ?', [GUILD]);
  await pool.query('DELETE FROM role_permissions WHERE guild_id = ?', [GUILD]);
  // Owner tier so that kick and ban get past the tier check.
  await pool.execute("INSERT INTO role_permissions (guild_id, role_id, permission) VALUES (?, ?, 'owner')", [GUILD, MOD_ROLE]);

  for (const action of ['timeout', 'kick', 'ban', 'warn']) {
    const blocked = await resolve({ action, targetRank: 5 });
    assert.deepEqual(blocked.done, [], `${action}: equal rank is not punished`);
    assert.equal(blocked.status, 'open', `${action}: report stays open`);
    assert.match(blocked.reply, /höhere|höherer/, `${action}: moderator learns why`);
  }
  const [cases] = await pool.query('SELECT id FROM infractions WHERE guild_id = ?', [GUILD]);
  assert.equal(cases.length, 0, 'blocked actions write no case');

  const allowed = await resolve({ action: 'timeout', targetRank: 1 });
  assert.deepEqual(allowed.done, ['timeout'], 'lower rank can be timed out');
  assert.equal(allowed.status, 'resolved');

  const left = await resolve({ action: 'ban', targetRank: 1, inGuild: false });
  assert.deepEqual(left.done, ['ban'], 'a user who left can still be banned');

  await pool.query('DELETE FROM guilds WHERE guild_id = ?', [GUILD]);
  console.log('OK: report guards smoke test passed');
  process.exit(0);
}

main().catch((err) => {
  console.error('FAIL', err);
  process.exit(1);
});
