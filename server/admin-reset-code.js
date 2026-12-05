#!/usr/bin/env node
/**
 * Creates a one-time password reset code from the server's shell, for when the owner is locked out.
 * Usage: FF_DATA_DIR=~/freefinance-data node server/admin-reset-code.js <username>
 */
'use strict';
const crypto = require('node:crypto');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const username = process.argv[2];
if (!username) { console.error('Usage: node server/admin-reset-code.js <username>'); process.exit(2); }
const dataDir = process.env.FF_DATA_DIR || path.join(__dirname, 'data');
const db = new DatabaseSync(path.join(dataDir, 'freefinance.db'));
const user = db.prepare('SELECT id, username FROM users WHERE username = ? COLLATE NOCASE').get(username);
if (!user) { console.error('No account with that username'); process.exit(1); }
const code = crypto.randomBytes(8).toString('hex').toUpperCase();
const hash = crypto.createHash('sha256').update(code).digest('hex');
db.prepare(`INSERT INTO password_resets(user_id, code_hash, expires_at) VALUES(?, ?, ?)
  ON CONFLICT(user_id) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at`)
  .run(user.id, hash, Date.now() + 30 * 60e3);
db.close();
console.log(`Reset code for ${user.username} (one use, 30 minutes): ${code}`);
