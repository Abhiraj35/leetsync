import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = path.join(root, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const missing = [];

function requireFile(relativePath) {
  if (!fs.existsSync(path.join(root, relativePath))) missing.push(relativePath);
}

requireFile(manifest.action.default_popup);
requireFile(manifest.options_ui.page);
requireFile(manifest.background.service_worker);
requireFile("privacy.html");

for (const iconPath of Object.values(manifest.icons)) requireFile(iconPath);
for (const script of manifest.content_scripts.flatMap((entry) => entry.js)) requireFile(script);
for (const resource of manifest.web_accessible_resources.flatMap((entry) => entry.resources)) {
  if (resource.includes("*")) {
    const directory = resource.slice(0, resource.indexOf("*"));
    if (!fs.existsSync(path.join(root, directory))) missing.push(directory);
  } else {
    requireFile(resource);
  }
}

if (!/^\d+\.\d+\.\d+$/.test(manifest.version)) {
  throw new Error(`Invalid extension version: ${manifest.version}`);
}
if (missing.length) throw new Error(`Manifest references missing files: ${missing.join(", ")}`);

const pngDimensions = (relativePath) => {
  const data = fs.readFileSync(path.join(root, relativePath));
  if (data.readUInt32BE(0) !== 0x89504e47 || data.readUInt32BE(4) !== 0x0d0a1a0a) {
    throw new Error(`${relativePath} is not a PNG file`);
  }
  return [data.readUInt32BE(16), data.readUInt32BE(20)];
};

for (const [size, relativePath] of Object.entries(manifest.icons)) {
  const [width, height] = pngDimensions(relativePath);
  if (width !== Number(size) || height !== Number(size)) {
    throw new Error(`${relativePath} must be ${size}x${size}, found ${width}x${height}`);
  }
}

console.log(`Release validation passed for ${manifest.name} ${manifest.version}.`);
