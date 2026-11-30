const api = window.idleScreen;

const els = {
  statusDot: document.getElementById("statusDot"),
  nowLabel: document.getElementById("nowLabel"),
  playerShell: document.getElementById("playerShell"),
  videoVeil: document.getElementById("videoVeil"),
  fallback: document.getElementById("fallback"),
  fallbackArt: document.getElementById("fallbackArt"),
  fallbackKicker: document.getElementById("fallbackKicker"),
  fallbackTitle: document.getElementById("fallbackTitle"),
  fallbackArtist: document.getElementById("fallbackArtist"),
  hud: document.getElementById("hud"),
  hudTitle: document.getElementById("hudTitle"),
  hudArtist: document.getElementById("hudArtist"),
  hudVideoTitle: document.getElementById("hudVideoTitle"),
  stage: document.getElementById("stage"),
  settingsPanel: document.getElementById("settingsPanel"),
  clientIdInput: document.getElementById("clientIdInput"),
  btnConnect: document.getElementById("btnConnect"),
  btnDisconnect: document.getElementById("btnDisconnect"),
  settingsHint: document.getElementById("settingsHint"),
  togglePin: document.getElementById("togglePin"),
  toggleSync: document.getElementById("toggleSync"),
  syncOffsetLabel: document.getElementById("syncOffsetLabel"),
  btnSyncMinus: document.getElementById("btnSyncMinus"),
  btnSyncPlus: document.getElementById("btnSyncPlus"),
  btnSyncReset: document.getElementById("btnSyncReset"),
  btnPrev: document.getElementById("btnPrev"),
  btnPlayPause: document.getElementById("btnPlayPause"),
  btnNext: document.getElementById("btnNext"),
  btnNextVideo: document.getElementById("btnNextVideo"),
  iconPlay: document.getElementById("iconPlay"),
  iconPause: document.getElementById("iconPause"),
  btnPin: document.getElementById("btnPin"),
  btnSettings: document.getElementById("btnSettings"),
  btnMinimize: document.getElementById("btnMinimize"),
  btnFullscreen: document.getElementById("btnFullscreen"),
  btnClose: document.getElementById("btnClose"),
  btnCloseSettings: document.getElementById("btnCloseSettings"),
  linkDashboard: document.getElementById("linkDashboard"),
  titlebar: document.getElementById("titlebar"),
  chromeHotzone: document.getElementById("chromeHotzone"),
  seekBar: document.getElementById("seekBar"),
  seekFill: document.getElementById("seekFill"),
  seekThumb: document.getElementById("seekThumb"),
  settingsTitle: document.getElementById("settingsTitle"),
  settingsLead: document.getElementById("settingsLead"),
  prefsBlock: document.getElementById("prefsBlock"),
  updateRow: document.getElementById("updateRow"),
  updateLabel: document.getElementById("updateLabel"),
  btnCheckUpdate: document.getElementById("btnCheckUpdate"),
  btnInstallUpdate: document.getElementById("btnInstallUpdate"),
  updateToast: document.getElementById("updateToast"),
  updateToastText: document.getElementById("updateToastText"),
  btnToastUpdate: document.getElementById("btnToastUpdate"),
};

const state = {
  authenticated: false,
  alwaysOnTop: true,
  syncProgress: true,
  userOffsetMs: Number(localStorage.getItem("idle.userOffsetMs") || 0),
  currentTrackId: null,
  currentTrackDurationMs: 0,
  videoPool: [],
  videoIndex: 0,
  activeVideo: null,
  introMs: 0,
  player: null,
  ytReady: false,
  loadingVideos: false,
  lastProgressMs: 0,
  lastPollAt: 0,
  isPlaying: false,
  pollTimer: null,
  syncTimer: null,
  hideChromeTimer: null,
  hudTimer: null,
  seeking: false,
  chromeLocked: false,
  scrubbing: false,
  scrubRatio: 0,
  awaitingPlayback: false,
  introRefined: false,
  lastSeekAt: 0,
};

