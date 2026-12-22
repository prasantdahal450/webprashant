'use strict';
/* POST /api/logout -> clears the session cookie. */
const { sendJson, clearCookieHeader } = require('./_auth');

module.exports = function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  res.setHeader('Set-Cookie', clearCookieHeader());
  return sendJson(res, 200, { ok: true });
};
