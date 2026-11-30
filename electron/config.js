// Shared Spotify app Client ID for all installs (PKCE — no secret needed).
// Friends only click Connect; they do not create their own Spotify developer app.
module.exports = {
  APP_NAME: "Idle Screen",
  APP_ID: "com.idlescreen.spotify",
  DEFAULT_SPOTIFY_CLIENT_ID: "0f6f04da439848238c247a5749e27f68",
  SPOTIFY_REDIRECT_URI: "http://127.0.0.1:47821/callback",
  UI_PORT: 47822,

  // Auto-update via GitHub Releases — set these, then: npm run release
  // Example: owner "leroyzn", repo "idle-screen"
  UPDATE_OWNER: "acpanel87-tech",
  UPDATE_REPO: "idle-screen",
};
