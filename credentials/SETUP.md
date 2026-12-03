# Google OAuth2 Credentials Setup

This folder holds two files the workflow needs. Neither is committed to git.

```
credentials/
  google-credentials.json   ← downloaded from Google Cloud Console (you create this)
  google-token.json         ← auto-generated the first time you run authorize.js
```

---

## Step-by-Step

### 1. Create a Google Cloud project (5 minutes)

1. Go to https://console.cloud.google.com
2. Click the project dropdown → **New Project** → name it "HVAC Lead Bot"
3. Select your new project

### 2. Enable the Google Sheets API

1. In the left menu: **APIs & Services → Library**
2. Search for **Google Sheets API** → click it → **Enable**

### 3. Create OAuth 2.0 credentials

1. **APIs & Services → Credentials → Create Credentials → OAuth client ID**
2. If prompted, configure the OAuth consent screen first:
   - User type: **External**
   - App name: "HVAC Lead Bot"
   - Add your email as a test user
3. Back to Create OAuth client ID:
   - Application type: **Desktop app**
   - Name: "HVAC Lead Bot"
   - Click **Create**
4. Click **Download JSON** → save as `credentials/google-credentials.json`

### 4. Run the authorization script

```bash
node src/authorize.js
```

- It prints a URL — open it in your browser
- Sign in with your Google account and approve access
- Copy the authorization code from the browser
- Paste it back in the terminal

Your token is saved to `credentials/google-token.json`.

### 5. Verify everything works

```bash
npm run test-connection
```

Both checks should show ✓.

---

## Troubleshooting

**"redirect_uri_mismatch"** — Make sure you chose **Desktop app** (not Web) when
creating credentials. If you chose Web, delete and recreate.

**"This app isn't verified"** — Click "Advanced → Go to HVAC Lead Bot (unsafe)".
This is expected for private/test apps.

**Token expired after 7 days** — Re-run `node src/authorize.js`. This happens while
the app is in "Testing" mode. To avoid it, publish the app to "Production" in the
OAuth consent screen (doesn't require Google review for personal use).