function setHint(message, isError = false) {
  els.settingsHint.textContent = message || "";
  els.settingsHint.classList.toggle("error", Boolean(isError));
}

function setStatus(mode, label) {
  els.statusDot.classList.remove("live", "warn");
  if (mode) els.statusDot.classList.add(mode);
  els.nowLabel.textContent = label;
}

function updateOffsetLabel() {
  const seconds = state.userOffsetMs / 1000;
  const sign = seconds > 0 ? "+" : "";
  els.syncOffsetLabel.textContent = `${sign}${seconds.toFixed(1)}s`;
}

function showFallback({ kicker, title, artist, image }) {
  els.fallback.classList.remove("hidden");
  els.playerShell.classList.remove("visible");
  hideVideoVeil();
  els.fallbackKicker.textContent = kicker;
  els.fallbackTitle.textContent = title;
  els.fallbackArtist.textContent = artist;
  els.fallbackArt.style.backgroundImage = image ? `url("${image}")` : "none";
}

function showVideoVeil(image) {
  if (image) {
    els.videoVeil.style.backgroundImage = `linear-gradient(180deg, rgba(0,0,0,.25), rgba(0,0,0,.65)), url("${image}")`;
  } else {
    els.videoVeil.style.backgroundImage = "";
  }
  els.videoVeil.classList.add("visible");
}

function hideVideoVeil() {
  els.videoVeil.classList.remove("visible");
}

function showVideoHud(track, video) {
  els.hudTitle.textContent = track.name;
  els.hudArtist.textContent = track.artists;
  els.hudVideoTitle.textContent = video ? video.title : "";
}

function updatePlayPauseIcon(playing) {
  els.iconPause.classList.toggle("hidden", !playing);
  els.iconPlay.classList.toggle("hidden", playing);
  els.btnPlayPause.title = playing ? "Pause" : "Play";
}

function updateNextVideoButton() {
  const hasMore = state.videoPool.length > 1;
  els.btnNextVideo.hidden = !hasMore;
}

function setSeekVisual(ratio) {
  const pct = Math.max(0, Math.min(1, ratio)) * 100;
  els.seekFill.style.width = `${pct}%`;
  els.seekThumb.style.left = `${pct}%`;
}

function updateSeekBar() {
  if (state.scrubbing) return;
  const duration = state.currentTrackDurationMs || 0;
  if (!duration) {
    setSeekVisual(0);
    return;
  }
  setSeekVisual(estimatedSpotifyProgressMs() / duration);
}

function ratioFromPointer(clientX) {
  const rect = els.seekBar.getBoundingClientRect();
  if (!rect.width) return 0;
  return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
}

async function seekToRatio(ratio) {
  const duration = state.currentTrackDurationMs || 0;
  if (!duration) return;
  const positionMs = Math.round(duration * Math.max(0, Math.min(1, ratio)));
  state.lastProgressMs = positionMs;
  state.lastPollAt = Date.now();
  setSeekVisual(ratio);
  try {
    await api.seek(positionMs);
    softSync(true);
    setTimeout(poll, 300);
  } catch (err) {
    const message = cleanErrorMessage(err);
    setHint(message, true);
    openSettings();
    if (/permissions missing|reconnect|reauth/i.test(message)) {
      reconnectForControls();
    }
  }
}

function estimatedSpotifyProgressMs() {
  if (!state.isPlaying) return state.lastProgressMs;
  const elapsed = Date.now() - state.lastPollAt;
  return Math.min(
    state.currentTrackDurationMs || Number.MAX_SAFE_INTEGER,
    state.lastProgressMs + Math.max(0, elapsed)
  );
}

function targetVideoTimeSec(progressMs = estimatedSpotifyProgressMs()) {
  const intro = state.introMs || 0;
  const ms = (progressMs || 0) + intro + (state.userOffsetMs || 0);
  return Math.max(0, ms / 1000);
}

// YouTube picks stream quality from player pixel size — keep an HD canvas and scale it down
const HD_WIDTH = 1920;
const HD_HEIGHT = 1080;

