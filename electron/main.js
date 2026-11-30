const {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  screen,
} = require("electron");
const path = require("path");
const http = require("http");
const fs = require("fs");
const crypto = require("crypto");
const Store = require("electron-store");
const { searchMusicVideos } = require("./youtube");
const config = require("./config");
const { setupAutoUpdater } = require("./updater");
const {
  APP_NAME,
  DEFAULT_SPOTIFY_CLIENT_ID,
  SPOTIFY_REDIRECT_URI,
  UI_PORT,
} = config;

const store = new Store({
  defaults: {
    spotifyClientId: DEFAULT_SPOTIFY_CLIENT_ID,
    alwaysOnTop: true,
    windowBounds: { width: 720, height: 405, x: undefined, y: undefined },
  },
});

const UI_ORIGIN = `http://127.0.0.1:${UI_PORT}`;
const SPOTIFY_SCOPES = [
  "user-read-currently-playing",
  "user-read-playback-state",
  "user-modify-playback-state",
].join(" ");

function resolveClientId(override) {
  return String(
    override || store.get("spotifyClientId") || DEFAULT_SPOTIFY_CLIENT_ID || ""
  ).trim();
}

let mainWindow = null;
let authServer = null;
let uiServer = null;
let pkceVerifier = null;
let pinWatchTimer = null;

// Highest z-order Electron supports — needed for borderless fullscreen games
const PIN_LEVEL = "screen-saver";

function applyAlwaysOnTop(enabled) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  store.set("alwaysOnTop", Boolean(enabled));

  if (enabled) {
    mainWindow.setAlwaysOnTop(true, PIN_LEVEL);
    mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    try {
      mainWindow.moveTop();
    } catch {
      // ignore
    }
    // Re-assert topmost while games/fullscreen apps fight for focus
    if (!pinWatchTimer) {
      pinWatchTimer = setInterval(() => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        if (!store.get("alwaysOnTop")) return;
        mainWindow.setAlwaysOnTop(true, PIN_LEVEL);
        try {
          mainWindow.moveTop();
        } catch {
          // ignore
        }
      }, 750);
    }
  } else {
    mainWindow.setAlwaysOnTop(false);
    if (pinWatchTimer) {
      clearInterval(pinWatchTimer);
      pinWatchTimer = null;
    }
  }
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".map": "application/json",
};

function startUiServer() {
  if (uiServer) return Promise.resolve(UI_ORIGIN);

  const root = path.join(__dirname, "..", "src");
  return new Promise((resolve, reject) => {
    uiServer = http.createServer((req, res) => {
      try {
        const url = new URL(req.url, UI_ORIGIN);
        let pathname = decodeURIComponent(url.pathname);
        if (pathname === "/") pathname = "/index.html";
        const filePath = path.normalize(path.join(root, pathname));
        if (!filePath.startsWith(root)) {
          res.writeHead(403);
          res.end("Forbidden");
          return;
        }
        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
        fs.createReadStream(filePath).pipe(res);
      } catch (err) {
        res.writeHead(500);
        res.end(String(err.message || err));
      }
    });

    uiServer.once("error", reject);
    uiServer.listen(UI_PORT, "127.0.0.1", () => resolve(UI_ORIGIN));
  });
}

