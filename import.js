import { getSettings, getSyncedSlugs, markSlugSynced } from "./lib/storage.js";
import {
  fetchQuestion,
  fetchSolvedProblems,
  fetchLatestAcceptedSubmission,
  fetchSubmissionDetail,
  langInfo,
  languageSlug,
  submissionTimestamp,
  getDifficultyColor,
} from "./lib/leetcode.js";
import { htmlToMarkdown, extractExamples } from "./lib/markdown.js";
import { selectProblems } from "./lib/import-utils.js";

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

let allProblems = [];
let syncedSlugs = [];
let currentFilter = "all";
let stopRequested = false;

function toast(msg, kind = "") {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast show " + kind;
  setTimeout(() => (t.className = "toast " + kind), 2600);
}

function diffClass(d) {
  return (d || "").toLowerCase();
}

// ---- Step 1: Scan ----

$("scanBtn").addEventListener("click", async () => {
  const settings = await getSettings();
  if (!settings.privacyAccepted) {
    toast("Accept the privacy disclosure in Settings before scanning.", "err");
    return;
  }
  const btn = $("scanBtn");
  const status = $("scanStatus");
  const errBox = $("scanError");
  errBox.style.display = "none";
  btn.disabled = true;
  status.textContent = "Scanning…";

  try {
    const result = await fetchSolvedProblems((loaded, total) => {
      status.textContent = `Scanning… ${loaded} / ${total}`;
    });
    allProblems = result.questions;
    syncedSlugs = await getSyncedSlugs();

    status.textContent = `Found ${allProblems.length} solved problems. ${syncedSlugs.length} already synced.`;
    $("scanCard").style.display = "none";
    $("selectCard").style.display = "block";
    renderProblemList();
    toast(`Found ${allProblems.length} solved problems`, "ok");
  } catch (e) {
    errBox.style.display = "block";
    errBox.innerHTML = `<b>Scan failed:</b> ${escapeHtml(e.message)}<br/><br/>Make sure you are logged in to <a href="https://leetcode.com" target="_blank" rel="noopener" style="color:var(--accent);">leetcode.com</a> in this browser, then try again.`;
    status.textContent = "Scan failed.";
  } finally {
    btn.disabled = false;
  }
});

// ---- Step 2: Select & Filter ----

document.querySelectorAll(".filter-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".filter-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentFilter = btn.dataset.diff;
    renderProblemList();
  });
});

$("skipSynced").addEventListener("change", renderProblemList);

$("selectAllBtn").addEventListener("click", () => {
  document.querySelectorAll(".problem-item input[type=checkbox]").forEach((cb) => {
    cb.checked = true;
  });
  updateSummary();
});

$("selectNoneBtn").addEventListener("click", () => {
  document.querySelectorAll(".problem-item input[type=checkbox]").forEach((cb) => {
    cb.checked = false;
  });
  updateSummary();
});

function getVisibleProblems() {
  const skipSynced = $("skipSynced").checked;
  return allProblems.filter((p) => {
    if (currentFilter !== "all" && p.difficulty !== currentFilter) return false;
    if (skipSynced && syncedSlugs.includes(p.titleSlug)) return false;
    return true;
  });
}