function disableCaptions(player = state.player) {
  if (!player) return;
  try {
    player.unloadModule?.("captions");
    player.unloadModule?.("cc");
    player.setOption?.("captions", "track", {});
  } catch {
    // ignore — some embeds block caption APIs
  }
}

function forceMaxQuality(player = state.player) {
  if (!player) return;
  try {
    // Best-effort; YouTube may ignore, size trick below is the real lever
    player.setPlaybackQuality?.("highres");
    player.setPlaybackQualityRange?.("highres", "highres");
  } catch {
    // ignore
  }
}

function fitHdPlayer() {
  const shell = els.playerShell;
  if (!shell) return;

  const rect = shell.getBoundingClientRect();
  if (!rect.width || !rect.height) return;

  if (state.player?.setSize) {
    state.player.setSize(HD_WIDTH, HD_HEIGHT);
  }

  const node =
    shell.querySelector("iframe") || document.getElementById("playerHost");
  if (!node) return;

  const scale = Math.max(rect.width / HD_WIDTH, rect.height / HD_HEIGHT);
  const scaledW = HD_WIDTH * scale;
  const scaledH = HD_HEIGHT * scale;

  node.style.width = `${HD_WIDTH}px`;
  node.style.height = `${HD_HEIGHT}px`;
  node.style.transformOrigin = "0 0";
  node.style.transform = `scale(${scale})`;
  node.style.left = `${(rect.width - scaledW) / 2}px`;
  node.style.top = `${(rect.height - scaledH) / 2}px`;
}

function ensurePlayer() {
  return new Promise((resolve) => {
    if (state.player) {
      resolve(state.player);
      return;
    }

    const boot = () => {
      const playerVars = {
        autoplay: 1,
        controls: 0,
        disablekb: 1,
        fs: 0,
        modestbranding: 1,
        rel: 0,
        playsinline: 1,
        iv_load_policy: 3,
        cc_load_policy: 0,
        cc_lang_pref: "",
      };
      if (window.location.protocol.startsWith("http")) {
        playerVars.origin = window.location.origin;
      }

      state.player = new YT.Player("playerHost", {
        width: HD_WIDTH,
        height: HD_HEIGHT,
        playerVars,
        events: {
          onReady: (event) => {
            state.ytReady = true;
            event.target.mute();
            disableCaptions(event.target);
            forceMaxQuality(event.target);
            fitHdPlayer();
            resolve(event.target);
          },
          onStateChange: (event) => {
            if (event.data === YT.PlayerState.BUFFERING) {
              event.target.mute();
              // Keep veil up only while the first frame hasn't arrived yet
              if (state.awaitingPlayback) {
                els.videoVeil.classList.add("visible");
              }
            }
            if (event.data === YT.PlayerState.PLAYING) {
              event.target.mute();
              disableCaptions(event.target);

              if (!state.introRefined) {
                const before = state.introMs;
                refineIntroFromDuration();
                state.introRefined = true;
                // One optional correction if intro estimate changed a lot
                if (Math.abs((state.introMs || 0) - (before || 0)) > 2000) {
                  softSync(true);
                }
              }

              state.awaitingPlayback = false;
              hideVideoVeil();
            }
            if (event.data === YT.PlayerState.ENDED) {
              cycleVideo(1);
            }
          },
          onError: () => {
            cycleVideo(1);
          },
        },
      });
    };

    if (window.YT && window.YT.Player) {
      boot();
    } else {
      const previous = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        if (typeof previous === "function") previous();
        boot();
      };
    }
  });
}