async function createWindow() {
  const bounds = store.get("windowBounds");
  const primary = screen.getPrimaryDisplay().workArea;

  let x = bounds.x;
  let y = bounds.y;
  if (typeof x !== "number" || typeof y !== "number") {
    x = primary.x + primary.width - bounds.width - 24;
    y = primary.y + primary.height - bounds.height - 24;
  }

  await startUiServer();

  mainWindow = new BrowserWindow({
    width: bounds.width || 720,
    height: bounds.height || 405,
    x,
    y,
    minWidth: 320,
    minHeight: 180,
    frame: false,
    transparent: false,
    backgroundColor: "#0a0a0a",
    alwaysOnTop: false, // applied below with strongest level
    resizable: true,
    maximizable: true,
    fullscreenable: true,
    skipTaskbar: false,
    focusable: true,
    title: APP_NAME,
    icon: path.join(__dirname, "..", "build", "icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  applyAlwaysOnTop(store.get("alwaysOnTop"));

  // If a game steals focus, climb back on top while pin is enabled
  mainWindow.on("blur", () => {
    if (store.get("alwaysOnTop")) {
      setTimeout(() => applyAlwaysOnTop(true), 50);
    }
  });

  // Load over localhost so YouTube embeds are allowed (file:// is blocked)
  await mainWindow.loadURL(`${UI_ORIGIN}/index.html`);

  mainWindow.on("close", () => {
    if (pinWatchTimer) {
      clearInterval(pinWatchTimer);
      pinWatchTimer = null;
    }
    if (!mainWindow.isDestroyed()) {
      const [wx, wy] = mainWindow.getPosition();
      const [ww, wh] = mainWindow.getSize();
      store.set("windowBounds", { x: wx, y: wy, width: ww, height: wh });
    }
  });

  if (process.argv.includes("--dev")) {
    mainWindow.webContents.openDevTools({ mode: "detach" });
  }
}

function base64UrlEncode(buffer) {
  return buffer
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function createPkcePair() {
  const verifier = base64UrlEncode(crypto.randomBytes(32));
  const challenge = base64UrlEncode(
    crypto.createHash("sha256").update(verifier).digest()
  );
  return { verifier, challenge };
}

function stopAuthServer() {
  if (authServer) {
    authServer.close();
    authServer = null;
  }
}

async function startSpotifyAuth(clientId) {
  stopAuthServer();
  const { verifier, challenge } = createPkcePair();
  pkceVerifier = verifier;

  return new Promise((resolve, reject) => {
    authServer = http.createServer(async (req, res) => {
      try {
        const url = new URL(req.url, SPOTIFY_REDIRECT_URI);
        if (url.pathname !== "/callback") {
          res.writeHead(404);
          res.end();
          return;
        }

        const error = url.searchParams.get("error");
        if (error) {
          res.writeHead(400, { "Content-Type": "text/html" });
          res.end(
            `<html><body style="font-family:sans-serif;background:#111;color:#fff;padding:2rem"><h2>Login failed</h2><p>${error}</p></body></html>`
          );
          stopAuthServer();
          reject(new Error(error));
          return;
        }

        const code = url.searchParams.get("code");
        if (!code) {
          res.writeHead(400, { "Content-Type": "text/html" });
          res.end("Missing code");
          stopAuthServer();
          reject(new Error("Missing authorization code"));
          return;
        }

        const tokenRes = await fetch("https://accounts.spotify.com/api/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: clientId,
            grant_type: "authorization_code",
            code,
            redirect_uri: SPOTIFY_REDIRECT_URI,
            code_verifier: pkceVerifier,
          }),
        });

        const tokens = await tokenRes.json();
        if (!tokenRes.ok) {
          throw new Error(tokens.error_description || tokens.error || "Token exchange failed");
        }

        store.set("spotifyTokens", {
          accessToken: tokens.access_token,
          refreshToken: tokens.refresh_token,
          expiresAt: Date.now() + tokens.expires_in * 1000,
        });
        store.set("spotifyClientId", clientId);

        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(
          `<html><body style="font-family:sans-serif;background:#0a0a0a;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="text-align:center"><h2 style="color:#1DB954">Connected to Spotify</h2><p>You can close this tab and return to the idle screen.</p></div></body></html>`
        );
        stopAuthServer();
        resolve(tokens);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send("spotify:auth-success");
          mainWindow.focus();
        }
      } catch (err) {
        res.writeHead(500, { "Content-Type": "text/html" });
        res.end(`Auth error: ${err.message}`);
        stopAuthServer();
        reject(err);
      }
    });

    authServer.listen(47821, "127.0.0.1", () => {
      const params = new URLSearchParams({
        client_id: clientId,
        response_type: "code",
        redirect_uri: SPOTIFY_REDIRECT_URI,
        scope: SPOTIFY_SCOPES,
        code_challenge_method: "S256",
        code_challenge: challenge,
        show_dialog: "true",
      });
      shell.openExternal(
        `https://accounts.spotify.com/authorize?${params.toString()}`
      );
    });

    authServer.on("error", (err) => {
      stopAuthServer();
      reject(err);
    });
  });
}

async function getValidAccessToken() {
  const clientId = resolveClientId();
  const tokens = store.get("spotifyTokens");
  if (!clientId || !tokens?.refreshToken) {
    return null;
  }

  if (tokens.accessToken && tokens.expiresAt > Date.now() + 60_000) {
    return tokens.accessToken;
  }

  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      grant_type: "refresh_token",
      refresh_token: tokens.refreshToken,
    }),
  });

  const data = await res.json();
  if (!res.ok) {
    store.delete("spotifyTokens");
    throw new Error(data.error_description || "Failed to refresh Spotify token");
  }

  const next = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || tokens.refreshToken,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
  store.set("spotifyTokens", next);
  return next.accessToken;
}