function renderProblemList() {
  const list = $("problemList");
  const visible = getVisibleProblems();
  const skipSynced = $("skipSynced").checked;
  const totalShown = visible.length;
  const totalSynced = allProblems.filter((p) => syncedSlugs.includes(p.titleSlug)).length;

  $("selectDesc").textContent = `Found ${allProblems.length} solved problems. ${totalSynced} already synced. ${totalShown} available to import.`;

  if (!totalShown) {
    list.innerHTML = `<div class="empty" style="padding:24px; text-align:center; color:var(--text-muted); font-size:13px;">${
      skipSynced && allProblems.length > 0
        ? "All your solved problems are already synced! Uncheck \"Skip already synced\" to re-import."
        : "No problems match this filter."
    }</div>`;
    $("importBtn").disabled = true;
    $("importSummary").textContent = "";
    return;
  }

  list.innerHTML = visible
    .map((p) => {
      const isSynced = syncedSlugs.includes(p.titleSlug);
      return `
        <label class="problem-item" style="display:flex; align-items:center; gap:10px; padding:8px 12px; border-bottom:1px solid var(--border-soft); cursor:pointer; transition:background 0.15s;">
          <input type="checkbox" data-slug="${escapeHtml(p.titleSlug)}" checked style="width:16px; height:16px; accent-color:var(--accent); flex-shrink:0;" />
          <span class="badge-pill ${escapeHtml(diffClass(p.difficulty))}" style="flex-shrink:0;">${escapeHtml(p.difficulty)}</span>
          <span style="flex-shrink:0; color:var(--text-muted); font-size:12px; min-width:36px;">#${escapeHtml(p.frontendId)}</span>
          <span style="flex:1; font-size:13px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(p.title)}</span>
          ${isSynced ? '<span style="font-size:10px; color:var(--green); flex-shrink:0;">✓ synced</span>' : ""}
        </label>
      `;
    })
    .join("");

  // Make rows highlight on hover + update summary on change
  list.querySelectorAll(".problem-item").forEach((label) => {
    label.addEventListener("mouseenter", () => (label.style.background = "var(--bg-soft)"));
    label.addEventListener("mouseleave", () => (label.style.background = "transparent"));
    const cb = label.querySelector("input[type=checkbox]");
    cb.addEventListener("change", updateSummary);
  });

  $("importBtn").disabled = false;
  updateSummary();
}

function updateSummary() {
  const checked = document.querySelectorAll(".problem-item input[type=checkbox]:checked");
  $("importSummary").textContent = `${checked.length} selected`;
}

// ---- Step 3: Import ----