function refineIntroFromDuration() {
  if (!state.player || !state.currentTrackDurationMs) return;
  try {
    const videoDurationSec = state.player.getDuration?.() || 0;
    if (!videoDurationSec || videoDurationSec < 5) return;

    const trackSec = state.currentTrackDurationMs / 1000;
    const deltaSec = videoDurationSec - trackSec;

    // Prefer measured duration over search metadata for intro estimate
    if (deltaSec >= 2 && deltaSec <= 45) {
      state.introMs = Math.round(deltaSec * 1000);
      if (state.activeVideo) state.activeVideo.introMs = state.introMs;
    } else if (Math.abs(deltaSec) <= 2) {
      state.introMs = 0;
      if (state.activeVideo) state.activeVideo.introMs = 0;
    }
  } catch {
    // ignore
  }
}

async function loadVideo(video, progressMs = 0) {
  if (!video) return;
  const player = await ensurePlayer();
  state.activeVideo = video;
  state.introMs = video.introMs || 0;
  state.introRefined = false;
  state.awaitingPlayback = true;

  const startSeconds = state.syncProgress
    ? targetVideoTimeSec(progressMs)
    : 0;

  // Cover YouTube's spinner until real playback starts
  showVideoVeil(state.pendingCoverImage || null);

  player.mute();
  disableCaptions(player);
  fitHdPlayer();
  if (typeof player.loadVideoById === "function") {
    player.loadVideoById({
      videoId: video.id,
      startSeconds: Math.floor(startSeconds),
      suggestedQuality: "highres",
    });
  }
  forceMaxQuality(player);
  player.playVideo();
  els.playerShell.classList.add("visible");
  els.fallback.classList.add("hidden");
  requestAnimationFrame(fitHdPlayer);
}

function softSync(force = false) {
  if (!state.syncProgress || !state.player || !state.ytReady || !state.isPlaying) {
    return;
  }
  if (state.awaitingPlayback) return;
  if (state.seeking && !force) return;
  // Avoid seek spam that triggers the YouTube spinner
  if (!force && Date.now() - state.lastSeekAt < 4000) return;

  try {
    const target = targetVideoTimeSec();
    const current = state.player.getCurrentTime?.() || 0;
    const drift = Math.abs(current - target);

    // Only correct meaningful drift — micro-seeks cause endless buffering UI
    if (force || drift > 2.5) {
      state.seeking = true;
      state.lastSeekAt = Date.now();
      state.player.mute();
      state.player.seekTo(target, true);
      state.player.playVideo();
      setTimeout(() => {
        state.seeking = false;
      }, 600);
    } else {
      const ytState = state.player.getPlayerState?.();
      if (ytState === YT.PlayerState.PAUSED || ytState === YT.PlayerState.CUED) {
        state.player.mute();
        state.player.playVideo();
      }
    }
  } catch {
    state.seeking = false;
  }
}

async function fetchVideosForTrack(track) {
  const query = `${track.artists} ${track.name}`;
  state.loadingVideos = true;
  setStatus("warn", `Finding video · ${track.name}`);
  try {
    const videos = await api.searchVideos(query, track.id, track.durationMs);
    state.videoPool = videos || [];
    state.videoIndex = 0;
    updateNextVideoButton();
    return state.videoPool;
  } finally {
    state.loadingVideos = false;
  }
}

async function playCurrentPoolVideo(track, progressMs) {
  const video = state.videoPool[state.videoIndex];
  if (!video) {
    showFallback({
      kicker: "No video found",
      title: track.name,
      artist: `${track.artists} · showing album art instead`,
      image: track.image,
    });
    showVideoHud(track, null);
    setStatus("live", `${track.name} · ${track.artists}`);
    return;
  }

  showVideoHud(track, video);
  updateNextVideoButton();
  setStatus("live", `${track.name} · ${track.artists}`);
  state.pendingCoverImage = track.image || null;
  await loadVideo(video, progressMs);
}

async function cycleVideo(step = 1) {
  if (state.videoPool.length < 2 || !state.currentTrackId) return;
  state.videoIndex =
    (state.videoIndex + step + state.videoPool.length) % state.videoPool.length;
  const trackName = els.hudTitle.textContent;
  const artists = els.hudArtist.textContent;
  const video = state.videoPool[state.videoIndex];
  els.hudVideoTitle.textContent = video.title;
  updateNextVideoButton();
  setStatus("live", `${trackName} · ${artists}`);
  await loadVideo(video, state.syncProgress ? estimatedSpotifyProgressMs() : 0);
}

