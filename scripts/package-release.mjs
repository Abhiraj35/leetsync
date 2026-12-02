import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const releaseDir = path.join(root, "release");
const output = path.join(releaseDir, `leetcode-github-sync-v${manifest.version}.zip`);
fs.mkdirSync(releaseDir, { recursive: true });
if (fs.existsSync(output)) fs.rmSync(output);

const entries = [
  "manifest.json",
  "background.js",
  "content.js",
  "inject.js",
  "import.html",
  "import.js",
  "options.html",
  "options.js",
  "popup.html",
  "popup.js",
  "privacy.html",
  "styles.css",
  "icons",
  "lib",
];

execFileSync("zip", ["-qr", output, ...entries], { cwd: root, stdio: "inherit" });
console.log(`Created ${path.relative(root, output)}`);