$("importBtn").addEventListener("click", async () => {
  const selected = Array.from(document.querySelectorAll(".problem-item input[type=checkbox]:checked"))
    .map((cb) => cb.dataset.slug);
  const selectedProblems = selectProblems(allProblems, selected);

  if (!selectedProblems.length) {
    toast("Select at least one problem to import.", "err");
    return;
  }

  stopRequested = false;
  $("selectCard").style.display = "none";
  $("progressCard").style.display = "block";
  $("importLog").innerHTML = "";

  const total = selectedProblems.length;
  let success = 0;
  let failed = 0;
  let skipped = 0;

  $("progressDesc").textContent = `Importing ${total} solution${total === 1 ? "" : "s"}…`;

  for (let i = 0; i < total; i++) {
    if (stopRequested) {
      logLine("⏹ Import stopped by user.", "warn");
      break;
    }

    const p = selectedProblems[i];
    const progress = `${i + 1} / ${total}`;
    $("progressCount").textContent = progress;
    $("progressBar").style.width = `${((i) / total) * 100}%`;

    try {
      logLine(`⟳ #${p.frontendId} ${p.title} — fetching submission…`);

      // 1. Get latest accepted submission ID
      const sub = await fetchLatestAcceptedSubmission(p.titleSlug);
      if (!sub) {
        throw new Error("No accepted submission found.");
      }

      // 2. Fetch the full code
      const detail = await fetchSubmissionDetail(sub.id);
      if (!detail || !detail.code) {
        throw new Error("Could not fetch submission code.");
      }

      // 3. Fetch the question data (description, examples, tags)
      const question = await fetchQuestion(p.titleSlug);
      const langSlug = languageSlug(detail.lang);
      const li = langInfo(langSlug);
      const accepted = Number(detail.statusCode) === 10;

      // 4. Build the enriched payload (same shape as auto-sync)
      const enriched = {
        slug: p.titleSlug,
        title: question?.title || p.title,
        questionId: question?.questionFrontendId || question?.questionId || p.frontendId,
        difficulty: question?.difficulty || p.difficulty || "Unknown",
        tags: (question?.topicTags || []).map((t) => t.name),
        lang: detail.lang?.verboseName || li.name,
        langSlug,
        ext: li.ext,
        code: detail.code,
        descriptionMd: question?.content ? htmlToMarkdown(question.content) : "",
        examples: question?.content ? extractExamples(question.content) : [],
        hints: question?.hints || [],
        result: {
          accepted,
          statusCode: Number(detail.statusCode),
          statusMsg: accepted ? "Accepted" : `Status ${detail.statusCode}`,
          runtime: detail.runtimeDisplay,
          memory: detail.memoryDisplay,
          runtimePercentile: null,
          memoryPercentile: null,
          submissionId: parseInt(sub.id, 10),
        },
        url: `https://leetcode.com/problems/${p.titleSlug}/`,
        submittedAt: submissionTimestamp(detail.timestamp),
        difficultyColor: getDifficultyColor(question?.difficulty),
      };

      // 5. Send to background for GitHub push (manual=true bypasses settings)
      const resp = await chrome.runtime.sendMessage({
        type: "SUBMISSION_READY",
        data: enriched,
        manual: true,
      });

      if (resp && resp.ok) {
        success++;
        $("successCount").textContent = success;
        logLine(`✓ #${p.frontendId} ${p.title} → ${resp.folder}`, "ok");
        // Mark slug as synced (background also does this, but do it here too
        // in case the background's markSlugSynced races).
        await markSlugSynced(p.titleSlug);
      } else {
        failed++;
        $("failCount").textContent = failed;
        const err = resp?.error || "Unknown error";
        logLine(`✗ #${p.frontendId} ${p.title} — ${err}`, "err");
      }
    } catch (e) {
      failed++;
      $("failCount").textContent = failed;
      logLine(`✗ #${p.frontendId} ${p.title} — ${e.message}`, "err");
    }

    // Small delay between problems to be gentle on LeetCode + GitHub APIs
    if (i < total - 1 && !stopRequested) {
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  $("progressBar").style.width = "100%";
  $("progressCount").textContent = `${success + failed + skipped} / ${total}`;

  // Show done card
  $("progressCard").style.display = "none";
  $("doneCard").style.display = "block";

  const settings = await getSettings();
  const owner = settings.repoOwner || settings.githubUsername;
  $("viewRepoBtn").href = `https://github.com/${owner}/${settings.repoName}`;

  if (stopRequested) {
    $("doneDesc").textContent = `Import stopped. ${success} synced, ${failed} failed, ${total - success - failed} remaining.`;
  } else {
    $("doneDesc").textContent = `Successfully synced ${success} of ${total} solution${total === 1 ? "" : "s"} to GitHub.${failed > 0 ? ` ${failed} failed — check the log above.` : ""}`;
  }
});

$("stopBtn").addEventListener("click", () => {
  stopRequested = true;
  $("stopBtn").disabled = true;
  $("stopBtn").textContent = "Stopping…";
});

$("doneCloseBtn").addEventListener("click", (e) => {
  e.preventDefault();
  window.close();
});

// ---- Log helper ----

function logLine(text, kind = "") {
  const log = $("importLog");
  const line = document.createElement("div");
  const time = new Date().toLocaleTimeString([], { hour12: false });
  const color = kind === "ok" ? "var(--green)" : kind === "err" ? "var(--red)" : kind === "warn" ? "var(--yellow)" : "var(--text)";
  const timeNode = document.createElement("span");
  timeNode.style.color = "var(--text-dim)";
  timeNode.textContent = time;
  const textNode = document.createElement("span");
  textNode.style.color = color;
  textNode.textContent = text;
  line.append(timeNode, document.createTextNode(" "), textNode);
  log.appendChild(line);
  log.scrollTop = log.scrollHeight;
}