function cleanErrorMessage(err) {
  const raw = String(err?.message || err || "Something went wrong");
  if (raw.toLowerCase().includes("permissions missing")) {
    return "Permissions missing — click Connect Spotify again to allow play/pause/next.";
  }
  return raw
    .replace(/^Error invoking remote method '[^']+':\s*/i, "")
    .replace(/^Error:\s*/i, "")
    .trim();
}

async function reconnectForControls() {
  const settings = await api.getSettings();
  const clientId =
    els.clientIdInput.value.trim() ||
    settings.spotifyClientId ||
    settings.defaultClientId ||
    "";
  openSettings();
  setHint("Approve playback control in the browser window…");
  els.btnConnect.textContent = "Reconnect Spotify";
  try {
    await api.setClientId(clientId || undefined);
    await api.login(clientId || undefined);
  } catch (err) {
    setHint(cleanErrorMessage(err), true);
  }
}

async function spotifyControl(action) {
  try {
    await api.control(action);
    setTimeout(poll, 350);
  } catch (err) {
    const message = cleanErrorMessage(err);
    setHint(message, true);
    openSettings();
    if (/permissions missing|reconnect|reauth/i.test(message)) {
      // Kick off a fresh login with the new scopes
      reconnectForControls();
    }
  }
}

function nudgeOffset(deltaMs) {
  state.userOffsetMs = Math.max(-60000, Math.min(60000, state.userOffsetMs + deltaMs));
  localStorage.setItem("idle.userOffsetMs", String(state.userOffsetMs));
  updateOffsetLabel();
  softSync(true);
}

async function handlePlayback(payload) {
  if (!payload.authenticated) {
    state.authenticated = false;
    state.currentTrackId = null;
    state.isPlaying = false;
    setStatus("warn", "Not connected");
    showFallback({
      kicker: "Spotify not connected",
      title: "Connect once, then leave it running",
      artist: "Open settings and tap Connect with Spotify.",
      image: null,
    });
    els.btnDisconnect.hidden = true;
    return;
  }

  state.authenticated = true;
  els.btnDisconnect.hidden = false;

  if (!payload.track) {
    state.currentTrackId = null;
    state.isPlaying = false;
    setStatus("warn", "Nothing playing");
    showFallback({
      kicker: "Idle",
      title: "No track playing",
      artist: "Start something in Spotify and the video will follow.",
      image: null,
    });
    return;
  }

  const track = payload.track;
  if (!state.scrubbing) {
    state.lastProgressMs = payload.progressMs || 0;
    state.lastPollAt = Date.now();
  }
  state.isPlaying = Boolean(payload.playing);
  state.currentTrackDurationMs = track.durationMs || 0;
  updatePlayPauseIcon(state.isPlaying);
  updateSeekBar();

  if (track.id !== state.currentTrackId) {
    state.currentTrackId = track.id;
    state.activeVideo = null;
    state.introMs = 0;
    showFallback({
      kicker: payload.playing ? "Loading video" : "Paused",
      title: track.name,
      artist: track.artists,
      image: track.image,
    });
    showVideoHud(track, null);

    try {
      await fetchVideosForTrack(track);
      await playCurrentPoolVideo(track, payload.progressMs || 0);
    } catch (err) {
      showFallback({
        kicker: "Video search failed",
        title: track.name,
        artist: err.message || "Could not find a YouTube video",
        image: track.image,
      });
      setStatus("warn", track.name);
    }
    return;
  }

  if (state.syncProgress && payload.playing) {
    softSync(false);
  }

  if (!payload.playing && state.player) {
    try {
      state.player.pauseVideo();
    } catch {
      // ignore
    }
    setStatus("warn", `Paused · ${track.name}`);
  } else if (payload.playing) {
    setStatus("live", `${track.name} · ${track.artists}`);
  }
}

