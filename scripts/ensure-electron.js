const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const electronDir = path.join(__dirname, "..", "node_modules", "electron");
const distDir = path.join(electronDir, "dist");
const exePath = path.join(distDir, "electron.exe");
const pathFile = path.join(electronDir, "path.txt");

function writePathFile() {
  fs.writeFileSync(pathFile, "electron.exe", "utf8");
}

async function main() {
  if (process.platform !== "win32") {
    // Default installer is fine on non-Windows for now.
    require(path.join(electronDir, "install.js"));
    return;
  }

  if (fs.existsSync(exePath)) {
    writePathFile();
    return;
  }

  try {
    require(path.join(electronDir, "install.js"));
  } catch {
    // Fall through to manual extract.
  }

  if (fs.existsSync(exePath)) {
    writePathFile();
    return;
  }

  const { downloadArtifact } = require("@electron/get");
  const { version } = require(path.join(electronDir, "package.json"));
  const zipPath = await downloadArtifact({
    version,
    artifactName: "electron",
    platform: "win32",
    arch: process.arch === "arm64" ? "arm64" : "x64",
  });

  fs.mkdirSync(distDir, { recursive: true });
  execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${distDir.replace(/'/g, "''")}' -Force`,
    ],
    { stdio: "inherit" }
  );
  writePathFile();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
