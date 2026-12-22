'use strict';
/* GET /api/me -> { authenticated: boolean, username?: string } */
const { sendJson, getSession } = require('./_auth');

module.exports = function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  const session = getSession(req);
  if (!session) return sendJson(res, 200, { authenticated: false });
  return sendJson(res, 200, { authenticated: true, username: session.sub });
};
