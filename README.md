# Idle Screen

Floating desktop idle screen for Spotify. Spotify plays the audio; this app finds matching YouTube music videos and plays them **muted** in a resizable always-on-top window.

## For friends (install)

1. Run **`Idle-Screen-Setup-1.0.0.exe`** (one-click install)
2. Open **Idle Screen**
3. Click **Connect with Spotify** and approve in the browser
4. Play music in Spotify — the video follows

No Client ID. No developer dashboard. One click.

Portable option (no install): `Idle-Screen-Portable-1.0.0.exe`

## For you (build / release)

```bash
npm install
npm start          # run in development
npm run dist       # build Windows installer + portable exe into dist/
```

Built files land in `dist/`:

- `Idle-Screen-Setup-1.0.0.exe` — one-click installer
- `Idle-Screen-Portable-1.0.0.exe` — single file, no install

### Auto-updates (push later)

Yes — installed copies can update themselves from **GitHub Releases**.

1. Create a GitHub repo (example: `idle-screen`)
2. Set your username/repo in **both**:
   - `electron/config.js` → `UPDATE_OWNER` / `UPDATE_REPO`
   - `package.json` → `build.publish[0].owner` / `repo`
3. Bump `"version"` in `package.json` (e.g. `1.0.1`)
4. Publish:

```bash
# needs GitHub auth once: gh auth login   OR   set GH_TOKEN
npm run release
```

That uploads the new installer to GitHub Releases. Friends’ apps check on launch (and every few hours), download in the background, then show **Restart & update**.

Dev builds don’t auto-update — only installed `.exe` builds do.

### Spotify sharing setup (important)

The app ships with your Spotify Client ID so friends don’t create their own app.

In [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) for your app:

1. Redirect URI must include: `http://127.0.0.1:47821/callback`
2. While the app is in **Development mode**, Spotify only allows ~25 users — add each friend’s Spotify email under **User Management**, **or** request **Extended Access / production** so anyone can connect

Client ID is public with PKCE (no client secret is used).

## Controls

| Action | How |
|---|---|
| Show bar | Move cursor to the top |
| Prev / Pause / Next | Buttons in the top bar |
| Scrub song | Green seek line at bottom of top bar |
| Next video (same song) | Appears when another video exists |
| Fullscreen | Button or `F` |
| Sync nudge | `[` / `]` |

## Dev notes

- Node 18+
- YouTube search via `youtubei.js` (no YouTube API key)
- Tokens stored locally with Electron Store
