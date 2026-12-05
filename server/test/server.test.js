'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(process.env.FF_TEST_TMP || os.tmpdir(), 'fftest-'));
const port = 5900 + (process.pid % 90);
const base = `http://127.0.0.1:${port}`;
let srv, owner;
let ipCounter = 1;
const freshIp = () => `203.0.113.${ipCounter++}`;

async function call(p, method = 'GET', body, token, ip = freshIp()) {
  const headers = { 'content-type': 'application/json', 'cf-connecting-ip': ip };
  if (token) headers.authorization = `Bearer ${token}`;
  const r = await fetch(base + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}

before(async () => {
  srv = spawn(process.execPath, ['--no-warnings', path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, FF_PORT: String(port), FF_HOST: '127.0.0.1', FF_DATA_DIR: dir, FF_INVITE_CODE: 'ABCDEFGH' }, stdio: 'ignore',
  });
  for (let i = 0; i < 100; i++) {
    try { await call('/api/health'); break; } catch { await new Promise((r) => setTimeout(r, 50)); }
  }
  const setupCode = fs.readFileSync(path.join(dir, 'SETUP_CODE.txt'), 'utf8').trim();
  owner = (await call('/api/setup', 'POST', { setupCode, username: 'owner', password: 'owner-password-1', kind: 'web' })).json;
});

after(async () => {
  srv.kill();
  await new Promise((r) => setTimeout(r, 200));
  fs.rmSync(dir, { recursive: true, force: true });
});

const signup = async (username) => (await call('/api/signup', 'POST', { inviteCode: 'ABCDEFGH', username, password: 'member-password-1', kind: 'web' })).json;

test('a device with a future clock cannot block later edits', async () => {
  await call('/api/sync/push', 'POST', { changes: [{ tbl: 'accounts', id: 101, ts: Date.now() + 365 * 86400e3, data: { balance: 111 } }] }, owner.token);
  await new Promise((r) => setTimeout(r, 5));
  const edit = await call('/api/sync/push', 'POST', { changes: [{ tbl: 'accounts', id: 101, ts: Date.now(), data: { balance: 222 } }] }, owner.token);
  assert.strictEqual(edit.json.applied, 1);
  const rows = (await call('/api/sync/pull?since=0', 'GET', null, owner.token)).json.records;
  assert.strictEqual(rows.find((r) => r.id === 101).data.balance, 222);
});

test('a non-ASCII invite code is refused, not a server error', async () => {
  const r = await call('/api/signup', 'POST', { inviteCode: 'ABCDEFGÉ', username: 'nope1', password: 'member-password-1' });
  assert.strictEqual(r.status, 403);
});

test('failed logins block the attacker but not the owner', async () => {
  const attacker = '198.51.100.7';
  let last;
  for (let i = 0; i < 11; i++) last = await call('/api/login', 'POST', { username: 'owner', password: 'wrong-password' }, null, attacker);
  assert.strictEqual(last.status, 429);
  const real = await call('/api/login', 'POST', { username: 'owner', password: 'owner-password-1', deviceNo: owner.deviceNo }, null, '198.51.100.8');
  assert.strictEqual(real.status, 200);
  owner = { ...owner, token: real.json.token };
});

test('a reset code works once and signs out the old sessions', async () => {
  const m = await signup('resetme');
  assert.strictEqual((await call('/api/admin/reset-code', 'POST', { username: 'resetme' }, m.token)).status, 403);
  const { code } = (await call('/api/admin/reset-code', 'POST', { username: 'resetme' }, owner.token)).json;
  assert.strictEqual((await call('/api/password/reset', 'POST', { username: 'resetme', code: 'WRONG', newPassword: 'brand-new-pass-1' })).status, 403);
  assert.strictEqual((await call('/api/password/reset', 'POST', { username: 'resetme', code, newPassword: 'brand-new-pass-1' })).status, 200);
  assert.strictEqual((await call('/api/me', 'GET', null, m.token)).status, 401);
  assert.strictEqual((await call('/api/password/reset', 'POST', { username: 'resetme', code, newPassword: 'another-pass-12' })).status, 403);
  assert.strictEqual((await call('/api/login', 'POST', { username: 'resetme', password: 'brand-new-pass-1' })).status, 200);
});

test('deleting an account removes its data and keeps shared photos', async () => {
  const a = await signup('leaver'), b = await signup('stayer');
  const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');
  const sha = require('node:crypto').createHash('sha256').update(png).digest('hex');
  for (const t of [a.token, b.token]) await fetch(`${base}/api/files/${sha}`, { method: 'PUT', headers: { authorization: `Bearer ${t}` }, body: png });
  await call('/api/sync/push', 'POST', { changes: [{ tbl: 'accounts', id: 7, ts: Date.now(), data: { name: 'x' } }] }, a.token);
  assert.strictEqual((await call('/api/account/delete', 'POST', { password: 'wrong' }, a.token)).status, 403);
  assert.strictEqual((await call('/api/account/delete', 'POST', { password: 'member-password-1' }, a.token)).status, 200);
  assert.strictEqual((await call('/api/me', 'GET', null, a.token)).status, 401);
  assert.strictEqual((await call('/api/login', 'POST', { username: 'leaver', password: 'member-password-1' })).status, 401);
  assert.ok(fs.existsSync(path.join(dir, 'files', sha)), 'photo still owned by another account');
  assert.strictEqual((await fetch(`${base}/api/files/${sha}`, { headers: { authorization: `Bearer ${b.token}` } })).status, 200);
  assert.strictEqual((await call('/api/account/delete', 'POST', { password: 'owner-password-1' }, owner.token)).status, 409);
});

test('the content policy no longer allows third-party analytics, and robots.txt is served', async () => {
  const r = await fetch(`${base}/robots.txt`);
  assert.match(r.headers.get('content-type'), /text\/plain/);
  assert.doesNotMatch(r.headers.get('content-security-policy'), /cloudflareinsights/);
});
