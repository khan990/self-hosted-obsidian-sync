import { createHash } from 'node:crypto';

// The sign-in page of the workspace origin: one self-contained document, no
// build step, nothing loaded from anywhere. Colours are those of the dashboard.

const STYLE = `
*{box-sizing:border-box}
html,body{height:100%;margin:0}
body{display:flex;align-items:center;justify-content:center;padding:16px;background:#F4F1EA;color:#23282B;
font:15px/1.5 "Inter",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{width:100%;max-width:360px;background:#FBFAF6;border:1px solid #DDD8CC;border-radius:10px;padding:28px}
.mark{font:500 12px/1 ui-monospace,"IBM Plex Mono",Menlo,monospace;letter-spacing:.08em;text-transform:uppercase;color:#667073}
h1{font-size:22px;line-height:1.25;font-weight:600;margin:10px 0 4px}
p{margin:0;color:#4A5356}
form{margin-top:22px}
label{display:block;font-size:13px;font-weight:500;color:#4A5356;margin:14px 0 6px}
input{width:100%;height:40px;padding:0 12px;font:inherit;color:inherit;background:#fff;border:1px solid #DDD8CC;border-radius:6px}
input:focus-visible,button:focus-visible{outline:2px solid #2F7F73;outline-offset:2px}
button{font:inherit;font-weight:600;border-radius:6px;cursor:pointer}
#go{width:100%;height:42px;margin-top:22px;color:#fff;background:#2F7F73;border:0}
#go:disabled{opacity:.6;cursor:default}
#error{min-height:21px;margin-top:14px;font-size:14px;color:#B4622D}
#out{display:block;margin:18px auto 0;padding:4px 8px;font-size:13px;font-weight:500;color:#667073;background:none;border:0;text-decoration:underline}
`;

const SCRIPT = `
(function () {
  var form = document.getElementById('form');
  var go = document.getElementById('go');
  var error = document.getElementById('error');
  function post(path, body) {
    return fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined
    });
  }
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    go.disabled = true;
    error.textContent = '';
    post('/_vaultsync/session', { username: form.username.value, password: form.password.value }).then(function (res) {
      if (res.status === 204) { location.replace('/'); return; }
      go.disabled = false;
      form.password.value = '';
      form.password.focus();
      error.textContent =
        res.status === 401 ? 'Wrong username or password.' :
        res.status === 429 ? 'Too many failed sign-ins. Try again in a few minutes.' :
        res.status === 400 ? 'Enter your username and password.' :
        'Sign-in is not available right now (' + res.status + ').';
    }).catch(function () {
      go.disabled = false;
      error.textContent = 'The server could not be reached.';
    });
  });
  document.getElementById('out').addEventListener('click', function () {
    post('/_vaultsync/session/logout').then(function () {
      error.textContent = 'This browser is signed out.';
    });
  });
})();
`;

export const LOGIN_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Sign in · VaultSync</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<div class="mark">VaultSync</div>
<h1>Obsidian in the browser</h1>
<p>Sign in with your VaultSync account to open your workspace.</p>
<form id="form" autocomplete="on">
<label for="username">Username</label>
<input id="username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required autofocus>
<label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required>
<button id="go" type="submit">Sign in</button>
<div id="error" role="alert"></div>
</form>
<button id="out" type="button">Sign out of this browser</button>
</main>
<script>${SCRIPT}</script>
</body>
</html>
`;

const hashOf = (text: string): string => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

/** Only this page's own style and script, by their hashes, and requests to its own origin. */
export const LOGIN_CSP =
  `default-src 'none'; style-src ${hashOf(STYLE)}; script-src ${hashOf(SCRIPT)}; connect-src 'self'; ` +
  "form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
