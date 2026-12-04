import { getSettings, setSettings, onSettingsChanged } from "./lib/storage.js";
import { getLog, clearLog, fmtTime } from "./lib/debug.js";

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : "#";
  } catch {
    return "#";
  }
}

function diffClass(d) {
  return (d || "").toLowerCase();
}

function timeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

function renderHistory(history) {
  const list = $("historyList");
  if (!history || !history.length) {
    list.innerHTML = `<div class="empty">No submissions synced yet.<br/>Solve a problem on LeetCode to get started.</div>`;
    return;
  }
  list.innerHTML = history
    .slice(0, 8)
    .map(
      (h) => `
      <a class="history-item" href="${escapeHtml(safeUrl(h.url))}" target="_blank" rel="noopener">
        <span class="badge-pill ${escapeHtml(diffClass(h.difficulty))}">${escapeHtml(h.difficulty || "?")}</span>
        <span class="info">
          <span class="title">#${escapeHtml(h.questionId || "")} ${escapeHtml(h.title)}</span>
          <span class="meta">
            <span>${escapeHtml(h.lang)}</span>
            ${h.runtime ? `<span>· ${escapeHtml(h.runtime)}</span>` : ""}
            <span>· ${timeAgo(h.at)}</span>
          </span>
        </span>
      </a>`
    )
    .join("");
}

async function renderDebugLog() {
  const panel = $("debugPanel");
  if (!panel.classList.contains("open")) return;
  const log = await getLog();
  const box = $("debugLog");
  if (!log.length) {
    box.innerHTML = `<span style="color:var(--text-dim)">No log entries yet. Submit a problem on LeetCode to see activity.</span>`;
    return;
  }
  box.innerHTML = log
    .map((e) => {
      const dataStr = e.data !== undefined ? ` <span style="color:var(--text-muted)">${escapeHtml(JSON.stringify(e.data))}</span>` : "";
      return `<div><span style="color:var(--text-dim)">${escapeHtml(fmtTime(e.t))}</span> ${escapeHtml(e.msg)}${dataStr}</div>`;
    })
    .join("");
}

function renderStatus(s) {
  const dot = $("statusDot");
  const label = $("statusLabel");
  const meta = $("statusMeta");
  const sub = $("statusSub");

  dot.className = "status-dot";

  if (!s.githubToken) {
    dot.classList.add("err");
    label.textContent = "Not connected";
    meta.textContent = "Add your GitHub token in Settings";
    sub.textContent = "Not connected to GitHub";
  } else if (!s.privacyAccepted) {
    dot.classList.add("warn");
    label.textContent = "Sync paused";
    meta.textContent = "Review the privacy disclosure in Settings";
    sub.textContent = "Consent required before syncing";
  } else {
    dot.classList.add("ok");
    label.textContent = "Connected";
    meta.textContent = `${s.repoOwner || s.githubUsername}/${s.repoName}`;
    sub.textContent = `Connected as ${s.githubUsername || "you"}`;
  }

  $("totalSynced").textContent = s.totalSynced || 0;
  $("autoState").textContent = !s.privacyAccepted ? "Paused" : s.autoPush ? "On" : "Off";
  $("autoToggle").checked = !!s.autoPush;

  const repoLink = $("openRepo");
  if (s.githubToken && (s.repoOwner || s.githubUsername)) {
    repoLink.href = safeUrl(`https://github.com/${encodeURIComponent(s.repoOwner || s.githubUsername)}/${encodeURIComponent(s.repoName)}`);
    repoLink.style.opacity = "1";
  } else {
    repoLink.href = "#";
    repoLink.style.opacity = "0.5";
  }
}

$("testBtn").addEventListener("click", async () => {
  const btn = $("testBtn");
  const res = $("testResult");
  const originalLabel = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = `<span class="spinner"></span> Testing…`;
  res.className = "test-result show";
  res.textContent = "Calling GitHub API…";
  try {
    const r = await chrome.runtime.sendMessage({ type: "TEST_CONNECTION" });
    if (r.ok) {
      const repoState = r.repoExists
        ? "(exists)"
        : r.createRepoIfMissing
          ? "(missing — will be created on first sync)"
          : "(missing — create it on GitHub or enable auto-create)";
      res.className = "test-result show ok";
      res.textContent = `✓ Connected as ${r.username}\nRepo: ${r.owner}/${r.repo} ${repoState}\nBranch: ${r.branch}`;
    } else {
      res.className = "test-result show err";
      res.textContent = "✗ " + (r.error || "Failed");
    }
  } catch (e) {
    res.className = "test-result show err";
    res.textContent = "✗ " + e.message;
  } finally {
    btn.disabled = false;
    btn.innerHTML = originalLabel;
  }
});

$("showLog").addEventListener("click", async (e) => {
  e.preventDefault();
  const panel = $("debugPanel");
  const isHidden = !panel.classList.contains("open");
  panel.classList.toggle("open", isHidden);
  $("showLog").textContent = isHidden ? "Debug log ↑" : "Debug log →";
  if (isHidden) await renderDebugLog();
});

$("clearLog").addEventListener("click", async (e) => {
  e.preventDefault();
  await clearLog();
  await renderDebugLog();
});

$("autoToggle").addEventListener("change", async (e) => {
  await setSettings({ autoPush: e.target.checked });
  const fresh = await getSettings();
  renderStatus(fresh);
});

$("openOptions").addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

$("openOptionsTop")?.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

$("openSafety")?.addEventListener("click", (e) => {
  e.preventDefault();
  chrome.tabs.create({ url: chrome.runtime.getURL("options.html#safety") });
});

$("openSafetyFooter")?.addEventListener("click", (e) => {
  e.preventDefault();
  chrome.tabs.create({ url: chrome.runtime.getURL("options.html#safety") });
});

$("importBtn").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("import.html") });
});

$("openRepo").addEventListener("click", (e) => {
  const s = window.__lastSettings;
  if (!s || !s.githubToken) e.preventDefault();
});

onSettingsChanged((changes) => {
  getSettings().then((s) => {
    renderStatus(s);
    window.__lastSettings = s;
    if (changes.history) renderHistory(s.history);
    if (changes.debugLog) renderDebugLog();
  });
});

async function init() {
  document.querySelectorAll("[data-version]").forEach((el) => {
    el.textContent = `v${chrome.runtime.getManifest().version}`;
  });
  const s = await getSettings();
  window.__lastSettings = s;
  renderStatus(s);
  renderHistory(s.history);
  await renderDebugLog();
}

init();
