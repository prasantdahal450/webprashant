# Dahal Portfolio + GitHub-Save Admin Panel

Prashant Dahal's portfolio site (www.prashantdahal10.com.np) with a control
panel at `/admin.html`. Log in with a username and password, edit the text
for Home / Portfolio / GameStation / Navigation, hit **Save**, and the
changes appear on the live site in about a minute.

## How it works

```
Browser (/admin.html)
   │  POST /api/login   → checks env vars, sets signed httpOnly cookie
   │  POST /api/save    → validates content, commits content.json to GitHub
   ▼
GitHub repo (prasantdahal450/webprashant)
   │  new commit triggers Vercel auto-deploy
   ▼
Vercel redeploys → pages fetch /content.json and apply the text
```

- All editable text lives in **`content.json`**. The three pages load it at
  runtime via `content-loader.js` and fill in elements marked with
  `data-content-key` (etc.). If `content.json` fails to load, the text
  already in the HTML is used as a fallback.
- The API is plain Vercel serverless functions in `api/` — no Express,
  no database, no npm dependencies.
- Every save is a Git commit ("Update site content via admin panel"), so
  there is full history and any change can be undone from GitHub.
- Secrets live **only** in Vercel environment variables. Nothing secret is
  in this repo. (The old `server.js` with a hardcoded password is gone —
  do not bring it back, and change that old password if you reused it
  anywhere.)

## Files

| File | Purpose |
| --- | --- |
| `index.html`, `portfolio.html`, `gamestation.html` | The site (same design as before) |
| `content.json` | All editable text |
| `content-loader.js` | Applies `content.json` to the pages |
| `admin.html` | Login + editor control panel |
| `api/login.js`, `api/me.js`, `api/logout.js` | Admin authentication |
| `api/save.js` | Validates content and commits it to GitHub |
| `api/_auth.js` | Shared session-cookie helpers |
| `vercel.json` | Cache/noindex headers |

> Note: `videos/` and `screenshots/` media for GameStation are still
> missing, so those videos/images remain broken until the gameplay files
> are added to the repo.

## Setup (one time)

### 1. Push this project to GitHub

Push everything in this folder to the `webprashant` repo (branch `main`),
replacing the three old HTML files. Vercel will deploy it automatically if
the project is already connected to that repo.

### 2. Create a GitHub token for saving

The admin panel needs permission to commit `content.json`:

1. GitHub → your profile photo → **Settings** → **Developer settings** →
   **Personal access tokens** → **Fine-grained tokens** →
   **Generate new token**.
2. Name: `portfolio-admin`. Expiration: pick the longest you are
   comfortable with (you will need to replace it when it expires).
3. **Repository access:** "Only select repositories" → choose
   **`webprashant`** only.
4. **Permissions:** Repository permissions → **Contents** →
   **Read and write**. Leave everything else as "No access".
5. Generate and copy the token. You will paste it into Vercel in the next
   step — never commit it to the repo or share it in chat.

### 3. Set environment variables in Vercel

Vercel dashboard → your project → **Settings** → **Environment Variables**.
Add these for the **Production** environment (and Preview too if you want
the admin to work on preview deployments):

| Name | Value |
| --- | --- |
| `ADMIN_USERNAME` | The username you want for the control panel |
| `ADMIN_PASSWORD` | A strong password (not one you use elsewhere) |
| `SESSION_SECRET` | A long random string, e.g. generated with `openssl rand -hex 32` |
| `GITHUB_TOKEN` | The fine-grained token from step 2 |
| `GITHUB_OWNER` | `prasantdahal450` (optional, this is the default) |
| `GITHUB_REPO` | `webprashant` (optional, this is the default) |
| `GITHUB_BRANCH` | `main` (optional, this is the default) |

Then redeploy (Vercel → Deployments → ⋯ → Redeploy) so the functions pick
up the variables.

### 4. Use it

Go to **https://www.prashantdahal10.com.np/admin.html**, log in, edit,
Save. Wait ~1 minute for Vercel to redeploy, then refresh the site.

## Changing the admin password

Update `ADMIN_PASSWORD` in Vercel → Settings → Environment Variables, then
redeploy. To also log out every existing session immediately, change
`SESSION_SECRET` at the same time.

## Security notes

- Login compares credentials in constant time and rate-limits repeated
  failures (best-effort per serverless instance).
- The session cookie is signed (HMAC-SHA256), `httpOnly`, `Secure`,
  `SameSite=Lax`, and expires after 7 days. No password is stored in the
  browser.
- `/api/save` requires a valid session, validates the content shape and
  size, and only ever writes `content.json`.
- Edited text is inserted with `textContent`, so admin edits cannot inject
  HTML/scripts into the site.
- If the GitHub token expires or is revoked, saving fails with a clear
  error in the admin panel; create a new token and update `GITHUB_TOKEN`.