async function fetchCurrentlyPlaying() {
  const accessToken = await getValidAccessToken();
  if (!accessToken) {
    return { authenticated: false, playing: false };
  }

  const res = await fetch(
    "https://api.spotify.com/v1/me/player/currently-playing",
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (res.status === 204) {
    return { authenticated: true, playing: false };
  }

  if (res.status === 401) {
    store.delete("spotifyTokens");
    return { authenticated: false, playing: false };
  }

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Spotify API error ${res.status}: ${text}`);
  }

  const data = await res.json();
  const item = data.item;
  if (!item || data.currently_playing_type !== "track") {
    return { authenticated: true, playing: false };
  }

  return {
    authenticated: true,
    playing: Boolean(data.is_playing),
    progressMs: data.progress_ms || 0,
    track: {
      id: item.id,
      name: item.name,
      artists: item.artists.map((a) => a.name).join(", "),
      album: item.album?.name || "",
      durationMs: item.duration_ms,
      image: item.album?.images?.[0]?.url || null,
      uri: item.uri,
    },
  };
}

function registerIpc() {
  ipcMain.handle("settings:get", () => ({
    spotifyClientId: resolveClientId(),
    defaultClientId: DEFAULT_SPOTIFY_CLIENT_ID,
    alwaysOnTop: store.get("alwaysOnTop"),
    authenticated: Boolean(store.get("spotifyTokens")?.refreshToken),
    appName: APP_NAME,
  }));

  ipcMain.handle("settings:set-client-id", (_e, clientId) => {
    const id = String(clientId || "").trim() || DEFAULT_SPOTIFY_CLIENT_ID;
    store.set("spotifyClientId", id);
    return true;
  });

  ipcMain.handle("spotify:login", async (_e, clientId) => {
    const id = resolveClientId(clientId);
    if (!id) throw new Error("Spotify Client ID is required");
    store.set("spotifyClientId", id);
    // Drop old tokens so the new consent includes playback-control scopes
    store.delete("spotifyTokens");
    await startSpotifyAuth(id);
    return true;
  });

  ipcMain.handle("spotify:logout", () => {
    store.delete("spotifyTokens");
    return true;
  });

  ipcMain.handle("spotify:now-playing", async () => {
    return fetchCurrentlyPlaying();
  });

  async function spotifyFetch(method, path) {
    const accessToken = await getValidAccessToken();
    if (!accessToken) {
      throw new Error("Not connected to Spotify");
    }

    const res = await fetch(`https://api.spotify.com${path}`, {
      method,
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (res.status === 204 || res.status === 200) return true;

    let body = "";
    try {
      body = await res.text();
    } catch {
      body = "";
    }

    const lower = body.toLowerCase();
    if (
      res.status === 401 ||
      res.status === 403 ||
      lower.includes("permissions missing") ||
      lower.includes("insufficient scope")
    ) {
      const err = new Error(
        "Permissions missing — click Connect Spotify again to allow play/pause/next."
      );
      err.code = "SPOTIFY_REAUTH_REQUIRED";
      throw err;
    }
    if (res.status === 404) {
      throw new Error("No active Spotify device. Play something in Spotify first.");
    }
    throw new Error(body || `Spotify control failed (${res.status})`);
  }

  ipcMain.handle("spotify:control", async (_e, action) => {
    const endpoints = {
      play: { method: "PUT", path: "/v1/me/player/play" },
      pause: { method: "PUT", path: "/v1/me/player/pause" },
      next: { method: "POST", path: "/v1/me/player/next" },
      previous: { method: "POST", path: "/v1/me/player/previous" },
    };
    const spec = endpoints[action];
    if (!spec) throw new Error(`Unknown action: ${action}`);
    return spotifyFetch(spec.method, spec.path);
  });

  ipcMain.handle("spotify:seek", async (_e, positionMs) => {
    const ms = Math.max(0, Math.floor(Number(positionMs) || 0));
    return spotifyFetch("PUT", `/v1/me/player/seek?position_ms=${ms}`);
  });

  ipcMain.handle("youtube:search", async (_e, { query, trackId, durationMs }) => {
    const videos = await searchMusicVideos(query, trackId, durationMs);
    return videos;
  });

  ipcMain.handle("window:minimize", () => {
    mainWindow?.minimize();
  });

  ipcMain.handle("window:toggle-fullscreen", () => {
    if (!mainWindow) return false;
    const next = !mainWindow.isFullScreen();
    mainWindow.setFullScreen(next);
    return next;
  });

  ipcMain.handle("window:is-fullscreen", () => {
    return Boolean(mainWindow?.isFullScreen());
  });

  ipcMain.handle("window:set-always-on-top", (_e, enabled) => {
    applyAlwaysOnTop(Boolean(enabled));
    return Boolean(enabled);
  });

  ipcMain.handle("window:close", () => {
    mainWindow?.close();
  });

  ipcMain.handle("window:set-opacity", (_e, opacity) => {
    const value = Math.min(1, Math.max(0.4, Number(opacity) || 1));
    mainWindow?.setOpacity(value);
    return value;
  });

  ipcMain.handle("updater:version", () => app.getVersion());
}

app.whenReady().then(async () => {
  registerIpc();
  await createWindow();
  setupAutoUpdater({ mainWindow, config });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  stopAuthServer();
  if (uiServer) {
    uiServer.close();
    uiServer = null;
  }
  if (process.platform !== "darwin") app.quit();
});
