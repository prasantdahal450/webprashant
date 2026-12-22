'use strict';
/*
 * Shared auth helpers for the admin API (Vercel serverless functions).
 *
 * Secrets come ONLY from environment variables set in Vercel:
 *   ADMIN_USERNAME, ADMIN_PASSWORD, SESSION_SECRET
 * Nothing secret is ever stored in this repo.
 *
 * Session cookie format:  <base64url(payloadJson)>.<base64url(hmacSha256)>
 * Payload: { sub: <username>, iat: <seconds>, exp: <seconds> }
 */
const crypto = require('crypto');

const COOKIE_NAME = 'admin_session';
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60; // 7 days

function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

/** Read and JSON-parse a request body, enforcing a byte limit. */
function readJsonBody(req, limitBytes) {
  return new Promise((resolve, reject) => {
    // Vercel may pre-parse JSON bodies; the local test harness does not.
    if (req.body && typeof req.body === 'object') {
      const size = Buffer.byteLength(JSON.stringify(req.body));
      if (size > limitBytes) {
        const err = new Error('Payload too large');
        err.statusCode = 413;
        return reject(err);
      }
      return resolve(req.body);
    }
    let size = 0;
    let tooLarge = false;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        // Stop storing but keep draining so we can send a clean 413
        // response instead of destroying the socket mid-upload.
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        const err = new Error('Payload too large');
        err.statusCode = 413;
        return reject(err);
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        const err = new Error('Invalid JSON body');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

/**
 * Timing-safe string comparison. Both values are hashed first so the
 * comparison time does not leak the expected value's length.
 */
function timingSafeEqualStr(a, b) {
  const ha = crypto.createHash('sha256').update(String(a), 'utf8').digest();
  const hb = crypto.createHash('sha256').update(String(b), 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

function base64url(buf) {
  return Buffer.from(buf).toString('base64url');
}

function sign(payloadB64, secret) {
  return crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
}

function createSessionToken(username, secret) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { sub: username, iat: now, exp: now + SESSION_MAX_AGE_SECONDS };
  const payloadB64 = base64url(JSON.stringify(payload));
  return payloadB64 + '.' + sign(payloadB64, secret);
}

function verifySessionToken(token, secret) {
  if (!token || typeof token !== 'string' || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, signature] = parts;
  const expected = sign(payloadB64, secret);
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch (e) {
    return null;
  }
  const now = Math.floor(Date.now() / 1000);
  if (!payload || typeof payload.exp !== 'number' || payload.exp <= now) return null;
  return payload;
}

function parseCookies(req) {
  const header = (req.headers && req.headers.cookie) || '';
  const out = {};
  header.split(';').forEach((pair) => {
    const idx = pair.indexOf('=');
    if (idx > 0) {
      out[pair.slice(0, idx).trim()] = decodeURIComponent(pair.slice(idx + 1).trim());
    }
  });
  return out;
}

/** Returns the session payload if the request is authenticated, else null. */
function getSession(req) {
  const secret = process.env.SESSION_SECRET;
  if (!secret) return null;
  const token = parseCookies(req)[COOKIE_NAME];
  return verifySessionToken(token, secret);
}

function sessionCookieHeader(token) {
  return (
    COOKIE_NAME + '=' + encodeURIComponent(token) +
    '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + SESSION_MAX_AGE_SECONDS
  );
}

function clearCookieHeader() {
  return COOKIE_NAME + '=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';
}

module.exports = {
  COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  sendJson,
  readJsonBody,
  timingSafeEqualStr,
  createSessionToken,
  verifySessionToken,
  getSession,
  sessionCookieHeader,
  clearCookieHeader,
};
