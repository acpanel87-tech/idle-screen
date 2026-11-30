const { app, ipcMain } = require("electron");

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
  // Friends builds usually aren't code-signed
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

  autoUpdater.on("checking-for-update", () => {
    send({ status: "checking" });
  });

  autoUpdater.on("update-available", (info) => {
    send({
      status: "available",
      version: info.version,
      releaseName: info.releaseName,
    });
  });

  autoUpdater.on("update-not-available", (info) => {
    send({ status: "none", version: info.version });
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
    return {
      updateInfo: result?.updateInfo || null,
    };
  });

  ipcMain.handle("updater:install", () => {
    autoUpdater.quitAndInstall(false, true);
    return true;
  });

  // Check a few seconds after launch, then every 6 hours
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch(() => {});
  }, 5000);
  setInterval(() => {
    autoUpdater.checkForUpdates().catch(() => {});
  }, 6 * 60 * 60 * 1000);

  return { enabled: true };
}

module.exports = { setupAutoUpdater };
