// debug.js — lightweight debug log buffer stored in chrome.storage.local.
// Shared by all extension contexts via dynamic import.

const KEY = "debugLog";
const MAX = 80;

export async function log(message, data = undefined) {
  const entry = {
    t: Date.now(),
    msg: message,
    data: data === undefined ? undefined : safe(data),
  };
  try {
    const { [KEY]: existing = [] } = await chrome.storage.local.get(KEY);
    const next = [entry, ...existing].slice(0, MAX);
    await chrome.storage.local.set({ [KEY]: next });
  } catch (e) {
    // storage might be unavailable in rare cases; fall back to console
  }
  // Also emit to console so it shows in the page / service-worker devtools.
  try {
    console.log(`[LC-Sync] ${message}`, data === undefined ? "" : data);
  } catch (e) {}
}

export async function getLog() {
  const { [KEY]: existing = [] } = await chrome.storage.local.get(KEY);
  return existing;
}

export async function clearLog() {
  await chrome.storage.local.set({ [KEY]: [] });
}

function safe(v) {
  try {
    JSON.stringify(v);
    return v;
  } catch {
    return String(v);
  }
}

export function fmtTime(ts) {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour12: false }) + "." + String(d.getMilliseconds()).padStart(3, "0");
}
