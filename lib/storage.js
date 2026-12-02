// storage.js — typed wrapper around chrome.storage.local
// Shared by popup, options, content and background via importScripts/dynamic import.

export const DEFAULTS = {
  githubToken: "",
  githubUsername: "",
  repoOwner: "",
  repoName: "leetcode-solutions",
  branch: "main",
  autoPush: true,
  pushOnlyAccepted: true,
  includeExamples: true,
  includeTags: true,
  folderStructure: "numbered", // "numbered" | "flat" | "difficulty"
  commitPrefix: "solve",       // e.g. "solve(two-sum): accepted"
  createRepoIfMissing: true,
  repoPrivate: true,
  privacyAccepted: false,
  fileLanguageMap: {},
  history: [],                  // recent pushes
  totalSynced: 0,
};

export async function getSettings() {
  const stored = await chrome.storage.local.get(DEFAULTS);
  return stored;
}

export async function setSettings(patch) {
  await chrome.storage.local.set(patch);
}

export async function clearToken() {
  await chrome.storage.local.remove(["githubToken", "githubUsername", "repoOwner"]);
}

export async function addHistory(entry) {
  const { history = [] } = await chrome.storage.local.get("history");
  const next = [entry, ...history].slice(0, 25);
  await chrome.storage.local.set({ history: next });
}

export async function incrementSynced() {
  const { totalSynced = 0 } = await chrome.storage.local.get("totalSynced");
  await chrome.storage.local.set({ totalSynced: totalSynced + 1 });
}

export function onSettingsChanged(cb) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    cb(changes);
  });
}

// ---- Sync state tracking (per submission ID) ----
// Records whether a specific LeetCode submission has been pushed to GitHub.
// Keyed by submissionId (string). Pruned to last 200 entries.

export async function getSyncState(submissionId) {
  const { syncState = {} } = await chrome.storage.local.get("syncState");
  return syncState[String(submissionId)] || null;
}

export async function setSyncState(submissionId, state) {
  const { syncState = {} } = await chrome.storage.local.get("syncState");
  syncState[String(submissionId)] = { ...state, at: Date.now() };
  // Prune old entries (keep most recent 200)
  const ids = Object.keys(syncState);
  if (ids.length > 200) {
    const sorted = ids.sort((a, b) => (syncState[a].at || 0) - (syncState[b].at || 0));
    for (let i = 0; i < sorted.length - 200; i++) delete syncState[sorted[i]];
  }
  await chrome.storage.local.set({ syncState });
}

// ---- Synced slugs (for bulk import skip feature) ----
// Tracks which problem slugs have been pushed, regardless of submission ID.

export async function getSyncedSlugs() {
  const { syncedSlugs = [] } = await chrome.storage.local.get("syncedSlugs");
  return syncedSlugs;
}

export async function isSlugSynced(slug) {
  const slugs = await getSyncedSlugs();
  return slugs.includes(slug);
}

export async function markSlugSynced(slug) {
  const slugs = await getSyncedSlugs();
  if (!slugs.includes(slug)) {
    slugs.push(slug);
    await chrome.storage.local.set({ syncedSlugs: slugs });
  }
}
