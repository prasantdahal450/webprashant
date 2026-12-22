'use strict';
/*
 * POST /api/save  { content: { site: {...}, home: {...}, ... } }
 *
 * Requires a valid admin session cookie. Validates the content shape,
 * then commits content.json to GitHub via the REST API. Vercel sees the
 * new commit and redeploys the site automatically (~1 minute).
 *
 * Env vars:
 *   GITHUB_TOKEN   (required) fine-grained PAT, Contents read/write,
 *                  scoped to the portfolio repo only.
 *   GITHUB_OWNER   (default "prasantdahal450")
 *   GITHUB_REPO    (default "webprashant")
 *   GITHUB_BRANCH  (default "main")
 *   GITHUB_API_BASE (default "https://api.github.com"; only for tests)
 */
const { sendJson, readJsonBody, getSession } = require('./_auth');

const ALLOWED_SECTIONS = ['site', 'home', 'portfolio', 'gamestation'];
const MAX_PAYLOAD_BYTES = 100 * 1024;
const MAX_KEYS_PER_SECTION = 100;
const MAX_VALUE_LENGTH = 5000;
const KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*$/;

function validateContent(content) {
  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    return 'Content must be an object.';
  }
  for (const section of Object.keys(content)) {
    if (!ALLOWED_SECTIONS.includes(section)) {
      return 'Unknown section: ' + section;
    }
    const values = content[section];
    if (!values || typeof values !== 'object' || Array.isArray(values)) {
      return 'Section "' + section + '" must be an object.';
    }
    const keys = Object.keys(values);
    if (keys.length > MAX_KEYS_PER_SECTION) {
      return 'Section "' + section + '" has too many fields.';
    }
    for (const key of keys) {
      if (!KEY_PATTERN.test(key)) return 'Invalid field name: ' + key;
      const value = values[key];
      if (typeof value !== 'string') {
        return 'Field "' + section + '.' + key + '" must be text.';
      }
      if (value.length > MAX_VALUE_LENGTH) {
        return 'Field "' + section + '.' + key + '" is too long.';
      }
    }
  }
  return null;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const session = getSession(req);
  if (!session) {
    return sendJson(res, 401, { error: 'Not logged in. Please log in again.' });
  }

  let body;
  try {
    body = await readJsonBody(req, MAX_PAYLOAD_BYTES);
  } catch (err) {
    return sendJson(res, err.statusCode || 400, { error: err.message });
  }

  const content = body && body.content;
  const validationError = validateContent(content);
  if (validationError) {
    return sendJson(res, 400, { error: validationError });
  }

  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    console.error('GITHUB_TOKEN env var is not set.');
    return sendJson(res, 500, {
      error: 'Saving is not configured yet (missing GitHub token).',
    });
  }

  const owner = process.env.GITHUB_OWNER || 'prasantdahal450';
  const repo = process.env.GITHUB_REPO || 'webprashant';
  const branch = process.env.GITHUB_BRANCH || 'main';
  const apiBase = (process.env.GITHUB_API_BASE || 'https://api.github.com').replace(/\/$/, '');
  const filePath = 'content.json';
  const contentsUrl =
    apiBase + '/repos/' + encodeURIComponent(owner) + '/' +
    encodeURIComponent(repo) + '/contents/' + filePath;

  const headers = {
    Authorization: 'Bearer ' + token,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'dahal-portfolio-admin',
    'Content-Type': 'application/json',
  };

  try {
    // 1. Get the current file SHA (required by GitHub to update a file).
    let sha;
    const getRes = await fetch(
      contentsUrl + '?ref=' + encodeURIComponent(branch),
      { headers }
    );
    if (getRes.ok) {
      const existing = await getRes.json();
      sha = existing.sha;
    } else if (getRes.status !== 404) {
      console.error('GitHub GET contents failed:', getRes.status);
      return sendJson(res, 502, {
        error: 'Could not reach GitHub to save. Check the token and repo settings.',
      });
    }
    // 404 = content.json does not exist yet; the PUT below creates it.

    // 2. Create or update content.json in one commit.
    const fileText = JSON.stringify(content, null, 2) + '\n';
    const putBody = {
      message: 'Update site content via admin panel',
      content: Buffer.from(fileText, 'utf8').toString('base64'),
      branch,
    };
    if (sha) putBody.sha = sha;

    const putRes = await fetch(contentsUrl, {
      method: 'PUT',
      headers,
      body: JSON.stringify(putBody),
    });

    if (!putRes.ok) {
      console.error('GitHub PUT contents failed:', putRes.status);
      const hint =
        putRes.status === 401 || putRes.status === 403
          ? 'The GitHub token was rejected. It may be expired or missing Contents read/write permission on the repo.'
          : putRes.status === 409
            ? 'The file changed on GitHub at the same time. Reload the admin page and save again.'
            : 'GitHub refused the save (HTTP ' + putRes.status + ').';
      return sendJson(res, 502, { error: hint });
    }

    const result = await putRes.json();
    const commit = result.commit || {};
    return sendJson(res, 200, {
      ok: true,
      message: 'Saved. The site updates in about a minute.',
      commit: { sha: commit.sha || null, url: commit.html_url || null },
    });
  } catch (err) {
    console.error('Save failed:', err && err.message);
    return sendJson(res, 502, {
      error: 'Could not reach GitHub to save. Please try again.',
    });
  }
};

// Exported for local tests only.
module.exports.validateContent = validateContent;