async function poll() {
  try {
    const payload = await api.getNowPlaying();
    await handlePlayback(payload);
  } catch (err) {
    setStatus("warn", "Spotify error");
    setHint(err.message || "Failed to read Spotify playback", true);
  }
}

function startPolling() {
  stopPolling();
  poll();
  state.pollTimer = setInterval(poll, 1000);
  state.syncTimer = setInterval(() => {
    softSync(false);
    updateSeekBar();
  }, 250);
}

function stopPolling() {
  if (state.pollTimer) {
    clearInterval(state.pollTimer);
    state.pollTimer = null;
  }
  if (state.syncTimer) {
    clearInterval(state.syncTimer);
    state.syncTimer = null;
  }
}

function openSettings() {
  els.settingsPanel.hidden = false;
  document.body.classList.add("settings-open", "chrome-visible");
  state.chromeLocked = true;
  clearTimeout(state.hideChromeTimer);
}

function closeSettings() {
  els.settingsPanel.hidden = true;
  document.body.classList.remove("settings-open");
  state.chromeLocked = false;
  scheduleChromeHide(1200);
}

function showChrome() {
  document.body.classList.add("chrome-visible");
}

function hideChrome() {
  if (document.body.classList.contains("settings-open") || state.chromeLocked) {
    return;
  }
  document.body.classList.remove("chrome-visible");
  els.stage.classList.remove("show-hud");
}

function scheduleChromeHide(delayMs = 1800) {
  clearTimeout(state.hideChromeTimer);
  state.hideChromeTimer = setTimeout(() => {
    if (state.chromeLocked) return;
    hideChrome();
  }, delayMs);
}

function lockChrome() {
  state.chromeLocked = true;
  showChrome();
  clearTimeout(state.hideChromeTimer);
}

function unlockChromeSoon() {
  state.chromeLocked = false;
  scheduleChromeHide(1400);
}

function revealChromeTemporarily() {
  if (document.body.classList.contains("settings-open")) return;
  showChrome();
  els.stage.classList.add("show-hud");
  if (!state.chromeLocked) scheduleChromeHide(2000);
}

async function applySettings(settings) {
  state.authenticated = Boolean(settings.authenticated);
  state.alwaysOnTop = Boolean(settings.alwaysOnTop);
  els.clientIdInput.value = settings.spotifyClientId || settings.defaultClientId || "";
  els.togglePin.checked = state.alwaysOnTop;
  els.btnPin.classList.toggle("active", state.alwaysOnTop);
  els.btnDisconnect.hidden = !state.authenticated;
  els.btnCloseSettings.hidden = !state.authenticated;
  els.prefsBlock.hidden = !state.authenticated;
  els.btnConnect.textContent = state.authenticated
    ? "Reconnect Spotify"
    : "Connect with Spotify";
  els.settingsTitle.textContent = state.authenticated
    ? "Settings"
    : "Connect Spotify";
  els.settingsLead.textContent = state.authenticated
    ? "Tweaks for sync and window behavior. Reconnect only if controls stop working."
    : "One click. Spotify keeps the sound — this window finds matching muted YouTube music videos.";

  if (!state.authenticated) {
    openSettings();
    setStatus("warn", "Connect Spotify");
    showFallback({
      kicker: "Welcome",
      title: "Idle Screen",
      artist: "Connect with Spotify to start your music video idle screen.",
      image: null,
    });
  } else {
    closeSettings();
    startPolling();
  }
}

function hideUpdateToast() {
  els.updateToast.hidden = true;
  els.btnInstallUpdate.hidden = true;
}

