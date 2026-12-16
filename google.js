// Google sign-in, file picker and Sheets calls. Uses the drive.file permission:
// the app can only touch files it created or that you picked in it.
(function () {
  const CFG = window.APP_CONFIG || {};
  const SCOPE = 'openid email https://www.googleapis.com/auth/drive.file';
  const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
  let tokenClient = null, token = null, expires = 0;

  function loadScript(src) {
    return new Promise((ok, fail) => {
      if (document.querySelector(`script[src="${src}"]`)) return ok();
      const s = document.createElement('script'); s.src = src; s.async = true;
      s.onload = ok; s.onerror = () => fail(new Error('Could not load ' + src + ' – check your internet.'));
      document.head.appendChild(s);
    });
  }

  const G = {
    configured: () => !!(CFG.CLIENT_ID && CFG.API_KEY),
    hasToken: () => !!token && Date.now() < expires - 60000,
    signOut() {
      if (token && window.google && google.accounts) google.accounts.oauth2.revoke(token, () => {});
      token = null; expires = 0;
    },
    // Must be called from a tap/click (Google opens a small sign-in window).
    async signIn(hint) {
      if (!G.configured()) throw new Error('The app is not set up yet – add the Google keys in config.js (see the guide).');
      await loadScript('https://accounts.google.com/gsi/client');
      return new Promise((ok, fail) => {
        tokenClient = google.accounts.oauth2.initTokenClient({
          client_id: CFG.CLIENT_ID, scope: SCOPE,
          callback: r => {
            if (r.error) return fail(new Error(r.error_description || r.error));
            token = r.access_token; expires = Date.now() + (r.expires_in || 3600) * 1000; ok(token);
          },
          error_callback: e => fail(new Error(e && e.type === 'popup_closed' ? 'Sign-in window was closed.' : (e && e.message) || 'Sign-in failed.'))
        });
        tokenClient.requestAccessToken({ prompt: hint ? '' : 'consent', login_hint: hint || undefined });
      });
    },
    async email() {
      const r = await G.api('GET', 'https://www.googleapis.com/oauth2/v3/userinfo');
      return r.email || '';
    },
    async api(method, url, body) {
      if (!G.hasToken()) { const e = new Error('Not signed in'); e.auth = true; throw e; }
      const r = await fetch(url, {
        method, headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined
      });
      if (r.status === 401) { token = null; const e = new Error('Sign-in expired'); e.auth = true; throw e; }
      const j = r.status === 204 ? {} : await r.json().catch(() => ({}));
      if (!r.ok) {
        const e = new Error((j.error && j.error.message) || ('Google error ' + r.status));
        e.status = r.status; if (r.status === 403 || r.status === 404) e.access = true; throw e;
      }
      return j;
    },
    // Opens Google's file picker so you can choose your attendance spreadsheet.
    async pickSpreadsheet() {
      await loadScript('https://apis.google.com/js/api.js');
      await new Promise(ok => gapi.load('picker', ok));
      return new Promise(ok => {
        const view = new google.picker.DocsView(google.picker.ViewId.SPREADSHEETS).setIncludeFolders(true).setMode(google.picker.DocsViewMode.LIST);
        const p = new google.picker.PickerBuilder().addView(view).setOAuthToken(token).setDeveloperKey(CFG.API_KEY)
          .setAppId(CFG.APP_ID || '').setTitle('Choose your attendance spreadsheet')
          .setCallback(d => {
            if (d.action === google.picker.Action.PICKED) ok({ id: d.docs[0].id, name: d.docs[0].name });
            else if (d.action === google.picker.Action.CANCEL) ok(null);
          }).build();
        p.setVisible(true);
      });
    },
    sheetMeta: id => G.api('GET', `${SHEETS}/${id}?fields=properties.title,sheets.properties(sheetId,title)`),
    batchGet: (id, ranges) => G.api('GET', `${SHEETS}/${id}/values:batchGet?` + ranges.map(r => 'ranges=' + encodeURIComponent(r)).join('&') + '&valueRenderOption=FORMATTED_VALUE'),
    batchWrite: (id, data) => G.api('POST', `${SHEETS}/${id}/values:batchUpdate`, { valueInputOption: 'RAW', data }),
    batchClear: (id, ranges) => G.api('POST', `${SHEETS}/${id}/values:batchClear`, { ranges }),
    append: (id, range, values) => G.api('POST', `${SHEETS}/${id}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { values }),
    update: (id, requests) => G.api('POST', `${SHEETS}/${id}:batchUpdate`, { requests }),
    create: body => G.api('POST', SHEETS, body),
  };

  // Column letter helpers
  G.colLetter = n => { let s = ''; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  window.G = G;
})();
