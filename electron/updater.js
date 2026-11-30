const { app, ipcMain } = require("electron");

function isNewerVersion(remote, local) {
  const parse = (v) =>
    String(v || "0")
      .replace(/^v/i, "")
      .split(".")
      .map((n) => parseInt(n, 10) || 0);
  const a = parse(remote);
  const b = parse(local);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x > y) return true;
    if (x < y) return false;
  }
  return false;
}

/**
 * Auto-updates via GitHub Releases (electron-builder publish).
 * Set UPDATE_REPO in config.js, then publish with: npm run release
 */
function setupAutoUpdater({ mainWindow, config }) {
  const disabled = (reason) => {
    ipcMain.handle("updater:check", async () => {
      throw new Error(
        reason === "dev"
          ? "Updates only run in the installed app"
          : "Set UPDATE_OWNER / UPDATE_REPO in electron/config.js, then rebuild"
      );
    });
    ipcMain.handle("updater:install", async () => {
      throw new Error("No update ready");
    });
    return { enabled: false, reason };
  };

  if (!app.isPackaged) {
    return disabled("dev");
  }

  const owner = config.UPDATE_OWNER;
  const repo = config.UPDATE_REPO;
  if (!owner || !repo || owner === "YOUR_GITHUB_USERNAME") {
    return disabled("repo-not-configured");
  }

  let autoUpdater;
  try {
    ({ autoUpdater } = require("electron-updater"));
  } catch (err) {
    console.error("electron-updater missing", err);
    return disabled("missing-module");
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;

  autoUpdater.setFeedURL({
    provider: "github",
    owner,
    repo,
  });

  const send = (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("updater:status", payload);
    }
  };

  const current = () => app.getVersion();

  autoUpdater.on("checking-for-update", () => {
    send({ status: "checking", version: current() });
  });

  autoUpdater.on("update-available", (info) => {
    if (!isNewerVersion(info.version, current())) {
      send({ status: "none", version: current() });
      return;
    }
    send({
      status: "available",
      version: info.version,
      releaseName: info.releaseName,
    });
  });

  autoUpdater.on("update-not-available", () => {
    send({ status: "none", version: current() });
  });

  autoUpdater.on("download-progress", (progress) => {
    send({
      status: "downloading",
      percent: progress.percent,
      transferred: progress.transferred,
      total: progress.total,
    });
  });

  autoUpdater.on("update-downloaded", (info) => {
    // Never nag when already on this version (cached download / false positive)
    if (!isNewerVersion(info.version, current())) {
      send({ status: "none", version: current() });
      return;
    }
    send({
      status: "ready",
      version: info.version,
      releaseName: info.releaseName,
    });
  });

  autoUpdater.on("error", (err) => {
    send({
      status: "error",
      message: err?.message || String(err),
    });
  });

  ipcMain.handle("updater:check", async () => {
    const result = await autoUpdater.checkForUpdates();
    const remote = result?.updateInfo?.version;
    if (remote && !isNewerVersion(remote, current())) {
      send({ status: "none", version: current() });
      return { updateInfo: null };
    }
    return {
      updateInfo: result?.updateInfo || null,
    };
  });

  ipcMain.handle("updater:install", () => {
    autoUpdater.quitAndInstall(false, true);
    return true;
  });

  setTimeout(() => {
    autoUpdater.checkForUpdates().catch(() => {});
  }, 8000);
  setInterval(() => {
    autoUpdater.checkForUpdates().catch(() => {});
  }, 6 * 60 * 60 * 1000);

  return { enabled: true };
}

module.exports = { setupAutoUpdater };
