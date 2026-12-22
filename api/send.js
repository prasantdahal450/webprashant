'use strict';
/*
 * POST /api/send  { type, name, email, game?, platform?, handle?, message?, website? }
 * Sends Challenge Dahal invitations and homepage contact messages to
 * Prashant's inbox through his own Gmail (SMTP), so no third-party
 * form service is involved.
 *
 * Secrets come ONLY from environment variables set in Vercel:
 *   SMTP_PASSWORD  (Google App Password for the sending account)
 * Optional:
 *   SMTP_USER  (default pc.prasantdahal450@gmail.com)
 *   MAIL_TO    (default pc.prasantdahal450@gmail.com)
 *
 * Spam protection: honeypot field + best-effort per-IP rate limit
 * (serverless instances do not share memory, so this is not a hard
 * guarantee).
 */
const nodemailer = require('nodemailer');
const { sendJson, readJsonBody } = require('./_auth');

const DEFAULT_MAIL = 'pc.prasantdahal450@gmail.com';
const GAMES = ['eFootball', 'Clash Royale'];
const PLATFORMS = ['Instagram', 'Facebook'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_SENDS = 5;
const WINDOW_MS = 10 * 60 * 1000;
const sends = new Map(); // ip -> [timestamps]

function clientIp(req) {
  const fwd = req.headers && req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function clean(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n]+/g, ' ').trim().slice(0, maxLen);
}

function rateLimited(ip) {
  const now = Date.now();
  const recent = (sends.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  sends.set(ip, recent);
  return recent.length >= MAX_SENDS;
}

function recordSend(ip) {
  const list = sends.get(ip) || [];
  list.push(Date.now());
  sends.set(ip, list);
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  }

  let body;
  try {
    body = await readJsonBody(req, 16 * 1024);
  } catch (err) {
    return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
  }

  // Honeypot: real visitors never fill this hidden field.
  if (typeof body.website === 'string' && body.website.trim() !== '') {
    return sendJson(res, 200, { ok: true });
  }

  const type = body.type === 'challenge' || body.type === 'contact' ? body.type : '';
  const name = clean(body.name, 80);
  const email = clean(body.email, 254);
  const game = clean(body.game, 40);
  const platform = clean(body.platform, 40);
  const handle = clean(body.handle, 80);
  const message = typeof body.message === 'string' ? body.message.trim() : '';

  if (!type) return sendJson(res, 400, { ok: false, error: 'Invalid request.' });
  if (!name) return sendJson(res, 400, { ok: false, error: 'Enter your name.' });
  if (!EMAIL_RE.test(email)) {
    return sendJson(res, 400, { ok: false, error: 'Enter a valid email.' });
  }

  let subject;
  let text;
  if (type === 'challenge') {
    if (!GAMES.includes(game)) {
      return sendJson(res, 400, { ok: false, error: 'Pick a game first.' });
    }
    if (Boolean(platform) !== Boolean(handle)) {
      return sendJson(res, 400, {
        ok: false,
        error: 'Add both social platform and handle, or leave both empty.',
      });
    }
    if (platform && !PLATFORMS.includes(platform)) {
      return sendJson(res, 400, { ok: false, error: 'Invalid social platform.' });
    }
    subject = 'Challenge Dahal: ' + game;
    text = name + ' wants to play ' + game + ' against Dahal.\nEmail: ' + email;
    if (platform && handle) text += '\nSocial: ' + platform + ': ' + handle;
  } else {
    if (!message || message.length > 2000) {
      return sendJson(res, 400, { ok: false, error: 'Enter a message (max 2000 characters).' });
    }
    subject = 'Message for Dahal from ' + name;
    text = message + '\n\n— ' + name + ' (' + email + ')';
  }

  const ip = clientIp(req);
  if (rateLimited(ip)) {
    return sendJson(res, 429, { ok: false, error: 'Too many messages. Try again later.' });
  }

  const smtpUser = process.env.SMTP_USER || DEFAULT_MAIL;
  const smtpPass = process.env.SMTP_PASSWORD;
  if (!smtpPass) {
    console.error('Mail backend is not configured (missing SMTP_PASSWORD).');
    return sendJson(res, 503, { ok: false, error: 'Mail is not configured yet.' });
  }

  try {
    const transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user: smtpUser, pass: smtpPass },
    });
    await transporter.sendMail({
      from: '"Dahal\'s Universe" <' + smtpUser + '>',
      to: process.env.MAIL_TO || DEFAULT_MAIL,
      replyTo: email,
      subject,
      text,
    });
  } catch (err) {
    console.error('Mail send failed:', err && err.message);
    return sendJson(res, 502, { ok: false, error: 'Could not send right now. Try again later.' });
  }

  recordSend(ip);
  return sendJson(res, 200, { ok: true });
};
