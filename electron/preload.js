const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("idleScreen", {
  getSettings: () => ipcRenderer.invoke("settings:get"),
  setClientId: (clientId) => ipcRenderer.invoke("settings:set-client-id", clientId),
  login: (clientId) => ipcRenderer.invoke("spotify:login", clientId),
  logout: () => ipcRenderer.invoke("spotify:logout"),
  getNowPlaying: () => ipcRenderer.invoke("spotify:now-playing"),
  control: (action) => ipcRenderer.invoke("spotify:control", action),
  seek: (positionMs) => ipcRenderer.invoke("spotify:seek", positionMs),
  searchVideos: (query, trackId, durationMs) =>
    ipcRenderer.invoke("youtube:search", { query, trackId, durationMs }),
  minimize: () => ipcRenderer.invoke("window:minimize"),
  toggleFullscreen: () => ipcRenderer.invoke("window:toggle-fullscreen"),
  isFullscreen: () => ipcRenderer.invoke("window:is-fullscreen"),
  setAlwaysOnTop: (enabled) =>
    ipcRenderer.invoke("window:set-always-on-top", enabled),
  close: () => ipcRenderer.invoke("window:close"),
  setOpacity: (opacity) => ipcRenderer.invoke("window:set-opacity", opacity),
  onAuthSuccess: (callback) => {
    const handler = () => callback();
    ipcRenderer.on("spotify:auth-success", handler);
    return () => ipcRenderer.removeListener("spotify:auth-success", handler);
  },
  getVersion: () => ipcRenderer.invoke("updater:version"),
  checkForUpdates: () => ipcRenderer.invoke("updater:check"),
  installUpdate: () => ipcRenderer.invoke("updater:install"),
  onUpdaterStatus: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("updater:status", handler);
    return () => ipcRenderer.removeListener("updater:status", handler);
  },
});
