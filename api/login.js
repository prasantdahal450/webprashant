'use strict';
/*
 * POST /api/login  { username, password }
 * Checks credentials against ADMIN_USERNAME / ADMIN_PASSWORD env vars
 * (timing-safe) and sets a signed, httpOnly session cookie.
 *
 * Basic brute-force protection: after 5 failed attempts from one IP,
 * further attempts are refused for 15 minutes, and every failure is
 * delayed. Note: serverless instances do not share memory, so this is
 * best-effort rate limiting, not a hard guarantee.
 */
const {
  sendJson,
  readJsonBody,
  timingSafeEqualStr,
  createSessionToken,
  sessionCookieHeader,
} = require('./_auth');

const MAX_FAILURES = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const failures = new Map(); // ip -> { count, lockedUntil }

function clientIp(req) {
  const fwd = req.headers && req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const expectedUser = process.env.ADMIN_USERNAME;
  const expectedPass = process.env.ADMIN_PASSWORD;
  const secret = process.env.SESSION_SECRET;
  if (!expectedUser || !expectedPass || !secret) {
    console.error('Admin login is not configured (missing env vars).');
    return sendJson(res, 500, { error: 'Admin login is not configured yet.' });
  }

  const ip = clientIp(req);
  const record = failures.get(ip);
  if (record && record.lockedUntil && record.lockedUntil > Date.now()) {
    return sendJson(res, 429, {
      error: 'Too many failed attempts. Try again in 15 minutes.',
    });
  }

  let body;
  try {
    body = await readJsonBody(req, 10 * 1024);
  } catch (err) {
    return sendJson(res, err.statusCode || 400, { error: err.message });
  }

  const username = typeof body.username === 'string' ? body.username : '';
  const password = typeof body.password === 'string' ? body.password : '';

  // Compare both fields always, so timing does not reveal which was wrong.
  const userOk = timingSafeEqualStr(username, expectedUser);
  const passOk = timingSafeEqualStr(password, expectedPass);

  if (!userOk || !passOk) {
    const rec = failures.get(ip) || { count: 0, lockedUntil: 0 };
    rec.count += 1;
    if (rec.count >= MAX_FAILURES) {
      rec.lockedUntil = Date.now() + LOCKOUT_MS;
      rec.count = 0;
    }
    failures.set(ip, rec);
    await delay(600);
    return sendJson(res, 401, { error: 'Invalid username or password.' });
  }

  failures.delete(ip);
  const token = createSessionToken(expectedUser, secret);
  res.setHeader('Set-Cookie', sessionCookieHeader(token));
  return sendJson(res, 200, { ok: true, username: expectedUser });
};