function handleUpdaterStatus(payload) {
  if (!payload) return;
  const { status, version, percent, message } = payload;

  if (status === "checking") {
    els.updateLabel.textContent = "Checking for updates…";
    hideUpdateToast();
  } else if (status === "available") {
    els.updateLabel.textContent = `Update ${version} found — downloading…`;
    hideUpdateToast();
  } else if (status === "downloading") {
    const pct = Math.round(percent || 0);
    els.updateLabel.textContent = `Downloading update… ${pct}%`;
    hideUpdateToast();
  } else if (status === "ready") {
    els.updateLabel.textContent = `Update ${version} ready`;
    els.btnInstallUpdate.hidden = false;
    els.updateToast.hidden = false;
    els.updateToastText.textContent = `v${version} ready to install`;
  } else if (status === "none") {
    els.updateLabel.textContent = `You’re on the latest version${version ? ` (v${version})` : ""}`;
    hideUpdateToast();
  } else if (status === "error") {
    els.updateLabel.textContent = message || "Update check failed";
    hideUpdateToast();
  }
}

async function init() {
  updateOffsetLabel();
  window.addEventListener("resize", fitHdPlayer);
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(() => fitHdPlayer()).observe(els.playerShell);
  }

  try {
    const version = await api.getVersion?.();
    if (version) {
      els.updateLabel.textContent = `Version ${version}`;
    }
  } catch {
    els.updateLabel.textContent = "Updates available after install";
  }

  api.onUpdaterStatus?.(handleUpdaterStatus);

  els.btnCheckUpdate?.addEventListener("click", async () => {
    try {
      els.updateLabel.textContent = "Checking for updates…";
      await api.checkForUpdates();
    } catch (err) {
      els.updateLabel.textContent =
        cleanErrorMessage(err) || "Update check unavailable in this build";
    }
  });

  const install = async () => {
    try {
      await api.installUpdate();
    } catch (err) {
      els.updateLabel.textContent = cleanErrorMessage(err);
    }
  };
  els.btnInstallUpdate?.addEventListener("click", install);
  els.btnToastUpdate?.addEventListener("click", install);

  const settings = await api.getSettings();
  await applySettings(settings);

  const savedSync = localStorage.getItem("idle.syncProgress");
  state.syncProgress = savedSync === null ? true : savedSync === "1";
  els.toggleSync.checked = state.syncProgress;

  api.onAuthSuccess(async () => {
    setHint("Connected to Spotify.");
    const next = await api.getSettings();
    await applySettings(next);
  });

  els.btnSettings.addEventListener("click", openSettings);
  els.btnCloseSettings.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    closeSettings();
  });
  els.btnMinimize.addEventListener("click", () => api.minimize());
  els.btnClose.addEventListener("click", () => api.close());
  els.btnFullscreen.addEventListener("click", async () => {
    await api.toggleFullscreen();
    revealChromeTemporarily();
  });

  els.btnPin.addEventListener("click", async () => {
    state.alwaysOnTop = !state.alwaysOnTop;
    await api.setAlwaysOnTop(state.alwaysOnTop);
    els.btnPin.classList.toggle("active", state.alwaysOnTop);
    els.togglePin.checked = state.alwaysOnTop;
  });

  els.togglePin.addEventListener("change", async () => {
    state.alwaysOnTop = els.togglePin.checked;
    await api.setAlwaysOnTop(state.alwaysOnTop);
    els.btnPin.classList.toggle("active", state.alwaysOnTop);
  });

  els.toggleSync.addEventListener("change", () => {
    state.syncProgress = els.toggleSync.checked;
    localStorage.setItem("idle.syncProgress", state.syncProgress ? "1" : "0");
    if (state.syncProgress) softSync(true);
  });

  els.btnSyncMinus.addEventListener("click", () => nudgeOffset(-1000));
  els.btnSyncPlus.addEventListener("click", () => nudgeOffset(1000));
  els.btnSyncReset.addEventListener("click", () => {
    state.userOffsetMs = 0;
    localStorage.setItem("idle.userOffsetMs", "0");
    updateOffsetLabel();
    softSync(true);
  });

  els.btnPrev.addEventListener("click", () => spotifyControl("previous"));
  els.btnNext.addEventListener("click", () => spotifyControl("next"));
  els.btnPlayPause.addEventListener("click", () => {
    spotifyControl(state.isPlaying ? "pause" : "play");
  });
  els.btnNextVideo.addEventListener("click", () => cycleVideo(1));

  const onScrubMove = (clientX) => {
    state.scrubRatio = ratioFromPointer(clientX);
    setSeekVisual(state.scrubRatio);
  };

  els.seekBar.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    lockChrome();
    state.scrubbing = true;
    els.seekBar.classList.add("dragging");
    els.seekBar.setPointerCapture?.(e.pointerId);
    onScrubMove(e.clientX);
  });

  els.seekBar.addEventListener("pointermove", (e) => {
    if (!state.scrubbing) return;
    onScrubMove(e.clientX);
  });

  const endScrub = async (e) => {
    if (!state.scrubbing) return;
    state.scrubbing = false;
    els.seekBar.classList.remove("dragging");
    if (e?.pointerId != null) {
      try {
        els.seekBar.releasePointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
    }
    await seekToRatio(state.scrubRatio);
  };

  els.seekBar.addEventListener("pointerup", endScrub);
  els.seekBar.addEventListener("pointercancel", endScrub);

  els.btnConnect.addEventListener("click", async () => {
    const clientId = els.clientIdInput.value.trim();
    try {
      els.btnConnect.disabled = true;
      setHint("Opening Spotify — approve access, then you’re done…");
      await api.setClientId(clientId || undefined);
      await api.login(clientId || undefined);
    } catch (err) {
      setHint(cleanErrorMessage(err), true);
    } finally {
      els.btnConnect.disabled = false;
    }
  });

  els.btnDisconnect.addEventListener("click", async () => {
    await api.logout();
    stopPolling();
    state.authenticated = false;
    state.currentTrackId = null;
    els.btnDisconnect.hidden = true;
    openSettings();
    setHint("Disconnected.");
    setStatus("warn", "Not connected");
    showFallback({
      kicker: "Disconnected",
      title: "Connect Spotify again",
      artist: "Your Client ID is still saved locally.",
      image: null,
    });
  });

  els.linkDashboard.addEventListener("click", (e) => {
    e.preventDefault();
    window.open("https://developer.spotify.com/dashboard", "_blank");
  });

  // Use Y position only — YouTube iframe steals event targets and was
  // making the bar flicker away while hovering/clicking.
  document.addEventListener(
    "mousemove",
    (e) => {
      if (document.body.classList.contains("settings-open")) return;

      if (e.clientY <= 86) {
        lockChrome();
        els.stage.classList.add("show-hud");
        return;
      }

      if (state.chromeLocked) {
        unlockChromeSoon();
      } else {
        scheduleChromeHide(1000);
      }

      clearTimeout(state.hudTimer);
      state.hudTimer = setTimeout(() => {
        els.stage.classList.remove("show-hud");
      }, 1200);
    },
    { passive: true }
  );

  els.chromeHotzone.addEventListener("mouseenter", lockChrome);
  els.titlebar.addEventListener("mouseenter", lockChrome);
  els.titlebar.addEventListener("mouseleave", (e) => {
    if (document.body.classList.contains("settings-open")) return;
    if (e.clientY <= 86) return;
    unlockChromeSoon();
  });

  // Start clean once connected/playing
  scheduleChromeHide(2500);

  document.addEventListener("keydown", (e) => {
    if (e.key === "f" || e.key === "F") {
      els.btnFullscreen.click();
    } else if (e.key === "n" || e.key === "N") {
      cycleVideo(1);
    } else if (e.key === "[") {
      nudgeOffset(-1000);
    } else if (e.key === "]") {
      nudgeOffset(1000);
    } else if (e.key === "Escape") {
      closeSettings();
    } else if (e.key === " ") {
      e.preventDefault();
      spotifyControl(state.isPlaying ? "pause" : "play");
    } else if (e.key === "ArrowRight") {
      spotifyControl("next");
    } else if (e.key === "ArrowLeft") {
      spotifyControl("previous");
    }
  });
}

init().catch((err) => {
  setHint(err.message || "Failed to start", true);
  openSettings();
});
